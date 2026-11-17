"""Watershed seeds for the flooding view: for each atomic segment, the lowest point of its basin in the edge
strength (among equally low pixels, the one closest to their centroid).  Writes seeds.json next to atoms.png and
height.png: [[x, y, h], ...] in pixels of those images (y down), h in 0..255.
usage: seeds.py EXAMPLE_DIR..."""
import json
import os
import sys

import numpy as np
from PIL import Image


def write_seeds(d):
	a = np.asarray(Image.open(os.path.join(d, "atoms.png")).convert("RGB")).astype(np.int64)
	ids = (a[..., 0] << 16) | (a[..., 1] << 8) | a[..., 2]
	h = np.asarray(Image.open(os.path.join(d, "height.png")).convert("L")).astype(np.int64)
	order = np.lexsort((h.ravel(), ids.ravel()))                 # by atom, then by height
	ids_s, h_s = ids.ravel()[order], h.ravel()[order]
	starts = np.flatnonzero(np.r_[True, ids_s[1:] != ids_s[:-1]])
	ends = np.r_[starts[1:], len(order)]
	W = ids.shape[1]
	seeds = []
	for s, e in zip(starts, ends):
		if ids_s[s] == 0:
			continue
		low = order[s:e][h_s[s:e] == h_s[s]]                      # the lowest pixels of this atom
		y, x = np.divmod(low, W)
		k = int(np.argmin((x - x.mean()) ** 2 + (y - y.mean()) ** 2))
		seeds.append([int(x[k]), int(y[k]), int(h_s[s])])
	json.dump(seeds, open(os.path.join(d, "seeds.json"), "w"), separators=(",", ":"))
	return len(seeds)


if __name__ == "__main__":
	for d in sys.argv[1:]:
		print(d, write_seeds(d), "seeds")
