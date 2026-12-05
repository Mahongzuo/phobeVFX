"""Time the first full pass without visiting any test frames first. Compare warm/cold stills."""
import cv2
import argparse, runpy, threading, time
from pathlib import Path
from http.server import ThreadingHTTPServer
import numpy as np
from playwright.sync_api import sync_playwright

lib = runpy.run_path(str(Path(__file__).with_name("compare-ref.py")))
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--both", action="store_true", help="also run without preparation and compare frames")
args = parser.parse_args()
server = ThreadingHTTPServer(("127.0.0.1", 0), lib["Quiet"])
threading.Thread(target=server.serve_forever, daemon=True).start()
samples = []
with sync_playwright() as pw:
    for warm in ([1, 0] if args.both else [1]):
        browser = pw.chromium.launch(channel="chrome", args=lib["FLAGS"])
        page = browser.new_page(viewport={"width":1920, "height":1080})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        start = time.perf_counter()
        page.goto(f"http://127.0.0.1:{server.server_port}/showcase.html?capture=1&warmup={warm}")
        page.wait_for_function("window.bellfall?.state.ready", timeout=120000)
        print("warmup", warm, "ready seconds", round(time.perf_counter()-start, 2), flush=True)
        intervals = np.array(page.evaluate("""async () => {
          const d=[], raf=()=>new Promise(requestAnimationFrame);
          await raf();
          let last=performance.now();
          for(let f=0; f<836; f++){
            bellfall.benchmarkFrame(f);
            await raf();
            const t=performance.now();
            d.push(t-last);
            last=t;
          }
          return d;
        }"""))
        print("fps", round(1000/intervals.mean(),2), "p95/p99/max ms", np.percentile(intervals,[95,99,100]),
              "over 50 ms", int(sum(intervals>50)), "slow frames",
              [(i,round(t)) for i,t in enumerate(intervals) if t>50], flush=True)
        stills = {}
        for f in [15,130,180,289,352,478,590,790]:
            page.evaluate("f=>bellfall.renderFrame(f)", f)
            stills[f] = cv2.imdecode(np.frombuffer(page.screenshot(), np.uint8), cv2.IMREAD_COLOR)
        samples.append(stills)
        assert not errors, errors
        browser.close()
server.shutdown()
if args.both:
    for f in samples[0]:
        diff = cv2.absdiff(samples[0][f], samples[1][f])
        print(f, "mean absolute channel difference", round(float(diff.mean()),6),
              "max", int(diff.max()), "pixels over 3/255", int((diff.max(axis=2)>3).sum()))
