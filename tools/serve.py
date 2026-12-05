"""Local preview. Always serve this checkout, even if another copy is running."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys, webbrowser

root = Path(__file__).resolve().parents[1]
if not (root / "node_modules/three/build/three.webgpu.js").is_file():
    raise SystemExit("Run npm ci in the project directory first.")
handler = partial(SimpleHTTPRequestHandler, directory=str(root))
for port in range(8417, 8450):
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), handler)
        break
    except OSError:
        continue
else:
    raise SystemExit("No free local port")
url = f"http://127.0.0.1:{port}/?fps=1"
print(url, flush=True)
if "--no-browser" not in sys.argv:
    webbrowser.open(url)
with server:
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
