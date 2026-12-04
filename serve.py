#!/usr/bin/env python3
"""Serve the Gate 0 walk (adapted from La Perle web/serve.py).

    python3 web/serve.py            -> http://<this-mac>.local:8093  (and the LAN IP, printed)
    python3 web/serve.py --local    -> only this Mac (127.0.0.1)
    python3 web/serve.py --port 9000

Plain http.server with the right MIME types (.glb .wasm .js .hdr), revalidating cache headers
(the browser asks "changed?" on every load, so a re-export shows up on reload) and threads.
"""
import argparse, http.server, os, socket, socketserver, sys

HERE = os.path.dirname(os.path.abspath(__file__))

TYPES = {
    ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".bin": "application/octet-stream",
    ".wasm": "application/wasm", ".js": "text/javascript", ".mjs": "text/javascript",
    ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "image/ktx2",
    ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".css": "text/css",
    ".html": "text/html", ".svg": "image/svg+xml",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=HERE, **k)

    def end_headers(self):
        # revalidate every time (Last-Modified / 304), never serve a stale export
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "--quiet" not in sys.argv:
            sys.stderr.write("  %s\n" % (fmt % args))


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))     # no packet is sent; just picks the outgoing interface
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8093)
    ap.add_argument("--local", action="store_true", help="bind 127.0.0.1 only")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args()
    host = "127.0.0.1" if a.local else "0.0.0.0"
    httpd = Server((host, a.port), Handler)
    print("\n  Gate 0 graybox is running.\n")
    print("  On this Mac:     http://localhost:%d" % a.port)
    if not a.local:
        ip = lan_ip()
        if ip:
            print("  On your iPhone:  http://%s:%d   (same Wi-Fi)" % (ip, a.port))
        print("  Debug numbers:   add ?debug to the address")
    print("\n  Ctrl+C to stop.\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
