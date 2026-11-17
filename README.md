# EmbroiderAnything project page

Static page: `index.html`, `assets/` (styles, scripts, videos, images, data). No build step.

View locally:

```
python -m http.server 8000
# open http://localhost:8000
```

## Contents

| section | assets | made by |
|---|---|---|
| sewing videos | `assets/video/*.mp4` | `scripts/render_states.py`, `scripts/sewing_video.py` |
| method figures | `assets/data/<example>/` | `scripts/component_data.py` |
| fabrication | `assets/img/fab/` | renders from `scripts/render_states.py`, registered stitch-out photos |
| gallery | `assets/gallery/` | `scripts/gallery_runs.py` |

`scripts/assemble.py` copies the generated data into `assets/`. The scripts use the
EmbroiderAnything package and paths of the build machine.

The sewing videos are composites of three path-traced renders of each design (fabric only,
carpet only, all threads): a pixel switches to the next render when the first stitch covering
it is sewn, in the machine's sewing order.
