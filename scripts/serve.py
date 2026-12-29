"""Local dev server for Slide It !! that tells the browser never to cache, so
edits to the HTML, CSS and JS show up on a normal refresh.

Usage: python scripts/serve.py [port] [--lan]   (default port 8780)

Only this computer can open it. Add --lan to try the game on a phone: anyone on
the same network can then open every file in the game's folder, so stop it afterwards.
"""
import functools
import http.server
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()


args = sys.argv[1:]
host = '' if '--lan' in args else '127.0.0.1'
ports = [a for a in args if a != '--lan']
port = int(ports[0]) if ports else 8780
handler = functools.partial(NoCacheHandler, directory=ROOT)
http.server.ThreadingHTTPServer((host, port), handler).serve_forever()
