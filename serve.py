#!/usr/bin/env python3
"""Lokaler Testserver fuer die Woerterbuch-App.

    python3 serve.py           -> http://127.0.0.1:8765  (nur dieser Mac)
    python3 serve.py --lan     -> auch fuer Geraete im gleichen WLAN

Nur zum Entwickeln und Ausprobieren. Service Worker und 'Zum Home-Bildschirm'
brauchen HTTPS, also die GitHub-Pages-Adresse.
"""
import http.server, socketserver, os, sys, socket

PORT = int(os.environ.get("PORT") or 8765)   # Vorschau-Werkzeuge geben den Port per Umgebungsvariable vor
os.chdir(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Beim Entwickeln nichts cachen, sonst sieht man Aenderungen nicht.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("  %s\n" % (fmt % args))


host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer((host, PORT), Handler) as httpd:
    print("Woerterbuch laeuft auf  http://127.0.0.1:%d" % PORT)
    if host == "0.0.0.0":
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            print("Im WLAN erreichbar unter  http://%s:%d" % (s.getsockname()[0], PORT))
            s.close()
        except OSError:
            pass
    print("Beenden mit Strg+C")
    httpd.serve_forever()
