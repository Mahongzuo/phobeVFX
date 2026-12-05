"""1080p browser playback timing, random access and whole-device memory deltas."""

import sys, runpy, threading, time, json, subprocess, statistics, base64
from pathlib import Path
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import numpy as np, cv2

lib = runpy.run_path(str(Path(__file__).with_name("compare-ref.py")))
server = ThreadingHTTPServer(("127.0.0.1", 0), lib["Quiet"])
threading.Thread(target=server.serve_forever, daemon=True).start()


def mem():
    return [
        int(x)
        for x in subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"]
        ).split()
    ]


(lib["ROOT"] / "reference/v5").mkdir(parents=True, exist_ok=True)
before = mem()
samples = []
errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome", args=lib["FLAGS"])
    p = b.new_page(viewport=dict(width=1920, height=1080))
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    t = time.time()
    p.goto(f"http://127.0.0.1:{server.server_port}/showcase.html?capture=1")
    p.wait_for_function("window.bellfall?.state.ready", timeout=60000)
    load = time.time() - t
    cdp = p.context.new_cdp_session(p)
    images = {}
    diff = {}
    checks = (
        [
            176,
            178,
            285,
            296,
            319,
            342,
            348,
            352,
            357,
            364,
            367,
            475,
            485,
            554,
            565,
            586,
            603,
            700,
        ]
        if any(v in sys.argv for v in ("--v3", "--v4", "--v5"))
        else [293, 342, 594, 55, 550]
    )
    if "--v5" in sys.argv:
        checks = [235, 249, 260, 276, 285, 296, 311, 320, 324, 326, 329, 334, 352, 558]
    for f in checks + checks:
        pos = p.evaluate(
            "async f=>{await bellfall.renderFrame(f);return bellfall.diagnostics()}", f
        )
        a = cv2.imdecode(
            np.frombuffer(
                base64.b64decode(
                    cdp.send("Page.captureScreenshot", {"format": "png"})["data"]
                ),
                np.uint8,
            ),
            1,
        )
        if f in images:
            diff[f] = [
                float(cv2.absdiff(a, images[f][0]).mean()),
                float(np.linalg.norm(np.subtract(pos["edge"], images[f][1]["edge"]))),
            ]
        images[f] = (a, pos)
    done = threading.Event()

    def monitor():
        while not done.wait(0.7):
            samples.append(mem())

    threading.Thread(target=monitor, daemon=True).start()
    timings = p.evaluate(
        """async()=>{let last=performance.now(),d=[];for(let f=0;f<836;f++){
      await new Promise(requestAnimationFrame);const t=performance.now();d.push(t-last);last=t;bellfall.benchmarkFrame(f)
    }return d.slice(1)}"""
    )
    done.set()
    result = dict(
        backend=p.locator("#backend").inner_text(),
        loadSeconds=load,
        seekDiff=diff,
        meanFPS=1000 / np.mean(timings),
        p95ms=np.percentile(timings, 95),
        over25=sum(x > 25 for x in timings),
        beforeMiB=before,
        peakMiB=np.max(samples, axis=0).tolist(),
        errors=errors[:5],
    )
    print(result, flush=True)
    (
        lib["ROOT"]
        / "reference"
        / (
            "v5"
            if "--v5" in sys.argv
            else "v4" if "--v4" in sys.argv else "v3" if "--v3" in sys.argv else "v2"
        )
        / "benchmark.json"
    ).write_text(json.dumps(result, indent=2))
    b.close()
server.shutdown()
