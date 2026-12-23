"""Content-aware 16:9 crop of portrait clips for the Yas Island quiz.

For every frame: find faces (YuNet). The crop band (full width, 9:16 of the width tall)
is aimed so the faces sit a little above the band centre (head room). Frames without a
face follow where the picture moves (frame difference). The band path is smoothed per
shot (hard cuts split shots, so the crop never slides across a cut) and clamped.

Usage: python smartcrop.py <out_dir>   -> <out_dir>/<name>.mp4 + crop_debug.png
"""
import os
import sys

import cv2
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw

FF = imageio_ffmpeg.get_ffmpeg_exe()
MODEL = r"C:\Users\rafi_\Desktop\personal\personaleffects\p2\tools\face_detection_yunet_2023mar.onnx"
R = "footage/Footage/"   # run from a folder holding the unzipped Footage.zip (strip "–" and "™" from folder names)
FPS = 25
OUT_W, OUT_H = 640, 360

CLIPS = [
    ("q01_flying_aces", [("Ferrari World - Flying Aces/BKF_YASISLAND_60s_ONLINE_V3_9x16_IG_261113.mp4", 0, 2.96)]),
    ("q02_turbo_track", [("Ferrari World - Turbo Track/T-3.mp4", 0, 2.28), ("Ferrari World - Turbo Track/Turbo Track.mp4", 7.4, 9.0)]),
    ("q04_wb_world", [("Warner Bros. World/2 (1).mp4", 3.0, 6.5)]),
    ("q05_waterworld", [("Yas Waterworld/4 3.mp4", 1.0, 4.44)]),
    ("q08_ymc", [("Yas Marina Circuit/YMC.mp4", 0, 3.72)]),
    ("q10_clymb", [("Yas Skydive Arena/C-06.mp4", 0.0, 1.8, 0.2, 0.25), ("Yas Skydive Arena/Clymb.mp4", 5.7, 7.22, 0.06)]),
    ("q11_topgolf", [("Top Golf/G2.mp4", 1.5, 5.0)]),
]


def read_part(path, a, b):
    """Frames of [a, b) at FPS as HxWx3 uint8 (rotation metadata applied by ffmpeg)."""
    gen = imageio_ffmpeg.read_frames(path, input_params=["-ss", str(a)],
                                     output_params=["-t", str(b - a), "-vf", "fps=%d" % FPS])
    meta = next(gen)
    w, h = meta["size"]
    frames = [np.frombuffer(f, np.uint8).reshape(h, w, 3) for f in gen]
    return frames


def analyse(frames, det):
    """Per frame: (target centre y in px or None, weight, faces[]) + cut flags."""
    h, w = frames[0].shape[:2]
    s = 480.0 / h                       # analysis scale
    aw, ah = int(round(w * s)), 480
    det.setInputSize((aw, ah))
    band = w * 9 / 16
    out, cuts, prev = [], [], None
    for f in frames:
        small = cv2.resize(f, (aw, ah), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY).astype(np.float32)
        # hard cut = big mean change between consecutive frames
        cut = prev is not None and float(np.mean(np.abs(gray - prev))) > 38
        cuts.append(cut)
        _, faces = det.detect(cv2.cvtColor(small, cv2.COLOR_RGB2BGR))
        boxes = []
        if faces is not None:
            for fc in faces:
                x, y, fw, fh, score = fc[0], fc[1], fc[2], fc[3], fc[14]
                if score >= 0.75 and fw * fh >= 0.004 * aw * ah:
                    boxes.append((x / s, y / s, fw / s, fh / s, float(score)))
        if boxes:
            # all faces together; if they don't fit the band, favour the biggest face
            top = min(b[1] for b in boxes)
            bot = max(b[1] + b[3] for b in boxes)
            if bot - top > band * 0.95:
                big = max(boxes, key=lambda b: b[2] * b[3])
                top, bot = big[1], big[1] + big[3]
            cy = (top + bot) / 2 + band * 0.06   # face a bit above centre = head room
            out.append((cy, 1.0, boxes))
        elif prev is not None and not cut:
            d = cv2.GaussianBlur(np.abs(gray - prev), (0, 0), 6)
            rows = d.sum(axis=1)
            tot = float(rows.sum())
            if tot > 2.0 * aw * ah * 0.5:       # enough movement to follow
                cy = float((rows * np.arange(ah)).sum() / tot) / s
                cy = 0.5 * cy + 0.5 * (h / 2)  # movement is a hint, not a lock (camera shake moves everything)
                out.append((cy, 0.25, []))
            else:
                out.append((None, 0.0, []))
        else:
            out.append((None, 0.0, []))
        prev = gray
    return out, cuts


def smooth_path(targets, cuts, h, band, face_sigma=0.2, no_face_k=None):
    n = len(targets)
    lo, hi = band / 2, h - band / 2
    # split into shots at cuts
    shots, start = [], 0
    for i in range(1, n):
        if cuts[i]:
            shots.append((start, i)); start = i
    shots.append((start, n))
    path = np.zeros(n)
    for a, b in shots:
        ys = np.array([t[0] if t[0] is not None else 0.0 for t in targets[a:b]])
        ws = np.array([t[1] for t in targets[a:b]])
        face = np.array([1.0 if t[2] else 0.0 for t in targets[a:b]])
        if face.sum() >= 0.2 * (b - a):
            ws = ws * face              # a shot with faces follows the faces only
            sigma = face_sigma * FPS    # and keeps up with them (fast movers get a small sigma)
        else:
            sigma = 0.4 * FPS
            if no_face_k is not None:   # hand-set framing for face-less shots (subject the detector can't see)
                path[a:b] = lo + no_face_k * (hi - lo)
                continue
        if ws.sum() < 1e-6:
            path[a:b] = h / 2           # nothing to follow: centre
            continue
        idx = np.arange(b - a)
        for i in idx:
            g = np.exp(-0.5 * ((idx - i) / sigma) ** 2) * ws
            if g.sum() < 0.05:          # far from any evidence: use the shot's weighted mean
                path[a + i] = (ys * ws).sum() / ws.sum()
            else:
                path[a + i] = (ys * g).sum() / g.sum()
    return np.clip(path, lo, hi), shots


def write_clip(frames_out, out_path):
    w = imageio_ffmpeg.write_frames(out_path, (OUT_W, OUT_H), fps=FPS, codec="libx264", macro_block_size=8,
                                    pix_fmt_out="yuv420p", bitrate="900k",
                                    output_params=["-profile:v", "main", "-maxrate", "1200k", "-bufsize", "1800k",
                                                   "-g", "25", "-an", "-movflags", "+faststart"])
    w.send(None)
    for f in frames_out:
        w.send(np.ascontiguousarray(f))
    w.close()


def main():
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    det = cv2.FaceDetectorYN.create(MODEL, "", (270, 480), 0.7, 0.3, 5000)
    debug_rows = []
    for name, parts in CLIPS:
        frames_out, dbg = [], []
        for part in parts:
            f, a, b = part[:3]
            face_sigma = part[3] if len(part) > 3 else 0.2
            no_face_k = part[4] if len(part) > 4 else None
            frames = read_part(R + f, a, b)
            h, w = frames[0].shape[:2]
            band = w * 9 / 16
            targets, cuts = analyse(frames, det)
            path, shots = smooth_path(targets, cuts, h, band, face_sigma, no_face_k)
            nf = sum(1 for t in targets if t[2])
            print("%-16s %-28s %3d frames, %d shots, faces in %d, crop y %.0f..%.0f (centre %.0f)"
                  % (name, os.path.basename(f)[:28], len(frames), len(shots), nf, path.min() - band / 2,
                     path.max() - band / 2, h / 2 - band / 2))
            for i, fr in enumerate(frames):
                y0 = int(round(path[i] - band / 2))
                crop = fr[y0:y0 + int(round(band)), :]
                frames_out.append(cv2.resize(crop, (OUT_W, OUT_H), interpolation=cv2.INTER_AREA))
            # debug: 4 frames per part with old (centre) and new crop bands
            for k in np.linspace(0, len(frames) - 1, 4).astype(int):
                im = Image.fromarray(frames[k]).resize((135, 240))
                dr = ImageDraw.Draw(im)
                sc = 240 / h
                c0 = (h / 2 - band / 2) * sc
                dr.rectangle([0, c0, 134, c0 + band * sc], outline=(255, 60, 60), width=2)
                n0 = (path[k] - band / 2) * sc
                dr.rectangle([2, n0 + 2, 132, n0 + band * sc - 2], outline=(60, 255, 60), width=2)
                for bx in targets[k][2]:
                    dr.rectangle([bx[0] * sc, bx[1] * sc, (bx[0] + bx[2]) * sc, (bx[1] + bx[3]) * sc], outline=(255, 255, 0))
                dbg.append(im)
        out = os.path.join(out_dir, name + ".mp4")
        write_clip(frames_out, out)
        print("   -> %s %d KB" % (out, os.path.getsize(out) // 1024))
        debug_rows.append((name, dbg))
    cols = max(len(r[1]) for r in debug_rows)
    sheet = Image.new("RGB", (120 + cols * 137, len(debug_rows) * 244), (25, 25, 25))
    d = ImageDraw.Draw(sheet)
    for r, (name, ims) in enumerate(debug_rows):
        d.text((4, r * 244 + 4), name, fill=(255, 255, 0))
        for c, im in enumerate(ims):
            sheet.paste(im, (120 + c * 137, r * 244))
    sheet.save(os.path.join(out_dir, "crop_debug.png"))


if __name__ == "__main__":
    main()
