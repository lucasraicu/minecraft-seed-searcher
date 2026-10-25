"""Meaningful pytest fake-catalog tests for public HTTP boundary.

Verifies:
- Public allowlist GET (capabilities, products, snapshots, detail)
- Public allowlist POST (query, product-results, biome-scope)
- OPTIONS restricted to allowed paths/methods
- Denial of administrative endpoints (status, automation-*, sweep, BDS, unlisted)
  WITHOUT catalog/admin invocation
- Encoded and non-normalized path ambiguity rejection
- Method override header rejection
- Host and Origin header validation and untrusted forwarded header rejection
- Framing checks: duplicate Content-Length, Transfer-Encoding, oversized body
- Absolute read deadline expiration under slow drip (no background timer threads)
- SmallBoundedHTTPServer pre-thread admission limit, non-blocking 503 overload,
  and slot release/recovery
- Backwards compatibility with default private preview
"""
import io
import json
import socket
import threading
import time
from contextlib import contextmanager
from http.client import HTTPConnection

from seed_search.catalog.http_server import (
    SmallBoundedHTTPServer,
    make_handler,
    PUBLIC_GET_PATHS,
    PUBLIC_POST_PATHS,
    PUBLIC_ALL_PATHS,
)


class FakeCatalog:
    """Fake CatalogService tracking call invocations; no live backend."""
    def __init__(self):
        self.root = None
        self.capabilities_calls = 0
        self.products_calls = 0
        self.snapshots_calls = 0
        self.detail_calls = 0
        self.query_calls = 0
        self.product_results_calls = 0
        self.biome_scope_calls = 0
        self.status_calls = 0
        self.automation_status_calls = 0
        self.automation_control_calls = 0

    def capabilities(self, snapshot_id=None):
        self.capabilities_calls += 1
        return {"ok": True, "capabilities": ["seeds"]}

    def products(self, snapshot_id=None):
        self.products_calls += 1
        return {"ok": True, "products": []}

    def snapshots(self):
        self.snapshots_calls += 1
        return {"ok": True, "snapshots": ["snap1"]}

    def detail(self, snapshot_id, world_id, layout_id):
        self.detail_calls += 1
        return {"ok": True, "detail": {"snapshot_id": snapshot_id, "world_id": world_id, "layout_id": layout_id}}

    def query(self, payload):
        self.query_calls += 1
        return {"ok": True, "results": []}

    def product_results(self, payload):
        self.product_results_calls += 1
        return {"ok": True, "results": []}

    def biome_scope(self, payload):
        self.biome_scope_calls += 1
        return {"ok": True, "scope": {}}

    def status(self):
        self.status_calls += 1
        return {"ok": True, "status": "active"}

    def close(self):
        pass


@contextmanager
def running_server(catalog, public=True, max_connections=16, read_deadline_seconds=2.0,
                   inactivity_timeout=2.0, allowed_origins=None, allowed_hosts=None):
    handler_cls = make_handler(
        catalog,
        public=public,
        allowed_origins=allowed_origins,
        allowed_hosts=allowed_hosts,
        read_deadline_seconds=read_deadline_seconds,
    )
    server = SmallBoundedHTTPServer(
        ('127.0.0.1', 0),
        handler_cls,
        max_connections=max_connections,
        read_deadline_seconds=read_deadline_seconds,
        inactivity_timeout=inactivity_timeout,
    )
    port = server.server_port
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        yield f"127.0.0.1:{port}", port
    finally:
        server.shutdown()
        server.server_close()
        t.join(timeout=2.0)


def send_raw(host, port, raw_bytes, timeout=2.0):
    s = socket.create_connection(('127.0.0.1', port), timeout=timeout)
    s.sendall(raw_bytes)
    resp = b""
    s.settimeout(timeout)
    while True:
        try:
            chunk = s.recv(4096)
            if not chunk:
                break
            resp += chunk
        except (socket.timeout, ConnectionResetError, BrokenPipeError):
            break
    s.close()
    return resp


def test_public_allowlist_get_success():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        # GET /api/catalog/snapshots
        conn.request("GET", "/api/catalog/snapshots", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 200
        body = json.loads(r.read())
        assert body.get("ok") is True

        # GET /api/catalog/capabilities
        conn.request("GET", "/api/catalog/capabilities", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 200
        body = json.loads(r.read())
        assert body.get("ok") is True

        # GET /api/catalog/products
        conn.request("GET", "/api/catalog/products", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 200
        body = json.loads(r.read())
        assert body.get("ok") is True

        # GET /api/catalog/detail
        conn.request("GET", "/api/catalog/detail?snapshot_id=snap1&world_id=w1&layout_id=l1", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 200
        body = json.loads(r.read())
        assert body.get("ok") is True

        conn.close()

    assert fake.snapshots_calls == 1
    assert fake.capabilities_calls == 1
    assert fake.products_calls == 1
    assert fake.detail_calls == 1
    assert fake.status_calls == 0


def test_public_allowlist_post_success():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        headers = {"Host": host, "Content-Type": "application/json"}

        # POST /api/catalog/query
        conn.request("POST", "/api/catalog/query", body=b'{"query":"test"}', headers=headers)
        r = conn.getresponse()
        assert r.status == 200
        assert json.loads(r.read()).get("ok") is True

        # POST /api/catalog/product-results
        conn.request("POST", "/api/catalog/product-results", body=b'{"product":"test"}', headers=headers)
        r = conn.getresponse()
        assert r.status == 200
        assert json.loads(r.read()).get("ok") is True

        # POST /api/catalog/biome-scope
        conn.request("POST", "/api/catalog/biome-scope", body=b'{"scope":"test"}', headers=headers)
        r = conn.getresponse()
        assert r.status == 200
        assert json.loads(r.read()).get("ok") is True

        conn.close()

    assert fake.query_calls == 1
    assert fake.product_results_calls == 1
    assert fake.biome_scope_calls == 1
    assert fake.status_calls == 0
    assert fake.automation_control_calls == 0


def test_public_denies_admin_endpoints_without_invocation():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        denied_targets = [
            ("GET", "/api/catalog/status", None),
            ("GET", "/api/catalog/automation-status", None),
            ("POST", "/api/catalog/automation-control", b'{"revision":"catalog-automation-control-v2","action":"pause"}'),
            ("GET", "/api/catalog/sweep", None),
            ("GET", "/api/catalog/bds", None),
            ("GET", "/api/catalog/unknown", None),
            ("GET", "/status", None),
        ]

        for method, path, payload in denied_targets:
            headers = {"Host": host}
            if payload:
                headers["Content-Type"] = "application/json"
            conn.request(method, path, body=payload, headers=headers)
            r = conn.getresponse()
            assert r.status == 404, f"{method} {path} returned {r.status}, expected 404"
            r.read()

        conn.close()

    # Crucial acceptance criterion: No admin methods invoked!
    assert fake.status_calls == 0
    assert fake.automation_status_calls == 0
    assert fake.automation_control_calls == 0


def test_public_rejects_wrong_method_on_allowed_paths():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        # POST to GET endpoint
        headers = {"Host": host, "Content-Type": "application/json"}
        conn.request("POST", "/api/catalog/snapshots", body=b'{"test":1}', headers=headers)
        r = conn.getresponse()
        assert r.status == 405
        r.read()

        # GET on POST endpoint
        conn.request("GET", "/api/catalog/query", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 405
        r.read()

        # PUT / DELETE / PATCH on allowed paths
        for m in ("PUT", "DELETE", "PATCH"):
            conn.request(m, "/api/catalog/snapshots", headers={"Host": host})
            r = conn.getresponse()
            assert r.status == 405
            r.read()

        conn.close()

    assert fake.snapshots_calls == 0
    assert fake.query_calls == 0


def test_encoded_and_normalization_ambiguity_rejected():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        ambiguous_paths = [
            "/api/catalog/%2e%2e/snapshots",
            "/api/catalog/%73napshots",
            "/api/catalog//snapshots",
            "/api/catalog/snapshots/",
            "/api/catalog/../catalog/snapshots",
            "/api/catalog\\snapshots",
        ]

        for path in ambiguous_paths:
            conn.request("GET", path, headers={"Host": host})
            r = conn.getresponse()
            assert r.status == 400, f"Path {path} returned {r.status}, expected 400"
            r.read()

        conn.close()

    assert fake.snapshots_calls == 0


def test_method_override_rejected():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        for hdr in ("X-HTTP-Method-Override", "X-Method-Override", "X-HTTP-Method"):
            conn.request("GET", "/api/catalog/snapshots", headers={"Host": host, hdr: "POST"})
            r = conn.getresponse()
            assert r.status == 400
            r.read()

        conn.close()

    assert fake.snapshots_calls == 0


def test_host_and_origin_validation():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        # Disallowed host
        conn.request("GET", "/api/catalog/snapshots", headers={"Host": "evil.com"})
        r = conn.getresponse()
        assert r.status == 403
        r.read()

        # Disallowed origin
        conn.request("GET", "/api/catalog/snapshots", headers={"Host": host, "Origin": "http://evil.com"})
        r = conn.getresponse()
        assert r.status == 403
        r.read()

        # Sec-Fetch-Site cross-site
        conn.request("GET", "/api/catalog/snapshots", headers={"Host": host, "Sec-Fetch-Site": "cross-site"})
        r = conn.getresponse()
        assert r.status == 403
        r.read()

        conn.close()


def test_untrusted_forwarded_headers():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        # Raw request with spoofed forwarded host
        raw = (
            b"GET /api/catalog/snapshots HTTP/1.1\r\n"
            b"Host: evil.com\r\n"
            b"X-Forwarded-Host: " + host.encode() + b"\r\n"
            b"Forwarded: host=" + host.encode() + b"\r\n"
            b"Connection: close\r\n\r\n"
        )
        resp = send_raw("127.0.0.1", port, raw)
        assert b"403 Forbidden" in resp

    assert fake.snapshots_calls == 0


def test_explicit_allowed_authority_configuration():
    fake = FakeCatalog()
    custom_host = "catalog.internal.test:9999"
    custom_origin = "https://catalog.internal.test:9999"

    with running_server(fake, public=True, allowed_hosts={custom_host},
                        allowed_origins={custom_origin}) as (host, port):
        raw = (
            b"GET /api/catalog/snapshots HTTP/1.1\r\n"
            b"Host: " + custom_host.encode() + b"\r\n"
            b"Origin: " + custom_origin.encode() + b"\r\n"
            b"Connection: close\r\n\r\n"
        )
        resp = send_raw("127.0.0.1", port, raw)
        assert b"200 OK" in resp

    assert fake.snapshots_calls == 1


def test_framing_duplicate_content_length():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        raw = (
            b"POST /api/catalog/query HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 10\r\n"
            b"Content-Length: 10\r\n"
            b"Connection: close\r\n\r\n"
            b'{"q":"test"}'
        )
        resp = send_raw("127.0.0.1", port, raw)
        assert b"400 Bad Request" in resp
        assert b"Duplicate Content-Length" in resp

    assert fake.query_calls == 0


def test_framing_transfer_encoding():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        raw = (
            b"POST /api/catalog/query HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Type: application/json\r\n"
            b"Transfer-Encoding: chunked\r\n"
            b"Connection: close\r\n\r\n"
            b"0\r\n\r\n"
        )
        resp = send_raw("127.0.0.1", port, raw)
        assert b"400 Bad Request" in resp
        assert b"Transfer encoding unsupported" in resp

    assert fake.query_calls == 0


def test_framing_oversized_and_undersized_body():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        # Oversized body (>16384)
        raw_over = (
            b"POST /api/catalog/query HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 16385\r\n"
            b"Connection: close\r\n\r\n"
        )
        resp_over = send_raw("127.0.0.1", port, raw_over)
        assert b"413" in resp_over

        # Undersized body (<2)
        raw_under = (
            b"POST /api/catalog/query HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 1\r\n"
            b"Connection: close\r\n\r\n"
            b"x"
        )
        resp_under = send_raw("127.0.0.1", port, raw_under)
        assert b"400" in resp_under

        # Content-Length on GET
        raw_get_cl = (
            b"GET /api/catalog/snapshots HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Length: 5\r\n"
            b"Connection: close\r\n\r\n"
            b"hello"
        )
        resp_get = send_raw("127.0.0.1", port, raw_get_cl)
        assert b"400" in resp_get

    assert fake.query_calls == 0


def test_options_restricted_to_allowed_paths_and_methods():
    fake = FakeCatalog()
    with running_server(fake, public=True) as (host, port):
        conn = HTTPConnection(host)

        # Allowed GET path
        conn.request("OPTIONS", "/api/catalog/snapshots", headers={"Host": host, "Origin": f"http://localhost:{port}"})
        r = conn.getresponse()
        assert r.status == 200
        methods = r.getheader("Access-Control-Allow-Methods", "")
        assert "GET" in methods and "POST" not in methods
        r.read()

        # Allowed POST path
        conn.request("OPTIONS", "/api/catalog/query", headers={"Host": host, "Origin": f"http://localhost:{port}"})
        r = conn.getresponse()
        assert r.status == 200
        methods = r.getheader("Access-Control-Allow-Methods", "")
        assert "POST" in methods and "GET" not in methods
        r.read()

        # Denied path
        conn.request("OPTIONS", "/api/catalog/status", headers={"Host": host, "Origin": f"http://localhost:{port}"})
        r = conn.getresponse()
        assert r.status == 404
        r.read()

        for path, method, requested_headers, expected in [
            ('/api/catalog/snapshots', 'POST', 'Content-Type', 405),
            ('/api/catalog/query', 'DELETE', 'Content-Type', 405),
            ('/api/catalog/query', 'POST', 'X-HTTP-Method-Override', 400),
            ('/api/catalog/query', 'POST', 'Content-Type', 200),
        ]:
            conn.request('OPTIONS', path, headers={'Host':host,'Origin':f'http://localhost:{port}',
                'Access-Control-Request-Method':method,'Access-Control-Request-Headers':requested_headers})
            response=conn.getresponse()
            assert response.status==expected
            response.read()

        conn.close()


def test_slow_drip_expires_absolute_read_deadline():
    fake = FakeCatalog()
    # Read deadline 0.35 seconds, inactivity timeout 1.5 seconds
    with running_server(fake, public=True, read_deadline_seconds=0.35, inactivity_timeout=1.5) as (host, port):
        s = socket.create_connection(('127.0.0.1', port), timeout=2.0)
        t0 = time.monotonic()
        try:
            # Drip 1 byte every 0.08 seconds
            # Inactivity timeout (1.5s) is NEVER hit, but absolute deadline (0.35s) MUST expire
            for b in b"POST /api/catalog/query HTTP/1.1\r\nHost: 127.0.0.1\r\n":
                s.sendall(bytes([b]))
                time.sleep(0.08)
                s.setblocking(False)
                try:
                    data = s.recv(1024)
                    if data == b"":
                        break
                except (BlockingIOError, socket.error):
                    pass
                s.setblocking(True)
        except (BrokenPipeError, ConnectionResetError, socket.error):
            pass
        finally:
            elapsed = time.monotonic() - t0
            s.close()

        assert 0.25 <= elapsed < 0.9, f"Slow drip took {elapsed}s, expected expiration around 0.35s"
        assert fake.query_calls == 0


def test_admission_thread_limit_and_overload_503():
    fake = FakeCatalog()
    # Concurrency limit of 2 connections
    with running_server(fake, public=True, max_connections=2, read_deadline_seconds=2.0) as (host, port):
        s1 = socket.create_connection(('127.0.0.1', port), timeout=2.0)
        s1.sendall(
            b"POST /api/catalog/query HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 15\r\n\r\n"
        )
        time.sleep(0.05)

        s2 = socket.create_connection(('127.0.0.1', port), timeout=2.0)
        s2.sendall(
            b"POST /api/catalog/query HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n"
            b"Content-Type: application/json\r\n"
            b"Content-Length: 15\r\n\r\n"
        )
        time.sleep(0.05)

        # Connection 3 exceeds semaphore limit: should receive immediate 503 and close
        t0 = time.monotonic()
        s3 = socket.create_connection(('127.0.0.1', port), timeout=1.0)
        s3.sendall(
            b"GET /api/catalog/snapshots HTTP/1.1\r\n"
            b"Host: " + host.encode() + b"\r\n\r\n"
        )
        resp3 = b""
        s3.settimeout(1.0)
        while True:
            try:
                chunk = s3.recv(4096)
                if not chunk:
                    break
                resp3 += chunk
            except (socket.timeout, ConnectionResetError, BrokenPipeError):
                break
        elapsed3 = time.monotonic() - t0
        s3.close()

        assert b"503 Service Unavailable" in resp3
        assert b'"code":"busy"' in resp3
        assert elapsed3 < 0.5, f"Overload 503 response took {elapsed3}s; accept loop must not block"

        # Complete original requests
        s1.sendall(b'{"query":"one"}')
        resp1 = s1.recv(4096)
        s1.close()

        s2.sendall(b'{"query":"two"}')
        resp2 = s2.recv(4096)
        s2.close()

        assert b"200 OK" in resp1
        assert b"200 OK" in resp2
        assert fake.query_calls == 2


def test_admission_slot_release_and_recovery():
    fake = FakeCatalog()
    # Concurrency limit of 1 connection
    with running_server(fake, public=True, max_connections=1, read_deadline_seconds=2.0) as (host, port):
        # First connection uses the only slot
        conn1 = HTTPConnection(host)
        conn1.request("GET", "/api/catalog/snapshots", headers={"Host": host})
        r1 = conn1.getresponse()
        assert r1.status == 200
        r1.read()
        conn1.close()

        # Slot is released; subsequent connection succeeds
        conn2 = HTTPConnection(host)
        conn2.request("GET", "/api/catalog/snapshots", headers={"Host": host})
        r2 = conn2.getresponse()
        assert r2.status == 200
        r2.read()
        conn2.close()

    assert fake.snapshots_calls == 2


def test_private_preview_compatibility():
    fake = FakeCatalog()
    # Default private preview mode preserves existing behavior (allows /api/catalog/status)
    with running_server(fake, public=False) as (host, port):
        conn = HTTPConnection(host)

        conn.request("GET", "/api/catalog/snapshots", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 200
        r.read()

        conn.request("GET", "/api/catalog/status", headers={"Host": host})
        r = conn.getresponse()
        assert r.status == 200
        r.read()

        conn.close()

    assert fake.snapshots_calls == 1
    assert fake.status_calls == 1


def test_overload_does_not_wait_for_a_nonreading_peer():
    from seed_search.catalog.http_server import DeadlineSocket
    server = SmallBoundedHTTPServer(('127.0.0.1', 0), make_handler(None), max_connections=1)
    writer, reader = socket.socketpair()
    writer.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 1024)
    writer.setblocking(False)
    try:
        while True:
            writer.send(b'x' * 4096)
    except BlockingIOError:
        pass
    assert server._admission_semaphore.acquire(blocking=False)
    wrapped = DeadlineSocket(writer, write_timeout=0.2)
    started = time.monotonic()
    try:
        server.process_request(wrapped, ('local', 0))
        assert time.monotonic() - started < 0.1
    finally:
        reader.close()
        writer.close()
        server._admission_semaphore.release()
        server.server_close()
