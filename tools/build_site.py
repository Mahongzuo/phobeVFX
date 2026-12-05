"""Build a self-contained static site from the pinned Three.js version."""
from pathlib import Path
from shutil import copy2

root = Path(__file__).resolve().parents[1]
out = root / "dist"
three = root / "node_modules/three"
if not (three / "build/three.webgpu.js").is_file():
    raise SystemExit("Run npm ci first.")


def copy(src, target):
    dest = out / target
    dest.parent.mkdir(parents=True, exist_ok=True)
    copy2(src, dest)


for name in ("index.html", "LICENSE", "NOTICE.txt", "docs/f478.jpg", "docs/preview.mp4", "assets/basalt.jpg", "assets/basalt-normal.jpg", "assets/smoke-0.png",
             "Characters/GameReady/Phoebe.glb", "Characters/GameReady/Qgirl.glb"):
    copy(root / name, name)
for pattern in ("src/**/*.js", "src/style.css", "assets/showcase/**/*.json", "assets/showcase/**/*.gz",
                "assets/showcase/bell-shards.glb"):
    for src in root.glob(pattern):
        copy(src, src.relative_to(root))
for name in ("LICENSE", "build/three.core.js", "build/three.webgpu.js", "build/three.tsl.js",
             "examples/jsm/loaders/GLTFLoader.js", "examples/jsm/utils/SkeletonUtils.js",
             "examples/jsm/utils/BufferGeometryUtils.js", "examples/jsm/tsl/display/BloomNode.js"):
    copy(three / name, "vendor/three/" + name)
html = (root / "showcase.html").read_text("utf8").replace("./node_modules/three/", "./vendor/three/")
(out / "showcase.html").write_text(html, encoding="utf8")
(out / ".nojekyll").touch()
print(out)
