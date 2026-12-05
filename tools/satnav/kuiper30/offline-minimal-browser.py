"""KUIPER T02: standalone service-worker navigation differential; no GridAtlas DOM."""
import json
import os
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright, Error

ROOT = Path(__file__).resolve().parents[3]
ACTUAL = (ROOT / "atlas/v/satnav-offline-plan-202611281315-worker.js").read_bytes()
CACHE_ONLY = b"""
const key = new URL('__saved-field-plan__', self.registration.scope).href;
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if(e.request.mode !== 'navigate') return;
  e.respondWith(caches.match(key, {cacheName:'ventus-satnav-offline-plans-v1'})
    .then(r => r || new Response('missing', {status:503})));
});
"""
HTML = b"<!doctype html><title>Network control</title><h1>network</h1>"
SIGNATURE = "WebKit encountered an internal error"


def experiment(browser, worker, outage):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            body = worker if self.path == "/worker.js" else HTML
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript" if self.path == "/worker.js" else "text/html")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    ctx = None
    stopped = False

    def stop_origin():
        nonlocal stopped
        if not stopped:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
            stopped = True

    try:
        ctx = browser.new_context(service_workers="allow")
        page = ctx.new_page()
        url = f"http://127.0.0.1:{port}/case/"
        assert page.goto(url, wait_until="domcontentloaded").status == 200
        assert page.locator("h1").inner_text() == "network"
        page.evaluate("""async () => {
          const c = await caches.open('ventus-satnav-offline-plans-v1');
          await c.put(new URL('__saved-field-plan__', location.href),
            new Response('<!doctype html><h1>offline-marker</h1>',
              {status:200, headers:{'Content-Type':'text/html; charset=utf-8'}}));
          await navigator.serviceWorker.register('/worker.js', {scope:'./'});
          await navigator.serviceWorker.ready;
        }""")
        page.wait_for_function("navigator.serviceWorker.controller !== null")
        before = page.evaluate("""async () => {
          const r = await caches.match(new URL('__saved-field-plan__',location.href),
            {cacheName:'ventus-satnav-offline-plans-v1'});
          return {controller:!!navigator.serviceWorker.controller,
            status:r?.status, body:await r?.text()};
        }""")
        assert before["controller"] and before["status"] == 200
        assert "offline-marker" in before["body"]
        events = []
        page.on("requestfailed", lambda req: events.append({"failed": req.url, "error": req.failure}))
        if outage == "real":
            stop_origin()
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1):
                    raise AssertionError("Origin still reachable")
            except ConnectionRefusedError:
                pass
        else:
            ctx.set_offline(True)
            before["emulatedOnlineState"] = page.evaluate("navigator.onLine")
        try:
            response = page.reload(wait_until="domcontentloaded", timeout=15000)
        except Error as exc:
            return {"result": "reload-error", "error": str(exc), "events": events,
                    "signature": SIGNATURE in str(exc), "precondition": before}
        assert response is not None and response.status == 200
        assert page.locator("h1").inner_text(timeout=5000) == "offline-marker"
        return {"result": "pass", "status": response.status, "events": events,
                "precondition": before}
    finally:
        if ctx is not None:
            ctx.close()
        stop_origin()


def main():
    names = os.environ.get("LINE_TEST_BROWSERS", "chromium,webkit").split(",")
    with sync_playwright() as pw:
        for name in names:
            assert name in ("chromium", "webkit"), name
            browser = getattr(pw, name).launch()
            results = {}
            try:
                for label, worker in (("cache-only", CACHE_ONLY), ("actual-worker", ACTUAL)):
                    for outage in ("real", "emulated"):
                        key = f"{label}:{outage}"
                        results[key] = experiment(browser, worker, outage)
                        print("T02_MINIMAL", name, key, json.dumps(results[key]), flush=True)
            finally:
                browser.close()
            assert all(results[k]["result"] == "pass" for k in ("cache-only:real", "actual-worker:real")), results
            if name == "chromium":
                assert all(r["result"] == "pass" for r in results.values()), results
            else:
                for key in ("cache-only:emulated", "actual-worker:emulated"):
                    r = results[key]
                    assert r["result"] == "pass" or r.get("signature") is True, r
            print("T02_DIFFERENTIAL", name, json.dumps({k: v["result"] for k, v in results.items()}), flush=True)


if __name__ == "__main__":
    main()
