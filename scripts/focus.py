"""Where an ablation changes the stitches most: for each pair (render.jpg against render_<variant>.jpg) the center of
the window, a ZOOM-th of the image wide, with the largest mean difference after a blur.  Writes focus.json in each
example folder: {variant: [x, y]} as fractions of the image (y down).
usage: focus.py EXAMPLE_DIR..."""
import json
import os
import sys

import cv2
import numpy as np

ZOOM = 2.6
VARIANTS = ("nopropagation", "noluminance", "noownership", "noridge")


def focus(d):
	ours = cv2.imread(os.path.join(d, "render.jpg")).astype(np.float32)
	H, W = ours.shape[:2]
	out = {}
	for v in VARIANTS:
		p = os.path.join(d, f"render_{v}.jpg")
		if not os.path.exists(p):
			continue
		diff = np.abs(cv2.imread(p).astype(np.float32) - ours).sum(2)
		diff = cv2.GaussianBlur(diff, (0, 0), W / 150)
		win = max(3, int(W / ZOOM)) | 1
		score = cv2.boxFilter(diff, -1, (win, win))
		h2 = win // 2                                             # keep the window inside the image
		inner = score[h2:H - h2, h2:W - h2] if H > win and W > win else score
		y, x = np.unravel_index(int(np.argmax(inner)), inner.shape)
		x += h2 if H > win and W > win else 0; y += h2 if H > win and W > win else 0
		out[v] = [round(x / W, 4), round(y / H, 4)]
	json.dump(out, open(os.path.join(d, "focus.json"), "w"))
	return out


if __name__ == "__main__":
	for d in sys.argv[1:]:
		print(d, focus(d))
