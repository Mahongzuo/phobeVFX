"""Encode the standalone and comparison videos from the same frame-accurate frame sequence."""

import subprocess, sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
version = next((v for v in ("v5", "v4", "v3") if "--" + v in sys.argv), "v2")
seq = root / "reference" / version / "out/f%04d.jpg"
ref = root / "reference/frames/f%04d.jpg"
assert all((seq.parent / f"f{i:04d}.jpg").is_file() for i in range(836))
(root / "preview").mkdir(exist_ok=True)
for pair, name in [
    (False, "钟裂-逐帧精修V2-1080p60.mp4"),
    (True, "对照-参考与精修V2.mp4"),
]:
    if pair and not all((ref.parent / f"f{i:04d}.jpg").is_file() for i in range(836)):
        print("Reference frames absent. Skipping side-by-side export.")
        continue
    name = name.replace("V2", version.upper())
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-framerate",
        "60",
        "-i",
        str(seq),
    ]
    if pair:
        cmd += [
            "-framerate",
            "60",
            "-i",
            str(ref),
            "-filter_complex",
            "[1:v]scale=1280:720,drawtext=text='reference':x=20:y=18:fontsize=25:fontcolor=white@0.8[a];[0:v]scale=1280:720:flags=lanczos,drawtext=text='V2   f%{n}':x=20:y=18:fontsize=25:fontcolor=white@0.8[b];[a][b]hstack=inputs=2[v]",
            "-map",
            "[v]",
        ]
    cmd += [
        "-frames:v",
        "836",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "15",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(root / "preview" / name),
    ]
    cmd = [x.replace("V2   f", version.upper() + "   f") for x in cmd]
    subprocess.run(cmd, check=True)
