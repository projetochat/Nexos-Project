"""Local-only manual audio transcription. Audio stays in memory and is never forwarded."""
import io
import json
import threading
import time
import av
import numpy as np
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from faster_whisper import WhisperModel

model = WhisperModel('/models/tiny', device='cpu', compute_type='int8', cpu_threads=1, num_workers=1, local_files_only=True)
slot = threading.BoundedSemaphore(1)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def reply(self, status, value):
        payload = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
    def do_GET(self):
        self.reply(200 if self.path == '/ready' else 404, {'ready': self.path == '/ready'})
    def do_POST(self):
        if self.path != '/transcribe':
            return self.reply(404, {'error': 'not_found'})
        if not slot.acquire(blocking=False):
            return self.reply(429, {'error': 'busy'})
        try:
            self.connection.settimeout(30)
            length = int(self.headers.get('Content-Length', '0'))
            if length < 1 or length > 25 * 1024 * 1024:
                return self.reply(413, {'error': 'size'})
            body = self.rfile.read(length)
            if len(body) != length:
                return self.reply(400, {'error': 'incomplete'})
            # Decode incrementally: reject long/compressed input before allocating all PCM.
            max_duration = int(self.headers.get('X-Max-Duration-Seconds', '900'))
            if max_duration < 1 or max_duration > 900:
                return self.reply(400, {'error': 'duration_limit'})
            samples = []
            sample_count = 0
            deadline = time.monotonic() + 15
            with av.open(io.BytesIO(body)) as container:
                resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)
                for frame in container.decode(audio=0):
                    if time.monotonic() > deadline:
                        return self.reply(413, {'error': 'decode_timeout'})
                    for output in resampler.resample(frame):
                        sample_count += output.samples
                        if sample_count > max_duration * 16000:
                            return self.reply(413, {'error': 'duration'})
                        samples.append(output.to_ndarray().flatten())
                for output in resampler.resample(None):
                    sample_count += output.samples
                    if sample_count > max_duration * 16000:
                        return self.reply(413, {'error': 'duration'})
                    samples.append(output.to_ndarray().flatten())
            if not samples:
                return self.reply(422, {'error': 'empty_audio'})
            audio = np.concatenate(samples).astype(np.float32) / 32768.0
            del samples, body
            language = self.headers.get('X-Transcription-Language', 'auto')
            if language not in ('pt', 'en', 'es', 'auto'):
                return self.reply(400, {'error': 'language'})
            segments, info = model.transcribe(audio, beam_size=1, vad_filter=True, language=None if language == 'auto' else language)
            text = ' '.join(segment.text.strip() for segment in segments).strip()
            self.reply(200, {'text': text[:100000], 'language': info.language})
        except Exception:
            self.reply(422, {'error': 'transcription_failed'})
        finally:
            slot.release()

ThreadingHTTPServer(('0.0.0.0', 8080), Handler).serve_forever()
