"""Render and measure the live WebGPU showcase, without replacing the original comparison."""

import runpy, sys, json, time, threading, base64, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer

lib = runpy.run_path(str(Path(__file__).with_name("compare-ref.py")))
root = lib["ROOT"]
qa = (
    root / "reference/v4"
    if "--v4" in sys.argv
    else root / ("reference/v3" if "--v3" in sys.argv else "reference/v2")
)
if "--v5" in sys.argv:
    qa = root / "reference/v5"
frames = lib["frames_of"](sys.argv[1])
full = "--full" in sys.argv
out = qa / ("out" if full else "checks")
out.mkdir(parents=True, exist_ok=True)
server = ThreadingHTTPServer(("127.0.0.1", 0), lib["Quiet"])
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=lib["FLAGS"])
    page = browser.new_page(
        viewport=dict(width=1920 if full else 1280, height=1080 if full else 720)
    )
    errors = []

    def error(s):
        if len(errors) < 6:
            print(str(s)[:1700], flush=True)
        errors.append(str(s))

    page.on("pageerror", error)
    page.on("console", lambda m: error(m.text) if m.type == "error" else None)
    start = time.time()
    page.goto(f"http://127.0.0.1:{server.server_port}/showcase.html?capture=1")
    page.wait_for_function(
        "window.bellfall?.state.ready || window.bellfall?.state.error", timeout=120000
    )
    print(
        page.evaluate(
            '[document.querySelector("#backend").textContent,bellfall.state]'
        ),
        flush=True,
    )
    if errors:
        raise RuntimeError(errors[0])
    cdp = page.context.new_cdp_session(page)
    data = {"load": time.time() - start, "frames": {}}
    for i, f in enumerate(frames):
        info = page.evaluate(
            "async f=>{await bellfall.renderFrame(f);return {diag:bellfall.diagnostics(),anchors:bellfall.anchors(f)}}",
            f,
        )
        shot = cdp.send(
            "Page.captureScreenshot",
            {"format": "jpeg", "quality": 97, "fromSurface": True},
        )
        (out / f"f{f:04d}.jpg").write_bytes(base64.b64decode(shot["data"]))
        data["frames"][f] = info
        if i % 40 == 0:
            print(f, round(time.time() - start, 1), info["diag"]["screen"], flush=True)
        if errors:
            raise RuntimeError(errors[0])
    # A partial retake must not discard measurements for the untouched frames.
    report = out / "measure.json"
    if full and len(frames) < 836 and report.exists():
        previous = json.loads(report.read_text())
        previous["frames"].update({str(f): v for f, v in data["frames"].items()})
        data = previous
    report.write_text(json.dumps(data))
    browser.close()
server.shutdown()
