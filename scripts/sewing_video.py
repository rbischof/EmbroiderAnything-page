"""Sewing video of one design, with a static camera on the whole design.

Each frame is composited from three renders of the design in the same camera (fabric only, carpet only, all threads,
from render_states.py): a pixel shows the full render once the first top-layer stitch covering it is sewn, the carpet
render once the first carpet stitch covering it is sewn, and the fabric before.  Stitches are sewn in the machine's
order (export.thread_loads).  A ring marks the needle, a label shows the machine time so far and the thread.  The
sewing speeds up exponentially, and the video ends with a crossfade to the photograph of the stitch-out, registered
to the renders.

usage: sewing_video.py PATTERN.npz STATES_DIR PHOTO X0 Y0 X1 Y1 OUT.mp4"""
import os
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, "/space/rabischof/embroidery/release/EmbroiderAnything")
from embroidery.export import build_pattern, thread_loads
from pyembroidery.EmbConstant import STITCH, TRIM

OUT_W, FPS = 1080, 30
SEW_S, HOLD_S, FADE_S, PHOTO_S = 32.0, 1.0, 1.5, 3.5
V0 = 4.0                            # stitches per frame at the start
FOOT_MM = 0.6                       # footprint width of a stitch in the index buffers (thread 0.4 mm plus its shadow)
FONT = "/space/rabischof/embroidery/lean_out/stitch_gif/fonts/PublicSans.ttf"


def font(px, weight=500):
	f = ImageFont.truetype(FONT, px)
	f.set_variation_by_axes([weight])
	return f


def main(pattern, states, photo, box, out):
	z = np.load(pattern)
	keys = sorted((k for k in z.files if k.startswith("stroke_") and k[7:].isdigit()), key=lambda k: int(k[7:]))
	S = [np.asarray(z[k], float) * float(z["scale_mm"]) for k in keys]
	C, L = np.asarray(z["stroke_colors"]), np.asarray(z["stroke_layers"])
	fabric, carpet, full = (cv2.cvtColor(cv2.imread(os.path.join(states, f"{n}.png")), cv2.COLOR_BGR2RGB).astype(np.float32)
	                        for n in ("fabric", "carpet", "full"))
	H, W = full.shape[:2]
	x0, y0, x1, y1 = box
	px = lambda p: np.column_stack([(p[:, 0] - x0) / (x1 - x0) * W, (y1 - p[:, 1]) / (y1 - y0) * H])

	# the sewing sequence: needle points in order, with their thread load and stroke
	loads = thread_loads(S, C, L)
	pts, load_of, stroke_of = [], [], []
	for li, (_, idxs) in enumerate(loads):
		for i in idxs:
			pts.append(S[i]); load_of += [li] * len(S[i]); stroke_of += [i] * len(S[i])
	P = np.vstack(pts); load_of = np.asarray(load_of); stroke_of = np.asarray(stroke_of)
	N = len(P)
	first = np.r_[True, stroke_of[1:] != stroke_of[:-1]]               # the first point of every stroke
	cuts_before = np.cumsum(first) - 1                                  # strokes started before: cuts or thread changes
	# the timer ends at the machine time of the exported file (stitches / 800 + 12 s per cut)
	cmds = [c for _, _, c in build_pattern([s / float(z["scale_mm"]) for s in S], C, L, float(z["scale_mm"])).stitches]
	total_min = sum(c == STITCH for c in cmds) / 800 + sum(c == TRIM for c in cmds) * 12 / 60
	time_scale = total_min / (N / 800 + cuts_before[-1] * 12 / 60)
	# per layer, the sequence index at which each pixel is first covered (drawn from the last stitch to the first)
	t = max(1, int(round(FOOT_MM / (x1 - x0) * W)))
	first_cover = {l: np.full((H, W), np.inf, np.float32) for l in (0, 1)}
	starts = np.flatnonzero(first)
	for s, e in reversed(list(zip(starts, np.r_[starts[1:], N]))):
		lay = min(int(L[stroke_of[s]]), 1)                                # ridge threads (layer 2) count as top layer
		q = np.round(px(P[s:e]) * 16).astype(np.int32)                   # 4 fractional bits
		for a in range(e - s - 1, -1, -1):
			b = min(a + 1, e - s - 1)
			cv2.line(first_cover[lay], tuple(q[a]), tuple(q[b]), float(s + b), t, cv2.LINE_8, 4)
	# composite at half resolution (a min over 2x2 keeps the first covering stitch), shown at OUT_W
	half = lambda a: cv2.resize(a, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
	fabric2, carpet2, full2 = half(fabric), half(carpet), half(full)
	cover2 = {l: v[:H // 2 * 2, :W // 2 * 2].reshape(H // 2, 2, W // 2, 2).min(axis=(1, 3)) for l, v in first_cover.items()}
	out_h = int(round(OUT_W * H / W / 2)) * 2
	shrink = lambda a: cv2.resize(a, (OUT_W, out_h), interpolation=cv2.INTER_AREA)
	g = OUT_W / W
	ph = cv2.cvtColor(cv2.imread(photo), cv2.COLOR_BGR2RGB)
	photo_v = cv2.resize(ph, (OUT_W, out_h), interpolation=cv2.INTER_AREA).astype(np.float32)
	final = shrink(full)

	# sewing speed: k(f) = N (exp(b f / F) - 1) / (exp(b) - 1), with b such that the first frame sews V0 stitches
	F = int(SEW_S * FPS)
	lo, hi = 1e-3, 30.0
	for _ in range(60):
		b = 0.5 * (lo + hi)
		if N * b / ((np.exp(b) - 1) * F) > V0: lo = b
		else: hi = b
	k_of = lambda f: int(np.ceil(N * (np.exp(b * f / F) - 1) / (np.exp(b) - 1)))

	ff = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OUT_W}x{out_h}", "-r", str(FPS),
	      "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]
	enc = subprocess.Popen(ff, stdin=subprocess.PIPE)
	fs = round(26 * OUT_W / 1080)
	f_small, f_label = font(fs, 500), font(fs, 600)

	def hud(frame, k, label=None):
		im = Image.fromarray(frame); d = ImageDraw.Draw(im)
		if k is not None:
			kk = max(k - 1, 0)
			minutes = (k / 800 + cuts_before[kk] * 12 / 60) * time_scale
			col = tuple(int(255 * v) for v in C[stroke_of[kk]])
			txt = f"{int(minutes // 60)}:{int(minutes % 60):02d} h machine time   ·   thread {int(load_of[kk]) + 1} of {len(loads)}"
			x, y = 34, out_h - 58
			d.rounded_rectangle([x - 14, y - 12, x + 32 + d.textlength(txt, font=f_small) + 16, y + 40], 10, fill=(250, 248, 244))
			d.ellipse([x, y + 2, x + 22, y + 24], fill=col, outline=(40, 40, 40), width=2)
			d.text((x + 34, y + 1), txt, fill=(30, 30, 30), font=f_small)
		if label:
			w = d.textlength(label, font=f_label)
			d.rounded_rectangle([OUT_W - w - 62, out_h - 70, OUT_W - 30, out_h - 22], 10, fill=(250, 248, 244))
			d.text((OUT_W - w - 46, out_h - 59), label, fill=(30, 30, 30), font=f_label)
		return np.asarray(im)

	poster = None
	for f in range(1, F + 1):
		k = min(k_of(f), N)
		img = np.where((cover2[1] < k)[..., None], full2, np.where((cover2[0] < k)[..., None], carpet2, fabric2))
		frame = np.clip(shrink(img), 0, 255).astype(np.uint8)
		q = px(P[k - 1:k])[0] * g
		c = (int(q[0]), int(q[1]))
		cv2.circle(frame, c, 15, (255, 255, 255), 3, cv2.LINE_AA)
		cv2.circle(frame, c, 13, (25, 25, 25), 3, cv2.LINE_AA)
		cv2.circle(frame, c, 2, (25, 25, 25), -1, cv2.LINE_AA)
		frame = hud(frame, k)
		enc.stdin.write(frame.tobytes())
		if f == F:
			poster = frame
	for f in range(int(HOLD_S * FPS)):
		enc.stdin.write(hud(np.clip(final, 0, 255).astype(np.uint8), N).tobytes())
	for f in range(int(FADE_S * FPS)):
		a = (f + 1) / (FADE_S * FPS); a = a * a * (3 - 2 * a)
		enc.stdin.write(np.clip(final * (1 - a) + photo_v * a, 0, 255).astype(np.uint8).tobytes())
	still = hud(np.clip(photo_v, 0, 255).astype(np.uint8), None, "the real stitch-out")
	for f in range(int(PHOTO_S * FPS)):
		enc.stdin.write(still.tobytes())
	enc.stdin.close(); enc.wait()
	Image.fromarray(poster).save(out[:-4] + "_poster.jpg", quality=88)
	print(out, N, "stitches,", len(loads), "threads,", int(first.sum()), "strokes,", f"{total_min:.1f} min")


if __name__ == "__main__":
	main(sys.argv[1], sys.argv[2], sys.argv[3], tuple(map(float, sys.argv[4:8])), sys.argv[8])
