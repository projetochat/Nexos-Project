"""Isolated synthetic tests: no av/Whisper/model/audio/network outside loopback."""
import os
# Positive recovery uses source default110s; negative hangs override parent budget to1s.
os.environ['TRIXUS_TRANSCRIBER_HEADER_SECONDS'] = '1'
import http.client
import signal
import socket
import threading
import time
import unittest
from unittest.mock import Mock, patch
import server


def synthetic_child(channel):
    channel.send(('READY',))
    counter = 0
    while True:
        try:
            body, _, _ = channel.recv()
        except EOFError:
            return
        if body == b'hang':
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            time.sleep(30)
        counter += 1
        channel.send((200, {'text': 'synthetic', 'language': 'pt', 'pid': os.getpid(), 'counter': counter}))


def nonreading_child(channel):
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    time.sleep(30)


def unavailable_child(channel):
    channel.send(('UNAVAILABLE',))
    channel.close()


class Bounds(unittest.TestCase):
    def pair(self):
        a, b = socket.socketpair()
        self.addCleanup(a.close)
        self.addCleanup(b.close)
        return a, b

    def engine(self):
        engine = server.IsolatedInference(target=synthetic_child)
        self.addCleanup(engine.stop)
        return engine

    def test_reuses_process_and_confirmed_timeout_stops_it(self):
        engine = self.engine()
        a, _ = self.pair()
        first = engine.run(b'ok', 900, 'auto', a)
        second = engine.run(b'ok', 900, 'auto', a)
        self.assertEqual(first[1]['pid'], second[1]['pid'])
        self.assertEqual(second[1]['counter'], 2)
        start = time.monotonic()
        with patch.object(server, 'PROCESS_SECONDS', 1):
            self.assertEqual(engine.run(b'hang', 900, 'auto', a), (504, {'error': 'transcription_timeout'}))
        self.assertLess(time.monotonic() - start, 5)
        self.assertIsNone(engine.process)
        self.assertEqual(engine.run(b'ok', 900, 'auto', a)[0], 200)

    def test_disconnected_client_stops_process_before_capacity_returns(self):
        engine = self.engine()
        a, peer = self.pair()
        done = threading.Event()
        result = []
        def call():
            try:
                result.append(engine.run(b'hang', 900, 'auto', a))
            except ConnectionAbortedError:
                result.append('disconnected')
            finally:
                done.set()
        thread = threading.Thread(target=call)
        thread.start()
        time.sleep(.2)
        peer.close()
        self.assertTrue(done.wait(4))
        thread.join()
        self.assertIsNone(engine.process)
        self.assertNotEqual(result[0], (200, {}))

    def test_nonreading_child_cannot_block_pipe_send_past_deadline(self):
        engine = server.IsolatedInference(target=nonreading_child)
        self.addCleanup(engine.stop)
        a, _ = self.pair()
        start = time.monotonic()
        with patch.object(server, 'PROCESS_SECONDS', 1):
            result = engine.run(b'x' * (2 * 1024 * 1024), 900, 'auto', a)
        self.assertEqual(result, (504, {'error': 'transcription_timeout'}))
        self.assertLess(time.monotonic() - start, 5)
        self.assertIsNone(engine.process)
        self.assertFalse(any(t.name == 'transcriber-pipe-send' for t in threading.enumerate()))

    def test_broken_pipe_reply_is_not_retried_or_propagated(self):
        handler = object.__new__(server.Handler)
        handler.send_response = Mock(side_effect=BrokenPipeError())
        self.assertFalse(handler.reply(200, {'text': 'synthetic'}))
        handler.send_response.assert_called_once()
        self.assertTrue(handler.close_connection)

    def test_http_threads_bound_and_absolute_slow_headers_expire(self):
        engine = self.engine()
        engine.warmup()
        class ReadyHandler(server.Handler):
            inference_factory = staticmethod(lambda: engine)
        http = server.BoundedHTTPServer(('127.0.0.1', 0), ReadyHandler)
        runner = threading.Thread(target=http.serve_forever)
        runner.start()
        sockets = []
        try:
            for _ in range(server.HTTP_THREADS):
                client = socket.create_connection(http.server_address, timeout=1)
                client.sendall(b'POST /transcribe HTTP/1.1\r\nHost: synthetic\r\n')
                sockets.append(client)
            time.sleep(.1)
            extra = socket.create_connection(http.server_address, timeout=1)
            extra.settimeout(1)
            self.assertIn(b'429', extra.recv(256))
            extra.close()
            self.assertLessEqual(sum('process_request_thread' in t.name for t in threading.enumerate()), server.HTTP_THREADS)
            # Trickling does not extend the absolute header deadline.
            start = time.monotonic()
            while time.monotonic() - start < 1.3:
                for client in sockets:
                    try:
                        client.sendall(b'X')
                    except OSError:
                        pass
                time.sleep(.1)
            for client in sockets:
                client.settimeout(.2)
                self.assertEqual(client.recv(256), b'')
            check = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=1)
            check.request('GET', '/ready')
            self.assertEqual(check.getresponse().status, 200)
            check.close()
        finally:
            for client in sockets:
                client.close()
            http.shutdown()
            http.server_close()
            runner.join()

    def test_http_cancel_and_timeout_release_slot_only_after_child_stops(self):
        engine = self.engine()
        class SyntheticHandler(server.Handler):
            inference_factory = staticmethod(lambda: engine)
        http = server.BoundedHTTPServer(('127.0.0.1', 0), SyntheticHandler)
        runner = threading.Thread(target=http.serve_forever)
        runner.start()
        try:
            for disconnect in (False, True):
                with self.subTest(disconnect=disconnect):
                    server.PROCESS_SECONDS = 1
                    request = http_client = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=5)
                    request.request('POST', '/transcribe', body=b'hang')
                    for _ in range(100):
                        if engine.process is not None and engine.process.is_alive():
                            break
                        time.sleep(.01)
                    busy = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=1)
                    busy.request('POST', '/transcribe', body=b'ok')
                    self.assertEqual(busy.getresponse().status, 429)
                    busy.close()
                    if disconnect:
                        request.close()
                    else:
                        self.assertEqual(request.getresponse().status, 504)
                        request.close()
                    for _ in range(300):
                        if engine.process is None:
                            break
                        time.sleep(.01)
                    self.assertIsNone(engine.process)
                    server.PROCESS_SECONDS = 110
                    cold_start = time.monotonic()
                    check = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=5)
                    check.request('POST', '/transcribe', body=b'ok')
                    response = check.getresponse()
                    self.assertEqual(response.status, 200)
                    self.assertIn(b'synthetic', response.read())
                    cold_elapsed = time.monotonic() - cold_start
                    self.assertLess(cold_elapsed, 5)
                    print("SYNTHETIC_COLD_RECOVERY_SECONDS", round(cold_elapsed, 3), flush=True)
                    check.close()
        finally:
            server.PROCESS_SECONDS = 110
            engine.stop()
            http.shutdown()
            http.server_close()
            runner.join()

    def test_closed_engine_does_not_start_a_late_process(self):
        engine = self.engine()
        engine.close()
        a, _ = self.pair()
        self.assertEqual(engine.run(b'ok', 900, 'auto', a), (503, {'error': 'transcriber_stopping'}))
        self.assertIsNone(engine.process)

    def test_failed_model_handshake_is_not_ready_and_process_is_reaped(self):
        engine = server.IsolatedInference(target=unavailable_child)
        with self.assertRaises(RuntimeError):
            engine.warmup()
        self.assertFalse(engine.ready)
        self.assertIsNone(engine.process)
        class UnavailableHandler(server.Handler):
            inference_factory = staticmethod(lambda: engine)
        http = server.BoundedHTTPServer(('127.0.0.1', 0), UnavailableHandler)
        runner = threading.Thread(target=http.serve_forever)
        runner.start()
        try:
            for expected in (503, 200):
                connection = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=2)
                connection.request('GET', '/ready')
                response = connection.getresponse()
                self.assertEqual(response.status, expected)
                response.read()
                connection.close()
                if expected == 503:
                    # Explicit synthetic repair in test only; no auto-retry or downloads.
                    if engine.warming_task:
                        engine.warming_task.join(4)
                    engine.target = synthetic_child
                    engine.next_warmup_at = 0
                    engine.warmup()
        finally:
            engine.close()
            http.shutdown()
            http.server_close()
            runner.join()

    def test_ready_request_recovers_after_cancel_without_another_post(self):
        engine = self.engine()
        a, peer = self.pair()
        peer.close()
        engine.run(b'ok', 900, 'auto', a)
        self.assertFalse(engine.is_ready())
        class RecoveryHandler(server.Handler):
            inference_factory = staticmethod(lambda: engine)
        http = server.BoundedHTTPServer(('127.0.0.1', 0), RecoveryHandler)
        runner = threading.Thread(target=http.serve_forever)
        runner.start()
        try:
            statuses = []
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                connection = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=1)
                connection.request('GET', '/ready')
                response = connection.getresponse()
                statuses.append(response.status)
                response.read()
                connection.close()
                if response.status == 200:
                    break
                time.sleep(.05)
            self.assertEqual(statuses[-1], 200)
            self.assertTrue(engine.is_ready())
            self.assertLessEqual(sum(t.name == 'transcriber-rewarm' for t in threading.enumerate()), 1)
        finally:
            engine.close()
            http.shutdown()
            http.server_close()
            runner.join()

    def test_permanent_warmup_failure_has_backoff_and_no_duplicate_threads(self):
        engine = server.IsolatedInference(target=unavailable_child)
        self.addCleanup(engine.close)
        with patch.object(engine.context, 'Process', wraps=engine.context.Process) as spawn:
            self.assertTrue(engine.request_warmup())
            engine.warming_task.join(4)
            self.assertFalse(engine.warming_task.is_alive())
            self.assertFalse(engine.is_ready())
            for _ in range(20):
                self.assertFalse(engine.request_warmup())
            self.assertEqual(spawn.call_count, 1)
            self.assertGreater(engine.next_warmup_at, time.monotonic())

    def test_close_drains_background_warmup_and_prevents_late_spawn(self):
        engine = server.IsolatedInference(target=nonreading_child)
        self.assertTrue(engine.request_warmup())
        for _ in range(100):
            if engine.process is not None:
                break
            time.sleep(.01)
        engine.close()
        self.assertFalse(engine.warming_task.is_alive())
        self.assertIsNone(engine.process)
        self.assertFalse(engine.request_warmup())

    def test_absolute_slow_body_deadline_releases_slot_after_busy_response(self):
        engine = self.engine()
        class BodyHandler(server.Handler):
            inference_factory = staticmethod(lambda: engine)
        http = server.BoundedHTTPServer(('127.0.0.1', 0), BodyHandler)
        runner = threading.Thread(target=http.serve_forever)
        runner.start()
        client = socket.create_connection(http.server_address, timeout=1)
        try:
            with patch.object(server, 'BODY_SECONDS', 1):
                client.sendall(b'POST /transcribe HTTP/1.1\r\nHost: synthetic\r\nContent-Length: 100\r\n\r\nx')
                for _ in range(100):
                    if not server.slot.acquire(blocking=False):
                        break
                    server.slot.release()
                    time.sleep(.01)
                busy = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=1)
                busy.request('POST', '/transcribe', body=b'ok')
                self.assertEqual(busy.getresponse().status, 429)
                busy.close()
                started = time.monotonic()
                while time.monotonic() - started < 1.3:
                    try:
                        client.sendall(b'x')
                    except OSError:
                        break
                    time.sleep(.1)
                client.settimeout(.3)
                self.assertEqual(client.recv(256), b'')
                self.assertLess(time.monotonic() - started, 2)
            self.assertEqual(server.PROCESS_SECONDS, 110)
            check = __import__('http.client', fromlist=['HTTPConnection']).HTTPConnection(*http.server_address, timeout=5)
            check.request('POST', '/transcribe', body=b'ok')
            response = check.getresponse()
            self.assertEqual(response.status, 200)
            self.assertIn(b'synthetic', response.read())
            check.close()
        finally:
            client.close()
            engine.close()
            http.shutdown()
            http.server_close()
            runner.join()

    def test_configuration_bounds_reject_invalid_values(self):
        os.environ['SYNTHETIC_BOUND'] = '0'
        with self.assertRaises(ValueError):
            server.bounded_setting('SYNTHETIC_BOUND', 1, 1, 3)
        del os.environ['SYNTHETIC_BOUND']


if __name__ == '__main__':
    unittest.main(verbosity=2)
