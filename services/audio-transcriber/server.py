"""Local transcription; bytes remain in memory, with bounded HTTP and isolated inference.

Defaults fit the backend's 120s request deadline: processing110s, header5s,
body30s, stop grace1s, four HTTP handlers. Processing includes model loading and
incremental decoding. A reusable local-only model process is replaced after cancellation;
measure startup cost before deployment. No model downloads occur at runtime.
"""
import io
import json
import multiprocessing
import os
import select
import signal
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def bounded_setting(name, default, minimum, maximum):
    raw = os.environ.get(name, str(default))
    try:
        value = int(raw)
    except (TypeError, ValueError):
        raise ValueError("Invalid transcriber setting: " + name) from None
    if not minimum <= value <= maximum:
        raise ValueError("Invalid transcriber setting: " + name)
    return value


HTTP_THREADS = bounded_setting('TRIXUS_TRANSCRIBER_HTTP_THREADS', 4, 1, 16)
HEADER_SECONDS = bounded_setting('TRIXUS_TRANSCRIBER_HEADER_SECONDS', 5, 1, 15)
BODY_SECONDS = bounded_setting('TRIXUS_TRANSCRIBER_BODY_SECONDS', 30, 1, 30)
PROCESS_SECONDS = bounded_setting('TRIXUS_TRANSCRIBER_PROCESS_SECONDS', 110, 1, 110)
REWARM_BACKOFF_SECONDS = bounded_setting('TRIXUS_TRANSCRIBER_REWARM_BACKOFF_SECONDS', 10, 1, 60)
STOP_SECONDS = bounded_setting('TRIXUS_TRANSCRIBER_STOP_SECONDS', 1, 1, 3)
slot = threading.BoundedSemaphore(1)


class ScanInputError(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


def load_local_model():
    # Validate native imports and actually initialize the offline model, not just files.
    import av
    import numpy
    from faster_whisper import WhisperModel
    global _model
    if '_model' not in globals():
        _model = WhisperModel('/models/tiny', device='cpu', compute_type='int8', cpu_threads=1,
                              num_workers=1, local_files_only=True)
    return _model


def transcribe_bytes(body, max_duration, language):
    # Native libraries/model exist only in the process that can be terminated.
    import av
    import numpy as np
    samples, sample_count = [], 0
    deadline = time.monotonic() + 15
    with av.open(io.BytesIO(body)) as container:
        resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)
        for frame in container.decode(audio=0):
            if time.monotonic() > deadline:
                raise ScanInputError(413, 'decode_timeout')
            for output in resampler.resample(frame):
                sample_count += output.samples
                if sample_count > max_duration * 16000:
                    raise ScanInputError(413, 'duration')
                samples.append(output.to_ndarray().flatten())
        for output in resampler.resample(None):
            sample_count += output.samples
            if sample_count > max_duration * 16000:
                raise ScanInputError(413, 'duration')
            samples.append(output.to_ndarray().flatten())
    if not samples:
        raise ScanInputError(422, 'empty_audio')
    audio = np.concatenate(samples).astype(np.float32) / 32768.0
    del samples, body
    model = load_local_model()
    segments, info = model.transcribe(audio, beam_size=1, vad_filter=True,
                                     language=None if language == 'auto' else language)
    text = ' '.join(segment.text.strip() for segment in segments).strip()
    return {'text': text[:100000], 'language': info.language}


def inference_child(channel):
    try:
        try:
            load_local_model()
        except Exception:
            channel.send(('UNAVAILABLE',))
            return
        channel.send(('READY',))
        while True:
            body, max_duration, language = channel.recv()
            try:
                channel.send((200, transcribe_bytes(body, max_duration, language)))
            except ScanInputError as error:
                channel.send((error.status, {'error': error.code}))
            except Exception:
                channel.send((422, {'error': 'transcription_failed'}))
    except (EOFError, BrokenPipeError, ConnectionError):
        pass
    finally:
        channel.close()


def peer_gone(connection):
    try:
        readable, _, _ = select.select([connection], [], [], 0)
        return bool(readable) and connection.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT) == b''
    except (ConnectionError, OSError):
        return True


class IsolatedInference:
    """One reusable child; caller holds slot until confirmed stop on cancellation."""
    def __init__(self, context=None, target=inference_child):
        self.context = context or multiprocessing.get_context('spawn')
        self.target = target
        self.process = None
        self.channel = None
        self.stop_lock = threading.RLock()
        self.closed = False
        self.ready = False
        self.warming_task = None
        self.next_warmup_at = 0.0

    def is_ready(self):
        try:
            return self.ready and not self.closed and self.process is not None and self.process.is_alive()
        except ValueError:
            return False

    def stop(self):
        with self.stop_lock:
            self.ready = False
            process = self.process
            if process is None:
                return
            if process.pid is None:
                process.close()
                self.process = None
                self.channel.close()
                self.channel = None
                return
            if process.is_alive():
                process.terminate()
                process.join(STOP_SECONDS)
            if process.is_alive():
                process.kill()
            # Never release capacity while native code may still run.
            process.join()
            if process.is_alive():
                raise RuntimeError('Inference process did not stop')
            process.close()
            self.process = None
            self.channel.close()
            self.channel = None

    def request_warmup(self):
        """One demand-driven recovery, sharing the inference slot; no timer loop."""
        with self.stop_lock:
            if self.closed or self.is_ready() or (self.warming_task and self.warming_task.is_alive()):
                return False
            if time.monotonic() < self.next_warmup_at or not slot.acquire(blocking=False):
                return False
            def recover():
                try:
                    self.warmup()
                except BaseException:
                    with self.stop_lock:
                        self.next_warmup_at = time.monotonic() + REWARM_BACKOFF_SECONDS
                finally:
                    slot.release()
            self.warming_task = threading.Thread(target=recover, name='transcriber-rewarm', daemon=True)
            try:
                self.warming_task.start()
            except BaseException:
                slot.release()
                raise
            return True

    def close(self):
        with self.stop_lock:
            self.closed = True
            self.stop()
            warming = self.warming_task
        if warming is not None and warming is not threading.current_thread():
            warming.join()

    def warmup(self, deadline=None, connection=None):
        deadline = deadline if deadline is not None else time.monotonic() + PROCESS_SECONDS
        with self.stop_lock:
            if self.closed:
                raise RuntimeError('Transcriber stopping')
            if self.process is None or not self.process.is_alive():
                self.stop()
                self.channel, child = self.context.Pipe(duplex=True)
                self.process = self.context.Process(target=self.target, args=(child,), daemon=True)
                self.process.start()
                child.close()
        try:
            while not self.ready:
                if connection is not None and peer_gone(connection):
                    raise ConnectionAbortedError('Client disconnected')
                if time.monotonic() >= deadline:
                    raise TimeoutError('Model startup deadline')
                if self.channel.poll(.05):
                    if self.channel.recv() != ('READY',):
                        raise RuntimeError('Local model unavailable')
                    self.ready = True
                elif not self.process.is_alive():
                    raise RuntimeError('Local model unavailable')
            return True
        except BaseException:
            self.stop()
            raise

    def run(self, body, max_duration, language, connection):
        deadline = time.monotonic() + PROCESS_SECONDS
        sender = None
        received_reply = False
        send_failed = threading.Event()
        try:
            if self.closed:
                return 503, {'error': 'transcriber_stopping'}
            self.warmup(deadline, connection)
            channel = self.channel
            def send_body():
                try:
                    channel.send((body, max_duration, language))
                except (OSError, ValueError):
                    send_failed.set()
            sender = threading.Thread(target=send_body, name='transcriber-pipe-send', daemon=True)
            sender.start()
            while True:
                if peer_gone(connection):
                    self.stop()
                    raise ConnectionAbortedError('Client disconnected')
                if time.monotonic() >= deadline:
                    self.stop()
                    return 504, {'error': 'transcription_timeout'}
                if send_failed.is_set():
                    self.stop()
                    return 422, {'error': 'transcription_failed'}
                if self.channel.poll(0.05):
                    result = self.channel.recv()
                    received_reply = True
                    return result
                if not self.process.is_alive():
                    self.stop()
                    return 422, {'error': 'transcription_failed'}
        except TimeoutError:
            self.stop()
            return 504, {'error': 'transcription_timeout'}
        except (EOFError, OSError, ValueError, RuntimeError):
            self.stop()
            return 422, {'error': 'transcription_failed'}
        finally:
            if sender is not None:
                if sender.is_alive() and not received_reply:
                    self.stop()
                # stop killed/closed the sole pipe reader; do not release slot while
                # its sender could retain audio bytes or continue sending.
                sender.join()


inference = IsolatedInference()


class Handler(BaseHTTPRequestHandler):
    inference_factory = staticmethod(lambda: inference)

    def setup(self):
        super().setup()
        self.connection.settimeout(HEADER_SECONDS)
        self.header_timer = threading.Timer(HEADER_SECONDS, self.expire_socket)
        self.header_timer.daemon = True
        self.header_timer.start()

    def expire_socket(self):
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def handle_one_request(self):
        try:
            super().handle_one_request()
        except (ConnectionError, TimeoutError, OSError):
            self.close_connection = True

    def parse_request(self):
        try:
            return super().parse_request()
        finally:
            self.header_timer.cancel()

    def finish(self):
        self.header_timer.cancel()
        try:
            super().finish()
        except (ConnectionError, OSError):
            pass

    def log_message(self, *_):
        pass

    def reply(self, status, value):
        payload = json.dumps(value, ensure_ascii=False).encode()
        try:
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return True
        except (ConnectionError, TimeoutError, OSError):
            self.close_connection = True
            return False

    def do_GET(self):
        engine = self.inference_factory()
        if self.path == '/ready' and not engine.is_ready():
            engine.request_warmup()
        ready = self.path == '/ready' and engine.is_ready()
        self.reply((200 if ready else 503) if self.path == '/ready' else 404, {'ready': ready})

    def do_POST(self):
        if self.path != '/transcribe':
            return self.reply(404, {'error': 'not_found'})
        if not slot.acquire(blocking=False):
            return self.reply(429, {'error': 'busy'})
        try:
            self.connection.settimeout(BODY_SECONDS)
            try:
                length = int(self.headers.get('Content-Length', '0'))
                max_duration = int(self.headers.get('X-Max-Duration-Seconds', '900'))
            except ValueError:
                return self.reply(400, {'error': 'invalid_input'})
            if length < 1 or length > 25 * 1024 * 1024:
                return self.reply(413, {'error': 'size'})
            if max_duration < 1 or max_duration > 900:
                return self.reply(400, {'error': 'duration_limit'})
            language = self.headers.get('X-Transcription-Language', 'auto')
            if language not in ('pt', 'en', 'es', 'auto'):
                return self.reply(400, {'error': 'language'})
            body_timer = threading.Timer(BODY_SECONDS, self.expire_socket)
            body_timer.daemon = True
            body_timer.start()
            try:
                body = self.rfile.read(length)
            finally:
                body_timer.cancel()
            if len(body) != length:
                return self.reply(400, {'error': 'incomplete'})
            status, payload = self.inference_factory().run(body, max_duration, language, self.connection)
            self.reply(status, payload)
        except (ConnectionError, TimeoutError, OSError):
            self.close_connection = True
        except Exception:
            self.reply(422, {'error': 'transcription_failed'})
        finally:
            slot.release()


class BoundedHTTPServer(ThreadingHTTPServer):
    daemon_threads = False
    request_queue_size = 16

    def __init__(self, address, handler=Handler):
        self.http_slots = threading.BoundedSemaphore(HTTP_THREADS)
        super().__init__(address, handler)

    def process_request(self, request, client_address):
        if not self.http_slots.acquire(blocking=False):
            try:
                request.settimeout(0.1)
                request.sendall(b'HTTP/1.0 429 Too Many Requests\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.http_slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.http_slots.release()


def main():
    server = None
    def stop(*_):
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, stop)
    try:
        inference.warmup()
        server = BoundedHTTPServer(('0.0.0.0', 8080))
        server.serve_forever()
    finally:
        inference.close()
        if server is not None:
            server.server_close()


if __name__ == '__main__':
    main()
