"""Compare the showcase with the reference film, frame for frame.

Run from the project root. Needs Pillow, NumPy, Playwright with Chrome, and ffmpeg.

  python tools/compare-ref.py extract VIDEO          reference frames into reference/frames
  python tools/compare-ref.py sheet NAME 10,20,30    reference only, with a 10 % grid
  python tools/compare-ref.py capture 0:836          render showcase frames into reference/out
  python tools/compare-ref.py pair NAME 10,20,30     capture, then reference beside showcase
  python tools/compare-ref.py metrics                flash frames, brightness curve, anchors
  python tools/compare-ref.py video                  preview/对照-参考与复刻.mp4

Frame lists accept 10,20,30 and a:b:step ranges. Options: --cols N, --crop x,y,w,h
(fractions), --nogrid, --size WxH.
"""
import base64, json, subprocess, sys, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "reference" / "frames"
OUT = ROOT / "reference" / "out"
SHEETS = ROOT / "reference" / "sheets"
FRAMES, FPS = 836, 60
FLAGS = ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-webgpu",
         "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
         "--disable-backgrounding-occluded-windows"]


def option(name, default=None):
    if name in sys.argv:
        i = sys.argv.index(name)
        value = sys.argv[i + 1]
        del sys.argv[i:i + 2]
        return value
    return default


def flag(name):
    if name in sys.argv:
        sys.argv.remove(name)
        return True
    return False


def frames_of(text):
    out = []
    for part in text.split(","):
        if ":" in part:
            a, b, *s = (int(v) for v in part.split(":"))
            out += range(a, b, s[0] if s else 1)
        else:
            out.append(int(part))
    return out


def font(size):
    try:
        return ImageFont.truetype("consola.ttf", size)
    except OSError:
        return ImageFont.load_default()


def cell(path, width, crop, grid, label):
    im = Image.open(path).convert("RGB")
    if crop:
        x, y, w, h = crop
        im = im.crop((int(x * im.width), int(y * im.height), int((x + w) * im.width), int((y + h) * im.height)))
    im = im.resize((width, round(width * im.height / im.width)), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    if grid:
        x0, y0, w, h = crop or (0, 0, 1, 1)
        small = font(11)
        for k in range(1, 20):
            v = k / 20
            major = k % 2 == 0
            col = (255, 255, 0) if major else (120, 120, 60)
            if x0 < v < x0 + w:
                x = (v - x0) / w * im.width
                d.line([(x, 0), (x, im.height)], fill=col, width=1)
                if major:
                    d.text((x + 2, im.height - 13), f"{v:.1f}", fill=(255, 255, 0), font=small)
            if y0 < v < y0 + h:
                y = (v - y0) / h * im.height
                d.line([(0, y), (im.width, y)], fill=col, width=1)
                if major:
                    d.text((2, y + 1), f"{v:.1f}", fill=(255, 255, 0), font=small)
    f = font(max(12, width // 28))
    d.text((7, 5), label, fill=(0, 0, 0), font=f, stroke_width=3, stroke_fill=(0, 0, 0))
    d.text((7, 5), label, fill=(255, 235, 60), font=f)
    return im


def sheet(name, frames, cols, crop, grid, both, width=None):
    SHEETS.mkdir(parents=True, exist_ok=True)
    width = width or (1920 if both else 1600) // cols // (2 if both else 1)
    cells = []
    for f in frames:
        a = cell(REF / f"f{f:04d}.jpg", width, crop, grid, f"f{f} {f / FPS:.2f}s")
        if both:
            b = cell(OUT / f"f{f:04d}.jpg", width, crop, grid, "now")
            pair = Image.new("RGB", (width * 2 + 2, a.height), (255, 255, 255))
            pair.paste(a, (0, 0))
            pair.paste(b.resize(a.size), (width + 2, 0))
            a = pair
        cells.append(a)
    w, h = cells[0].size
    rows = -(-len(cells) // cols)
    out = Image.new("RGB", (cols * (w + 4), rows * (h + 4)), (40, 40, 40))
    for i, c in enumerate(cells):
        out.paste(c, ((i % cols) * (w + 4), (i // cols) * (h + 4)))
    dest = SHEETS / f"{name}.jpg"
    out.save(dest, quality=88)
    print(dest)


class Quiet(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def capture(frames, size=(1280, 720), points=False, quality=92):
    """Render the given frames in Chrome. Returns projected anchor points when asked."""
    from playwright.sync_api import sync_playwright

    OUT.mkdir(parents=True, exist_ok=True)
    ThreadingHTTPServer.allow_reuse_address = False
    for port in range(18751, 18851):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Quiet)
            break
        except OSError:
            continue
    threading.Thread(target=server.serve_forever, daemon=True).start()
    found = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=FLAGS)
        page = browser.new_page(viewport={"width": size[0], "height": size[1]}, device_scale_factor=1)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(f"http://127.0.0.1:{port}/showcase.html?capture=1")
        try:
            page.wait_for_function("window.bellfall?.state.ready", timeout=120000)
        except Exception:
            raise SystemExit("showcase did not start: " + " | ".join(errors[:6]))
        print("backend", page.evaluate("document.querySelector('#backend').textContent"), flush=True)
        cdp = page.context.new_cdp_session(page)
        for n, f in enumerate(frames):
            page.evaluate("f => bellfall.renderFrame(f)", f)
            if errors:
                raise SystemExit("page error: " + " | ".join(errors[:6]))
            data = cdp.send("Page.captureScreenshot", {"format": "jpeg", "quality": quality, "fromSurface": True})
            (OUT / f"f{f:04d}.jpg").write_bytes(base64.b64decode(data["data"]))
            if points:
                found[f] = page.evaluate("f => bellfall.anchors(f)", f)
            if n % 60 == 59:
                print("captured", n + 1, "of", len(frames), flush=True)
        browser.close()
    server.shutdown()
    return found


def luminance(folder, frames):
    values = []
    for f in frames:
        im = Image.open(folder / f"f{f:04d}.jpg").convert("L").resize((160, 90))
        values.append(float(np.asarray(im).mean()) / 255)
    return np.array(values)


def flashes(curve, near):
    """Brightest frame within six frames of each expected flash."""
    return [int(max(range(max(0, f - 6), min(len(curve), f + 7)), key=lambda i: curve[i])) for f in near]


def metrics():
    every = list(range(FRAMES))
    missing = [f for f in every if not (OUT / f"f{f:04d}.jpg").exists()]
    if missing:
        raise SystemExit(f"{len(missing)} showcase frames missing; run capture 0:{FRAMES} first")
    ref, cur = luminance(REF, every), luminance(OUT, every)
    expected = [179, 474, 569]
    a, b = flashes(ref, expected), flashes(cur, expected)
    report = {"flash_reference": a, "flash_showcase": b, "flash_offset": [y - x for x, y in zip(a, b)],
              "brightness_correlation": round(float(np.corrcoef(ref, cur)[0, 1]), 4),
              "brightness_mean_abs_difference": round(float(np.abs(ref - cur).mean()), 4),
              "brightness_reference_mean": round(float(ref.mean()), 4),
              "brightness_showcase_mean": round(float(cur.mean()), 4)}
    anchors = ROOT / "reference" / "anchors.json"
    if anchors.exists():
        marks = {int(k): v for k, v in json.loads(anchors.read_text("utf8")).items()}
        found = capture(sorted(marks), points=True)
        rows, worst = [], 0
        for f, wanted in sorted(marks.items()):
            for name, (x, y) in wanted.items():
                got = found[f].get(name)
                if not got:
                    continue
                # Both axes are measured against the frame width. A landmark read off the
                # film on one axis only (null on the other) is compared on that axis.
                dx = 0 if x is None else got[0] - x
                dy = 0 if y is None else (got[1] - y) * 9 / 16
                d = float(np.hypot(dx, dy))
                rows.append([f, name, round(d, 4)])
                worst = max(worst, d)
        report["anchor_count"] = len(rows)
        report["anchor_mean_offset"] = round(float(np.mean([r[2] for r in rows])), 4) if rows else None
        report["anchor_worst_offset"] = round(worst, 4)
        report["anchors_over_3_percent"] = [r for r in rows if r[2] > 0.03]
    (ROOT / "reference" / "metrics.json").write_text(json.dumps(report, indent=1, ensure_ascii=False), "utf8")
    np.savetxt(ROOT / "reference" / "brightness.csv", np.c_[every, ref, cur], fmt="%.4f", delimiter=",",
               header="frame,reference,showcase", comments="")
    print(json.dumps(report, indent=1, ensure_ascii=False))


def video():
    dest = ROOT / "preview" / "对照-参考与复刻.mp4"
    graph = ("[0:v]scale=1280:720,drawtext=text='reference':x=24:y=20:fontsize=26:fontcolor=white@0.8[a];"
             "[1:v]scale=1280:720,drawtext=text='showcase  f%{n}':x=24:y=20:fontsize=26:fontcolor=white@0.8[b];"
             "[a][b]hstack=inputs=2[v]")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "60", "-i", str(REF / "f%04d.jpg"),
                    "-framerate", "60", "-i", str(OUT / "f%04d.jpg"), "-filter_complex", graph, "-map", "[v]",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart", str(dest)], check=True)
    print(dest, dest.stat().st_size)


if __name__ == "__main__":
    cols = int(option("--cols", 0))
    crop = option("--crop")
    crop = tuple(float(v) for v in crop.split(",")) if crop else None
    size = tuple(int(v) for v in option("--size", "1280x720").split("x"))
    nogrid = flag("--nogrid")
    mode = sys.argv[1]
    if mode == "extract":
        REF.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", sys.argv[2], "-vf", "scale=1280:720:flags=area",
                        "-q:v", "3", "-start_number", "0", str(REF / "f%04d.jpg")], check=True)
    elif mode == "sheet":
        frames = frames_of(sys.argv[3])
        sheet(sys.argv[2], frames, cols or 2, crop, not nogrid, False)
    elif mode == "capture":
        capture(frames_of(sys.argv[2]), size)
    elif mode == "pair":
        frames = frames_of(sys.argv[3])
        capture(frames, size)
        sheet(sys.argv[2], frames, cols or 2, crop, False, True)
    elif mode == "metrics":
        metrics()
    elif mode == "video":
        video()
    else:
        raise SystemExit(__doc__)
