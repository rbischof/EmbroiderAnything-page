"""Copy the generated data into the page: the method examples (assets/data) and the gallery (assets/gallery).
usage: assemble.py BUILD_DIR"""
import json
import os
import shutil
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from focus import focus
from seeds import write_seeds

B = sys.argv[1]
PAGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXAMPLES = [("rooster", "Rooster"), ("monarch", "Monarch"), ("mouse", "Mouse"), ("dog", "Dog"), ("balloons", "Balloons"),
            ("ladder", "Ladder"), ("bunny", "Bunny")]

# method examples
data = os.path.join(PAGE, "assets", "data")
listed = []
for name, title in EXAMPLES:
	src = os.path.join(B, "components", name)
	if not os.path.exists(os.path.join(src, "meta.json")):
		print("missing", name); continue
	dst = os.path.join(data, name); os.makedirs(dst, exist_ok=True)
	for f in os.listdir(src):
		if f.endswith((".jpg", ".png", ".json")):
			shutil.copyfile(os.path.join(src, f), os.path.join(dst, f))
	im = Image.open(os.path.join(src, "render.jpg")).convert("RGB")
	s = min(im.size); im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2)).resize((128, 128), Image.LANCZOS).save(os.path.join(dst, "thumb.jpg"), quality=85)
	write_seeds(dst)
	focus(dst)
	listed.append(dict(name=name, title=title))
json.dump(listed, open(os.path.join(data, "examples.json"), "w"), indent=1)

# gallery: the render at 1000 px along the longer side and the input at 600 px
ids = json.load(open(os.path.join(B, "gallery", "ids.json")))
test = set(i["src"].split(":")[1] for i in json.load(open("/space/rabischof/embroidery/lean_out/rerun/figs_B/galall/galall.json"))["items"])
gal = os.path.join(PAGE, "assets", "gallery"); os.makedirs(gal, exist_ok=True)
items = []
for i in ids:
	d = os.path.join(B, "gallery", "out", i)
	if not os.path.exists(os.path.join(d, "render.jpg")):
		continue
	m = json.load(open(os.path.join(d, "metrics.json")))
	r = Image.open(os.path.join(d, "render.jpg")).convert("RGB"); r.thumbnail((1000, 1000), Image.LANCZOS)
	r.save(os.path.join(gal, f"{i}.jpg"), quality=84)
	p = Image.open(os.path.join(d, "input.jpg")).convert("RGB"); p.thumbnail((600, 600), Image.LANCZOS)
	p.save(os.path.join(gal, f"{i}_in.jpg"), quality=82)
	items.append(dict(id=i, set="test" if i in test else "ranked", w=r.width, h=r.height, machine_min=m["machine_min"],
	                  cuts=m["cuts"], threads=m["threads"], segments=m["segments"]))
json.dump(items, open(os.path.join(gal, "gallery.json"), "w"), separators=(",", ":"))
print(len(listed), "examples,", len(items), "gallery items")
