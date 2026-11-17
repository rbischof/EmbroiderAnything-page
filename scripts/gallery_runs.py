"""Gallery: generate the pattern of each image with the released code, path-trace it, and save the input crop.
Worker K of N takes every N-th ID.  Outputs per ID in OUT/<id>/: pattern.npz, metrics.json, render.jpg, input.jpg.
usage: gallery_runs.py IDS.json UHRSD_TEST OUT K N   (at most 4 images per call; exit code 3 while more remain)"""
import json
import os
import sys
import tempfile
import time

import numpy as np
from PIL import Image

sys.path.insert(0, "/space/rabischof/embroidery/release/EmbroiderAnything")
import mitsuba as mi
import torch
mi.set_variant("cuda_ad_rgb")
from embroidery import render as RD
from embroidery import features
from embroidery.features import load
from embroidery.metrics import metrics
from embroidery.pipeline import Config, run


def gpu_locked(f):
	"""One feature extraction per GPU at a time: AnyUp needs up to about 20 GB while it runs."""
	import fcntl
	def g(*a, **k):
		with open(f"/space/rabischof/embroidery/page_build/gpu{os.environ.get('CUDA_VISIBLE_DEVICES', '0')}.lock", "w") as fh:
			fcntl.flock(fh, fcntl.LOCK_EX)
			try:
				return f(*a, **k)
			finally:
				torch.cuda.empty_cache()
	return g


features.features = gpu_locked(features.features)

ids, uhrsd, out, k, n = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
cfg = Config()
lookup = RD.lookup()
todo = [i for i in ids[k::n] if not os.path.exists(os.path.join(out, i, "render.jpg"))]
if not todo:
	sys.exit(0)
for i in todo[:4]:                        # then exit: the feature step leaks host memory, so the caller restarts us
	d = os.path.join(out, i)
	t0 = time.time()
	img, mask = f"{uhrsd}/images/{i}.jpg", f"{uhrsd}/masks/{i}.png"
	r = run(img, mask, cfg, d)
	m, _ = metrics(r["strokes"], r["colors"], r["layers"], r["pattern"], r["img"], r["ind"],
	               (float(r["xaxis"][-1]), float(r["yaxis"][-1])), cfg)
	m["segments"] = r["n_segments"]
	json.dump(m, open(os.path.join(d, "metrics.json"), "w"), indent=1)
	img_full = load(img, mask, cfg)[0]                     # the cropped input, y-up
	Image.fromarray((np.flipud(img_full) * 255).astype(np.uint8)).save(os.path.join(d, "input.jpg"), quality=90)
	S, C, L = RD.load_pattern(os.path.join(d, "pattern.npz"))
	P = np.concatenate(S); mm = 0.04 * (P.max(0) - P.min(0)).max()
	box = (P[:, 0].min() - mm, P[:, 1].min() - mm, P[:, 0].max() + mm, P[:, 1].max() + mm)
	width = 1400 if box[2] - box[0] >= box[3] - box[1] else round(1400 * (box[2] - box[0]) / (box[3] - box[1]))
	with tempfile.TemporaryDirectory() as tmp:
		scene = mi.load_dict(RD.scene_dict(RD.write_curves(S, C, L, tmp), box, box, width, lookup))
		im = sum(np.array(mi.render(scene, spp=32, seed=s)) for s in range(8)) / 8
	rgb = np.clip(np.where(im <= 0.0031308, 12.92 * im, 1.055 * np.power(np.maximum(im, 0), 1 / 2.4) - 0.055), 0, 1)
	Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).save(os.path.join(d, "render.jpg"), quality=90)
	print(i, f"{time.time() - t0:.0f} s", m["machine_min"], "min", flush=True)
sys.exit(3 if len(todo) > 4 else 0)
