"""Catalog HTTP boundary and preview server; never initializes SweepManager."""
import argparse
import io
import json
import signal
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from .service import CatalogService, ServiceError
from ..web import catalog_routes

PUBLIC_GET_PATHS = frozenset({
    '/api/catalog/capabilities',
    '/api/catalog/products',
    '/api/catalog/snapshots',
    '/api/catalog/detail',
})
PUBLIC_POST_PATHS = frozenset({
    '/api/catalog/query',
    '/api/catalog/product-results',
    '/api/catalog/biome-scope',
})
PUBLIC_ALL_PATHS = PUBLIC_GET_PATHS | PUBLIC_POST_PATHS


class _DeadlineSocketIO(io.RawIOBase):
    def __init__(self, sock_wrapper, mode):
        super().__init__()
        self._sock_wrapper = sock_wrapper
        self._mode = mode

    def readable(self):
        return "r" in self._mode

    def writable(self):
        return "w" in self._mode

    def readinto(self, b):
        return self._sock_wrapper.recv_into(b)

    def write(self, b):
        return self._sock_wrapper.send(b)


class DeadlineSocket:
    _has_deadline = True

    def __init__(self, sock, read_deadline_seconds=10.0, inactivity_timeout=10.0, write_timeout=10.0):
        self._sock = sock
        self._deadline = time.monotonic() + max(0.01, float(read_deadline_seconds))
        self._inactivity_timeout = max(0.01, float(inactivity_timeout))
        self._write_timeout = max(0.01, float(write_timeout))
        self._sock.settimeout(min(read_deadline_seconds, inactivity_timeout))

    def recv_into(self, buffer, *args):
        remaining = self._deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Request read deadline exceeded")
        self._sock.settimeout(min(remaining, self._inactivity_timeout))
        return self._sock.recv_into(buffer, *args)

    def recv(self, *args):
        remaining = self._deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Request read deadline exceeded")
        self._sock.settimeout(min(remaining, self._inactivity_timeout))
        return self._sock.recv(*args)

    def send(self, *args):
        self._sock.settimeout(self._write_timeout)
        return self._sock.send(*args)

    def sendall(self, *args):
        self._sock.settimeout(self._write_timeout)
        return self._sock.sendall(*args)

    def settimeout(self, timeout):
        if timeout is not None:
            self._inactivity_timeout = float(timeout)
            remaining = max(0.0, self._deadline - time.monotonic())
            self._sock.settimeout(min(remaining, self._inactivity_timeout))
        else:
            self._sock.settimeout(None)

    def gettimeout(self):
        return self._sock.gettimeout()

    def makefile(self, mode="r", buffering=None, *args, **kwargs):
        if "b" in mode:
            raw = _DeadlineSocketIO(self, mode)
            bufsize = buffering if (buffering is not None and buffering > 0) else io.DEFAULT_BUFFER_SIZE
            if "r" in mode and "w" in mode:
                return io.BufferedRandom(raw, bufsize)
            elif "r" in mode:
                return io.BufferedReader(raw, bufsize)
            elif "w" in mode:
                return io.BufferedWriter(raw, bufsize)
        return self._sock.makefile(mode, buffering, *args, **kwargs)

    def __getattr__(self, name):
        return getattr(self._sock, name)


class SmallBoundedHTTPServer(ThreadingHTTPServer):
    request_queue_size = 32

    def __init__(self, server_address, RequestHandlerClass,
                 max_connections=16,
                 read_deadline_seconds=10.0,
                 inactivity_timeout=10.0,
                 write_timeout=10.0,
                 backlog=32,
                 bind_and_activate=True):
        self.max_connections = max(1, int(max_connections))
        self._admission_semaphore = threading.Semaphore(self.max_connections)
        self.read_deadline_seconds = float(read_deadline_seconds)
        self.inactivity_timeout = float(inactivity_timeout)
        self.write_timeout = float(write_timeout)
        self.request_queue_size = max(1, int(backlog))
        self.daemon_threads = True
        super().__init__(server_address, RequestHandlerClass, bind_and_activate)

    def get_request(self):
        sock, addr = super().get_request()
        deadline_sock = DeadlineSocket(
            sock,
            read_deadline_seconds=self.read_deadline_seconds,
            inactivity_timeout=self.inactivity_timeout,
            write_timeout=self.write_timeout,
        )
        return deadline_sock, addr

    def process_request(self, request, client_address):
        if not self._admission_semaphore.acquire(blocking=False):
            # Pre-thread non-blocking admission rejection: overload close with minimal 503
            try:
                raw_request = request._sock if isinstance(request, DeadlineSocket) else request
                raw_request.setblocking(False)
                body = b'{"ok":false,"error":"Server overloaded","code":"busy"}'
                msg = (
                    b"HTTP/1.1 503 Service Unavailable\r\n"
                    b"Content-Type: application/json; charset=utf-8\r\n"
                    b"Content-Length: " + str(len(body)).encode("ascii") + b"\r\n"
                    b"Connection: close\r\n"
                    b"Cache-Control: no-store\r\n"
                    b"X-Content-Type-Options: nosniff\r\n\r\n" + body
                )
                raw_request.send(msg)
            except Exception:
                pass
            finally:
                try:
                    request.shutdown(socket.SHUT_RDWR)
                except Exception:
                    pass
                try:
                    request.close()
                except Exception:
                    pass
            return

        started = False
        try:
            t = threading.Thread(
                target=self._process_request_thread_bounded,
                args=(request, client_address),
                daemon=self.daemon_threads,
            )
            t.start()
            started = True
        finally:
            if not started:
                self._admission_semaphore.release()
                try:
                    request.close()
                except Exception:
                    pass

    def _process_request_thread_bounded(self, request, client_address):
        try:
            self.finish_request(request, client_address)
        except Exception:
            self.handle_error(request, client_address)
        finally:
            try:
                self.shutdown_request(request)
            finally:
                self._admission_semaphore.release()

    def handle_error(self, request, client_address):
        exc_type, _, _ = sys.exc_info()
        if exc_type in (BrokenPipeError, ConnectionResetError, TimeoutError, socket.timeout):
            return
        super().handle_error(request, client_address)


def make_handler(catalog, *, public=False, allowed_origins=None, allowed_hosts=None,
                 read_deadline_seconds=10.0, max_body_bytes=16384):
    norm_origins = set(allowed_origins) if allowed_origins is not None else None
    norm_hosts = set(allowed_hosts) if allowed_hosts is not None else None

    class Handler(BaseHTTPRequestHandler):
        server_version = "CatalogHTTP/1.0"
        sys_version = ""

        def setup(self):
            super().setup()
            if not getattr(self.connection, '_has_deadline', False):
                self.connection.settimeout(read_deadline_seconds)
            self.close_connection = True

        def _allowed(self):
            server_port = getattr(self.server, 'server_port', 3001)
            default_allowed_origins = {
                f'http://{host}:{port}'
                for host in ('localhost', '127.0.0.1')
                for port in (5173, server_port)
            }
            origins = norm_origins if norm_origins is not None else default_allowed_origins

            default_allowed_hosts = {
                f'localhost:{server_port}',
                f'127.0.0.1:{server_port}',
            }
            hosts = norm_hosts if norm_hosts is not None else default_allowed_hosts

            host_headers = self.headers.get_all('Host', [])
            if len(host_headers) != 1:
                return False
            host = host_headers[0]

            # Never trust forwarded headers (X-Forwarded-*, Forwarded)
            if host not in hosts:
                return False

            if self.headers.get('Sec-Fetch-Site', '').lower() == 'cross-site':
                return False

            origin = self.headers.get('Origin')
            if origin and origin not in origins:
                return False

            referer = self.headers.get('Referer')
            if referer:
                ref = urlparse(referer)
                ref_origin = f'{ref.scheme}://{ref.netloc}'
                if ref_origin not in origins:
                    return False

            return True

        def _check_method_override(self):
            for header in ('X-HTTP-Method-Override', 'X-Method-Override', 'X-HTTP-Method'):
                if header in self.headers:
                    catalog_routes.respond(self, 400, dict(ok=False, error='Method override not allowed', code='invalid_request'))
                    return False
            return True

        def _validate_path(self):
            raw_path = self.path
            parsed = urlparse(raw_path)
            path = parsed.path

            if '%' in path or '..' in path or '//' in path or '\\' in path:
                catalog_routes.respond(self, 400, dict(ok=False, error='Ambiguous or non-normalized path', code='invalid_path'))
                return None

            if len(path) > 1 and path.endswith('/'):
                catalog_routes.respond(self, 400, dict(ok=False, error='Trailing slash not permitted', code='invalid_path'))
                return None

            return path

        def _check_framing(self, is_post=False):
            cl_headers = self.headers.get_all('Content-Length', [])
            if len(cl_headers) > 1:
                catalog_routes.respond(self, 400, dict(ok=False, error='Duplicate Content-Length header', code='invalid_request'))
                return False

            if self.headers.get('Transfer-Encoding') or self.headers.get_all('Transfer-Encoding', []):
                catalog_routes.respond(self, 400, dict(ok=False, error='Transfer encoding unsupported', code='invalid_request'))
                return False

            if not is_post:
                if cl_headers:
                    cl_val = cl_headers[0].strip()
                    if cl_val and (len(cl_val) > 10 or not cl_val.isascii() or not cl_val.isdigit() or int(cl_val) > 0):
                        catalog_routes.respond(self, 400, dict(ok=False, error='Content-Length not permitted on GET/OPTIONS', code='invalid_request'))
                        return False
            else:
                if not cl_headers:
                    catalog_routes.respond(self, 411, dict(ok=False, error='Content-Length required', code='invalid_request'))
                    return False
                cl_val = cl_headers[0].strip()
                if len(cl_val) > 10 or not cl_val.isascii() or not cl_val.isdigit():
                    catalog_routes.respond(self, 400, dict(ok=False, error='Invalid Content-Length', code='invalid_request'))
                    return False
                length = int(cl_val)
                if length > max_body_bytes:
                    catalog_routes.respond(self, 413 if public else 400, dict(ok=False, error=f'JSON body exceeds {max_body_bytes} bytes', code='payload_too_large'))
                    return False
                if length < 2:
                    catalog_routes.respond(self, 400, dict(ok=False, error='JSON body must be 2–16384 bytes', code='invalid_request'))
                    return False
                if self.headers.get_content_type() != 'application/json':
                    catalog_routes.respond(self, 400, dict(ok=False, error='Expected application/json', code='invalid_request'))
                    return False
            return True

        def end_headers(self):
            origin = self.headers.get('Origin')
            if origin and self._allowed():
                self.send_header('Access-Control-Allow-Origin', origin)
                self.send_header('Vary', 'Origin')
                methods = 'GET, POST, OPTIONS'
                if public:
                    parsed = urlparse(self.path)
                    if parsed.path in PUBLIC_GET_PATHS:
                        methods = 'GET, OPTIONS'
                    elif parsed.path in PUBLIC_POST_PATHS:
                        methods = 'POST, OPTIONS'
                self.send_header('Access-Control-Allow-Methods', methods)
                self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            super().end_headers()

        def do_OPTIONS(self):
            if not self._check_method_override():
                return
            if not self._allowed():
                catalog_routes.respond(self, 403, dict(ok=False, error='Origin or Host not allowed', code='forbidden'))
                return
            if not self._check_framing(is_post=False):
                return
            path = self._validate_path()
            if path is None:
                return

            if public:
                if path not in PUBLIC_ALL_PATHS:
                    catalog_routes.respond(self, 404, dict(ok=False, error='Not found', code='not_found'))
                    return
                method = 'GET' if path in PUBLIC_GET_PATHS else 'POST'
                requested = self.headers.get_all('Access-Control-Request-Method', [])
                headers = self.headers.get_all('Access-Control-Request-Headers', [])
                if len(requested) > 1 or len(headers) > 1:
                    catalog_routes.respond(self, 400, dict(ok=False, error='Duplicate preflight header', code='invalid_request'))
                elif requested and requested[0] != method:
                    catalog_routes.respond(self, 405, dict(ok=False, error='Preflight method not allowed', code='method_not_allowed'))
                elif headers and any(name.strip().lower() != 'content-type' for name in headers[0].split(',')):
                    catalog_routes.respond(self, 400, dict(ok=False, error='Preflight header not allowed', code='invalid_request'))
                else:
                    catalog_routes.respond(self, 200, dict(ok=True, methods=[method, 'OPTIONS']))
            else:
                catalog_routes.respond(self, 200, dict(ok=True))

        def do_GET(self):
            if not self._check_method_override():
                return
            if not self._allowed():
                catalog_routes.respond(self, 403, dict(ok=False, error='Origin or Host not allowed', code='forbidden'))
                return
            if not self._check_framing(is_post=False):
                return
            path = self._validate_path()
            if path is None:
                return

            if public:
                if path in PUBLIC_POST_PATHS:
                    catalog_routes.respond(self, 405, dict(ok=False, error='Method not allowed', code='method_not_allowed'))
                    return
                if path not in PUBLIC_GET_PATHS:
                    catalog_routes.respond(self, 404, dict(ok=False, error='Not found', code='not_found'))
                    return

            try:
                if not catalog_routes.get(self, catalog):
                    catalog_routes.respond(self, 404, dict(ok=False, error='Not found', code='not_found'))
            except (TimeoutError, socket.timeout):
                self.close_connection = True

        def do_POST(self):
            if not self._check_method_override():
                return
            if not self._allowed():
                catalog_routes.respond(self, 403, dict(ok=False, error='Origin or Host not allowed', code='forbidden'))
                return
            if not self._check_framing(is_post=True):
                return
            path = self._validate_path()
            if path is None:
                return

            if public:
                if path in PUBLIC_GET_PATHS:
                    catalog_routes.respond(self, 405, dict(ok=False, error='Method not allowed', code='method_not_allowed'))
                    return
                if path not in PUBLIC_POST_PATHS:
                    catalog_routes.respond(self, 404, dict(ok=False, error='Not found', code='not_found'))
                    return

            try:
                body = catalog_routes.read_body(self)
            except (TimeoutError, socket.timeout):
                self.close_connection = True
                return
            except (ServiceError, ValueError, UnicodeError):
                catalog_routes.respond(self, 400, dict(ok=False, error='Invalid JSON request', code='invalid_request'))
                return

            try:
                if not catalog_routes.post(self, body, catalog):
                    catalog_routes.respond(self, 404, dict(ok=False, error='Not found', code='not_found'))
            except (TimeoutError, socket.timeout):
                self.close_connection = True

        def do_PUT(self):
            self._handle_unsupported()

        def do_DELETE(self):
            self._handle_unsupported()

        def do_PATCH(self):
            self._handle_unsupported()

        def do_HEAD(self):
            self._handle_unsupported()

        def _handle_unsupported(self):
            if not self._allowed():
                catalog_routes.respond(self, 403, dict(ok=False, error='Origin or Host not allowed', code='forbidden'))
            else:
                catalog_routes.respond(self, 405, dict(ok=False, error='Method not allowed', code='method_not_allowed'))

        def log_message(self, *_):
            pass

    return Handler


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=3001)
    parser.add_argument('--public', action='store_true', default=False)
    parser.add_argument('--allowed-host', action='append', dest='allowed_hosts', default=None)
    parser.add_argument('--allowed-origin', action='append', dest='allowed_origins', default=None)
    parser.add_argument('--query-processes', type=int, choices=(0, 1, 2), default=2)
    parser.add_argument('--max-connections', type=int, default=16)
    parser.add_argument('--read-deadline', type=float, default=10.0)
    args = parser.parse_args(argv)

    catalog = CatalogService(args.root, query_processes=args.query_processes)
    previous = None

    def stop(*_):
        raise KeyboardInterrupt

    try:
        from .automation_query import available
        if available(args.root) and catalog.query_workers is None:
            from .store import AutomationStore
            store = AutomationStore(args.root)
            # Historical snapshots are validated when requested, not at startup.
            catalog._query_snapshot(store, store._binding()['snapshot_id'])
        if threading.current_thread() is threading.main_thread():
            previous = signal.signal(signal.SIGTERM, stop)

        handler_cls = make_handler(
            catalog,
            public=args.public,
            allowed_origins=args.allowed_origins,
            allowed_hosts=args.allowed_hosts,
            read_deadline_seconds=args.read_deadline,
        )
        with SmallBoundedHTTPServer(
            (args.host, args.port),
            handler_cls,
            max_connections=args.max_connections,
            read_deadline_seconds=args.read_deadline,
        ) as server:
            mode_str = "Public" if args.public else "Private"
            print(f'{mode_str} Catalog backend http://{args.host}:{server.server_port}', flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    finally:
        catalog.close()
        if previous is not None:
            signal.signal(signal.SIGTERM, previous)


if __name__ == '__main__':
    main()
