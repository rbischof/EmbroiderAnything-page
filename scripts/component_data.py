"""Data for the interactive method figures of the project page, from the released code.

For each example image: the input, the DINOv3 features (first three principal components), the edge strength,
the atomic segments of the watershed (for the flooding view), the segmentation at several stages of the graph merge
and the blend merge, line integral convolutions of the direction field and of three ablated fields, the depth and the
owned boundaries, the ridge threads, the strokes after each stage of stitch generation, and path-traced renderings.
usage: component_data.py ID NAME OUTDIR [--budget]"""
import json
import os
import sys
import tempfile

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

sys.path.insert(0, "/space/rabischof/embroidery/release/EmbroiderAnything")
from dataclasses import replace

import mitsuba as mi
import torch
mi.set_variant("cuda_ad_rgb")
from embroidery import chaining, colors, direction, features, ridges, segmentation, tracing
from embroidery import render as RD
from embroidery.export import build_pattern
from embroidery.metrics import metrics
from embroidery.pipeline import Config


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

UHRSD = "/space/rabischof/datasets/embroidery/UHRSD/test"


def save(arr, path, q=88):
	"""Save a y-up float image in [0, 1] (or uint8) as a y-down JPEG/PNG."""
	a = np.flipud(arr)
	if a.dtype != np.uint8:
		a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
	im = Image.fromarray(a)
	im.save(path, quality=q) if path.endswith(".jpg") else im.save(path)


def seg_image(labels, img, ind):
	"""Segments in their mean color with dark boundaries (y-up)."""
	n = int(labels.max()) + 1
	cnt = np.bincount(labels.ravel(), minlength=n)[:, None]
	mean = np.stack([np.bincount(labels.ravel(), weights=img[..., c].ravel(), minlength=n) for c in range(3)], 1) / np.maximum(cnt, 1)
	out = mean[labels]
	edge = np.zeros(labels.shape, bool)
	edge[:, 1:] |= labels[:, 1:] != labels[:, :-1]; edge[1:, :] |= labels[1:, :] != labels[:-1, :]
	out[edge & ind] = 0.12
	out[~ind] = 1.0
	return out


def lic(theta, ind, length=18, seed=0):
	"""Line integral convolution of white noise along the direction field (y-up angles), y-up output."""
	H, W = theta.shape
	rng = np.random.default_rng(seed)
	noise = gaussian_filter(rng.random((H, W)).astype(np.float32), 0.6)
	yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
	acc = noise.copy(); wsum = np.ones_like(noise)
	c2, s2 = np.cos(2 * theta), np.sin(2 * theta)
	for sgn in (1.0, -1.0):
		x, y = xx.copy(), yy.copy()
		dx0, dy0 = np.cos(theta) * sgn, np.sin(theta) * sgn
		for k in range(length):
			a = map_coordinates(c2, [y, x], order=1, mode="nearest"); b = map_coordinates(s2, [y, x], order=1, mode="nearest")
			t = 0.5 * np.arctan2(b, a)
			dx, dy = np.cos(t), np.sin(t)
			flip = dx * dx0 + dy * dy0 < 0
			dx[flip] *= -1; dy[flip] *= -1
			x += dx; y += dy; dx0, dy0 = dx, dy
			w = np.exp(-(k / length) ** 2 * 2)
			acc += w * map_coordinates(noise, [y, x], order=1, mode="nearest"); wsum += w
	v = acc / wsum
	v = (v - np.percentile(v[ind], 2)) / (np.percentile(v[ind], 98) - np.percentile(v[ind], 2))
	return np.where(ind, np.clip(v, 0, 1), 1.0)


def direction_variant(J, mask, img, labels, depth, cfg, lum=True, prop=True):
	"""direction.direction with the luminance term or the propagation into plain surfaces switched off."""
	sigma, sigma_coarse = cfg.cells(cfg.sigma_dir_mm), cfg.cells(cfg.sigma_coarse_mm)
	gy, gx = np.gradient(gaussian_filter(img.mean(2).astype(np.float32), 0.3 * sigma))
	Ji = [gx * gx, gy * gy, gx * gy]
	kill, seg_depth = direction.ownership_mask(labels, depth, cfg.depth_tau)
	J = [j * ~kill for j in J]; Ji = [j * ~kill for j in Ji]
	centers = np.linspace(0.0, 1.0, 8); width = centers[1] - centers[0]
	slabs = [np.clip(1.0 - np.abs(seg_depth - c) / width, 0.0, 1.0).astype(np.float32) for c in centers]

	def smooth(x, s):
		out = np.zeros_like(x, dtype=np.float32); norm = np.zeros_like(out)
		for m in slabs:
			out += m * gaussian_filter(m * x, s) / (gaussian_filter(m, s) + 1e-9); norm += m
		return out / (norm + 1e-9)

	E = gaussian_filter(Ji[0] + Ji[1], sigma)
	pf = np.percentile(smooth(J[0] + J[1], sigma)[mask], 99); pi = np.percentile(E[mask], 99)
	fine = [smooth(jf / pf + (ji / pi if lum else 0), sigma) for jf, ji in zip(J, Ji)]
	x = np.log(E / np.percentile(E[mask], 99) + 1e-12)
	lo, hi = np.log(cfg.flat_lo), np.log(cfg.flat_hi)
	a = 1.0 / (1.0 + np.exp(-2 * np.log(9.0) / (hi - lo) * (x - 0.5 * (lo + hi)))) if prop else np.ones_like(x)
	norm = smooth(a, sigma_coarse) + 1e-12
	coarse = [smooth(a * f, sigma_coarse) / norm for f in fine]
	jxx, jyy, jxy = (a * f + (1 - a) * c for f, c in zip(fine, coarse))
	return np.mod(0.5 * np.arctan2(2 * jxy, jxx - jyy) + np.pi / 2, np.pi).astype(np.float32) * mask


def merge_levels(strength, feat, ind, img_g, cfg):
	"""Label maps along the segmentation: atoms, Felzenszwalb merges at increasing k, the K-segment result,
	and snapshots of the blend merge.  Returns [(stage, labels)], with the final labels last."""
	from skimage.morphology import local_minima
	from skimage.segmentation import watershed
	cell_mm = cfg.mm / (cfg.grid - 1)
	m, thin = segmentation._thin_islands(ind, 0.24 / cell_mm)
	topo = np.where(m, strength, strength.max() + 1.0)
	_, seeds = cv2.connectedComponents((local_minima(topo, connectivity=2) & m).astype(np.uint8), connectivity=8)
	atoms = watershed(topo, seeds, mask=m)
	stat = {}
	for a, b, sa, sb in ((atoms[:, :-1], atoms[:, 1:], strength[:, :-1], strength[:, 1:]),
	                     (atoms[:-1, :], atoms[1:, :], strength[:-1, :], strength[1:, :])):
		e = (a != b) & (a > 0) & (b > 0)
		for u, v, s in zip(a[e].tolist(), b[e].tolist(), np.maximum(sa[e], sb[e]).tolist()):
			t = stat.setdefault((min(u, v), max(u, v)), [0.0, 0]); t[0] += s; t[1] += 1
	mf = segmentation._label_means(atoms, feat)
	borders = {(u, v): (t[0] / t[1]) * max(1.0 - float(mf[u] @ mf[v]), 1e-4) for (u, v), t in stat.items()}
	counts = np.bincount(atoms.ravel()); sizes = {int(a): int(counts[a]) for a in np.unique(atoms[atoms > 0])}
	min_px = max(1, int(round(2.4 / cell_mm ** 2)))
	levels = [("watershed", atoms)]
	for k in np.geomspace(0.002, 30, 24):                 # keep levels at least 15% apart in segment count
		lab = segmentation._merge_fh(atoms, borders, sizes, float(k), min_px)
		if int(lab.max()) < 1.15 * cfg.n_regions:
			break
		if int(lab.max()) < 0.85 * int(levels[-1][1].max()):
			levels.append(("graph merge", lab))
	K = segmentation.segment(strength, feat, ind, cfg.n_regions, cell_mm)
	levels.append(("graph merge", K))
	final = segmentation.merge_by_blend(K, img_g, strength, cfg.blend_tol_de, cfg.ridge_block)
	# the merge is greedy in the residual, so a lower tolerance stops it after a prefix of the same merges
	for tol in (1.0, 2.0, 3.0):
		lb = segmentation.merge_by_blend(K, img_g, strength, tol, cfg.ridge_block)
		if int(K.max()) > int(lb.max()) > int(final.max()):
			levels.append(("blend merge", lb))
	levels.append(("blend merge", final))
	return levels


def render(strokes, cols, lays, path, width, box=None):
	S = [np.asarray(s) * 99.0 for s in strokes]
	P = np.concatenate(S); m = 0.04 * (P.max(0) - P.min(0)).max()
	design = (P[:, 0].min() - m, P[:, 1].min() - m, P[:, 0].max() + m, P[:, 1].max() + m)
	box = box or design
	w = width if box[2] - box[0] >= box[3] - box[1] else round(width * (box[2] - box[0]) / (box[3] - box[1]))
	with tempfile.TemporaryDirectory() as tmp:
		scene = mi.load_dict(RD.scene_dict(RD.write_curves(S, np.asarray(cols), np.asarray(lays), tmp), design, box, w, RD.lookup()))
		im = sum(np.array(mi.render(scene, spp=32, seed=s)) for s in range(8)) / 8
	rgb = np.clip(np.where(im <= 0.0031308, 12.92 * im, 1.055 * np.power(np.maximum(im, 0), 1 / 2.4) - 0.055), 0, 1)
	Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).save(path, quality=90)
	return design


def stitches(img_g, labels, theta, strength, ind, xaxis, yaxis, cfg, ridge=True, stages=None):
	"""The stitch generation of pipeline.run, keeping the strokes after each stage."""
	regions = colors.thread_colors(img_g, labels, None, cfg)
	density = sum(r[0] for r in regions)
	st, co, la = tracing.fill(regions, theta, xaxis, yaxis, cfg)
	if ridge:
		rs, rc = ridges.ridge_threads(strength, theta, ind, img_g, None, xaxis, yaxis, cfg)
		if rs:
			st = list(st) + rs; co = np.vstack([co, np.asarray(rc, np.float32)]); la = np.concatenate([la, np.full(len(rs), 2)])
	if stages is not None: stages["rows"] = (st, co, la)
	st, co, la = chaining.chain(st, co, la, ind, theta, xaxis, yaxis, cfg)
	if stages is not None: stages["chained"] = (st, co, la)
	st, co, la = chaining.prune(st, co, la, density, ind, xaxis, yaxis, cfg)
	if stages is not None: stages["pruned"] = (st, co, la)
	st, co, la = chaining.route_carpet(st, co, la, regions, ind, theta, xaxis, yaxis, cfg)
	st, co, la = chaining.route_top(st, co, la, ind, theta, xaxis, yaxis, cfg)
	if stages is not None: stages["routed"] = (st, co, la)
	return st, co, la


def main(i, name, out, budget):
	os.makedirs(out, exist_ok=True)
	cfg = Config()
	img_full, img_g, ind, xaxis, yaxis = features.load(f"{UHRSD}/images/{i}.jpg", f"{UHRSD}/masks/{i}.png", cfg)
	feat = features.features(img_full, ind.shape, cfg)
	J = features.structure_tensor(feat)
	s = features.edge_strength(J, ind, cfg.cells(cfg.sigma_ridge_mm))
	H, W = ind.shape
	meta = dict(id=i, name=name, width=W, height=H)
	save(np.where(ind[..., None], img_g, 1.0), f"{out}/image.jpg")
	save(img_g, f"{out}/photo.jpg")
	# features: first three principal components over the object
	F = feat.reshape(-1, feat.shape[2])
	sel = torch.as_tensor(np.flatnonzero(ind.ravel()), device=F.device)
	mu = F[sel].mean(0)
	_, _, V = torch.pca_lowrank(F[sel] - mu, q=3, center=False)
	Y = ((F - mu) @ V[:, :3]).cpu().numpy().reshape(H, W, 3)
	lo, hi = np.percentile(Y[ind], 1, axis=0), np.percentile(Y[ind], 99, axis=0)
	save(np.where(ind[..., None], np.clip((Y - lo) / (hi - lo), 0, 1), 1.0), f"{out}/features.jpg")
	save(np.where(ind, 1 - s, 1.0), f"{out}/strength.jpg")
	save((s * 255).astype(np.uint8), f"{out}/height.png")
	# segmentation stages
	levels = merge_levels(s, feat, ind, img_g, cfg)
	labels = levels[-1][1]
	atoms = levels[0][1]
	rgb = np.stack([(atoms >> 16) & 255, (atoms >> 8) & 255, atoms & 255], -1).astype(np.uint8)
	save(rgb, f"{out}/atoms.png")
	meta["levels"] = []
	for k, (stage, lab) in enumerate(levels):
		save(seg_image(lab, img_g, ind), f"{out}/seg_{k:02d}.jpg")
		meta["levels"].append(dict(stage=stage, segments=int(len(np.unique(lab[lab > 0]))), file=f"seg_{k:02d}.jpg"))
	del feat, F
	torch.cuda.empty_cache()
	# direction field and its variants
	depth = direction.normalized_depth(np.flipud(img_full), ind.shape)
	theta, conf = direction.direction(J, ind, img_g, labels, depth, cfg)
	variants = {"ours": theta,
	            "no_propagation": direction_variant(J, ind, img_g, labels, depth, cfg, prop=False),
	            "no_luminance": direction_variant(J, ind, img_g, labels, depth, cfg, lum=False),
	            "no_ownership": direction_variant(J, ind, img_g, labels, np.zeros_like(depth), cfg)}
	for k, th in variants.items():
		save(lic(th, ind), f"{out}/lic_{k}.jpg")
	save(np.where(ind, conf, 1.0), f"{out}/confidence.jpg")
	save(np.where(ind, depth, 1.0), f"{out}/depth.jpg")
	kill, _ = direction.ownership_mask(labels, depth, cfg.depth_tau)
	ov = np.where(ind[..., None], img_g * 0.55 + 0.45, 1.0)
	ov[kill] = ov[kill] * 0.25 + np.array([0.86, 0.33, 0.12]) * 0.75
	save(ov, f"{out}/ownership.jpg")
	meta["owned_band_px"] = int(kill.sum())
	# stitches, with the stages kept for the chaining view
	stages = {}
	st, co, la = stitches(img_g, labels, theta, s, ind, xaxis, yaxis, cfg, stages=stages)
	design = render(st, co, la, f"{out}/render.jpg", 1300)
	meta["design_mm"] = design
	carpet = [k for k, l in enumerate(la) if l == 0]
	render([st[k] for k in carpet], co[carpet], la[carpet], f"{out}/render_carpet.jpg", 1300, box=design)
	st_nr, co_nr, la_nr = stitches(img_g, labels, theta, s, ind, xaxis, yaxis, cfg, ridge=False)
	render(st_nr, co_nr, la_nr, f"{out}/render_noridge.jpg", 1300, box=design)
	for k in ("no_ownership", "no_luminance", "no_propagation"):            # stitches along the ablated fields
		a_, b_, c_ = stitches(img_g, labels, variants[k], s, ind, xaxis, yaxis, cfg)
		render(a_, b_, c_, f"{out}/render_{k.replace('_', '')}.jpg", 1300, box=design)
	# strokes of each stage for the chaining view: pixel coordinates of the y-down grid image, simplified
	def strokes_json(st, co, la):
		out_ = []
		for p, c, l in zip(st, co, la):
			q = tracing.rdp_simplify(np.asarray(p), 0.25 / (cfg.grid - 1))
			q = np.column_stack([q[:, 0] * (cfg.grid - 1), (H - 1) - q[:, 1] * (cfg.grid - 1)])
			out_.append(dict(c="#%02x%02x%02x" % tuple(int(255 * v) for v in np.clip(c, 0, 1)), l=int(l),
			                 p=np.round(q, 1).ravel().tolist()))
		return out_
	chain = {}
	for k, (a, b, c) in stages.items():
		pat = build_pattern(a, b, c, cfg.mm)
		m, _ = metrics(a, b, c, pat, img_g, ind, (float(xaxis[-1]), float(yaxis[-1])), cfg)
		chain[k] = dict(strokes=strokes_json(a, b, c), machine_min=m["machine_min"], cuts=m["cuts"], count=len(a))
	json.dump(chain, open(f"{out}/strokes.json", "w"), separators=(",", ":"))
	ridge_s, _ = ridges.ridge_threads(s, theta, ind, img_g, None, xaxis, yaxis, cfg)
	meta["ridge_threads"] = len(ridge_s)
	pat = build_pattern(st, co, la, cfg.mm)
	meta["metrics"] = metrics(st, co, la, pat, img_g, ind, (float(xaxis[-1]), float(yaxis[-1])), cfg)[0]
	if budget:
		meta["budget"] = []
		for k, over in enumerate(({}, dict(reach_mm=12, blend_tol_de=12, regions_per_501=12),
		                          dict(reach_mm=30, blend_tol_de=30, regions_per_501=3, min_stitch_mm=1.2))):
			c2 = replace(cfg, **over)
			if over:
				feat = features.features(img_full, ind.shape, c2)
				lab = segmentation.segment(s, feat, ind, c2.n_regions, c2.mm / (c2.grid - 1))
				lab = segmentation.merge_by_blend(lab, img_g, s, c2.blend_tol_de, c2.ridge_block)
				del feat; torch.cuda.empty_cache()
				th, _ = direction.direction(J, ind, img_g, lab, depth, c2)
				a, b, c = stitches(img_g, lab, th, s, ind, xaxis, yaxis, c2)
			else:
				a, b, c, lab = st, co, la, labels
			render(a, b, c, f"{out}/budget_{k}.jpg", 1300, box=design)
			m = metrics(a, b, c, build_pattern(a, b, c, c2.mm), img_g, ind, (float(xaxis[-1]), float(yaxis[-1])), c2)[0]
			meta["budget"].append(dict(file=f"budget_{k}.jpg", machine_min=m["machine_min"], cuts=m["cuts"],
			                           segments=int(lab.max()), lpips=m["lpips"]))
	json.dump(meta, open(f"{out}/meta.json", "w"), indent=1)
	print(name, "done", flush=True)


if __name__ == "__main__":
	main(sys.argv[1], sys.argv[2], sys.argv[3], "--budget" in sys.argv)
