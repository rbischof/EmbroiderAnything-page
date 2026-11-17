"""Mitsuba renders of a sewn design in three states (fabric only, carpet only, all threads) in one camera frame,
for compositing the sewing videos.  usage: render_states.py PATTERN.npz BOX_X0 BOX_Y0 BOX_X1 BOX_Y1 WIDTH SPP OUTDIR"""
import os, sys, tempfile
import numpy as np
sys.path.insert(0, "/space/rabischof/embroidery/release/EmbroiderAnything")
import mitsuba as mi
mi.set_variant("cuda_ad_rgb")
from embroidery import render as RD

pattern, box, width, spp, out = sys.argv[1], tuple(map(float, sys.argv[2:6])), int(sys.argv[6]), int(sys.argv[7]), sys.argv[8]
os.makedirs(out, exist_ok=True)
S, C, L = RD.load_pattern(pattern)
P = np.concatenate(S); m = 0.04 * (P.max(0) - P.min(0)).max()
design = (P[:, 0].min() - m, P[:, 1].min() - m, P[:, 0].max() + m, P[:, 1].max() + m)
lookup = RD.lookup()
for name, keep in (("fabric", []), ("carpet", [i for i in range(len(S)) if L[i] == 0]), ("full", list(range(len(S))))):
	f = os.path.join(out, f"{name}.png")
	if os.path.exists(f):
		continue
	with tempfile.TemporaryDirectory() as tmp:
		spools = RD.write_curves([S[i] for i in keep], C[keep] if keep else C[:0], L[keep] if keep else L[:0], tmp)
		scene = mi.load_dict(RD.scene_dict(spools, design, box, width, lookup))
		img = sum(np.array(mi.render(scene, spp=spp // 8, seed=k)) for k in range(8)) / 8
	mi.util.write_bitmap(f, img, write_async=False)
	print(f, img.shape, flush=True)
