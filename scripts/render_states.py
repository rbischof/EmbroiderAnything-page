"""Mitsuba renders of a sewn design in three states (fabric only, carpet only, all threads) in one camera frame,
for compositing the sewing videos.  Uses the renderer of the paper's figures with the thread width of the sewn file.
usage: render_states.py PATTERN.npz THREAD_MM X0 Y0 X1 Y1 WIDTH SPP OUTDIR"""
import os
import sys
import tempfile

import numpy as np

os.environ["THREAD_MM"] = sys.argv[2]
os.environ.setdefault("MI_VARIANT", "cuda_ad_rgb")
os.environ.setdefault("MI_CALIB", "/space/rabischof/embroidery/page_build/mitsuba_calib.json")
sys.path.insert(0, "/space/rabischof/embroidery/rerun2_repo/scripts/render")
import mitsuba_embroidery as ME

pattern, box, width, spp, out = sys.argv[1], tuple(map(float, sys.argv[3:7])), int(sys.argv[7]), int(sys.argv[8]), sys.argv[9]
os.makedirs(out, exist_ok=True)
S, C, L = ME.load_pattern(pattern)
P = np.concatenate(S); m = 0.04 * (P.max(0) - P.min(0)).max()
design = (P[:, 0].min() - m, P[:, 1].min() - m, P[:, 0].max() + m, P[:, 1].max() + m)
with tempfile.TemporaryDirectory() as tmp:
	lookup = ME.cached_lookup(tmp)
	for name, keep in (("fabric", []), ("carpet", [i for i in range(len(S)) if L[i] == 0]), ("full", list(range(len(S))))):
		f = os.path.join(out, f"{name}.png")
		if os.path.exists(f):
			continue
		d = os.path.join(tmp, name)
		spools = ME.write_curves([S[i] for i in keep], C[keep] if keep else C[:0], L[keep] if keep else L[:0], d)
		ME.render(ME.scene_dict(spools, design, ME.ortho(box, width), lookup), spp, f)
