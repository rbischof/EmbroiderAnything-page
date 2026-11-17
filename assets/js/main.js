// EmbroiderAnything project page: the interactive method figures, the fabrication comparisons, and the gallery.
// Each method step has its own example image (data-examples on the step, the first one shown by default).
const DATA = "assets/data";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const metaCache = {};
const meta = async (ex) => (metaCache[ex] ??= await (await fetch(`${DATA}/${ex}/meta.json`)).json());
const file = (ex, f) => `${DATA}/${ex}/${f}`;
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")} min` : `${Math.round(min)} min`);

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
}
function pixels(img) {
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height);
}

// ---- theme
$("#theme").addEventListener("click", () => {
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const cur = document.documentElement.dataset.theme || (dark ? "dark" : "light");
  document.documentElement.dataset.theme = cur === "dark" ? "light" : "dark";
});

// ---- videos: play only while visible; no autoplay for reduced motion
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
for (const v of $$("#hero video, #sizes video")) {
  if (reduceMotion) { v.autoplay = false; v.pause(); v.controls = true; continue; }
  new IntersectionObserver(([e]) => (e.isIntersecting ? v.play().catch(() => {}) : v.pause())).observe(v);
}
fetch("assets/video/videos.json").then((r) => r.json()).then((v) => {
  for (const cap of $$("[data-cap]")) {
    const d = v[cap.dataset.cap];
    if (d) cap.textContent = `${d.title} · ${hm(d.minutes)} of machine time · ${d.threads} thread loads`;
  }
});

// ---- segmented buttons
function segButtons(group, onPick) {
  for (const b of $$("button", group)) {
    b.addEventListener("click", () => {
      for (const o of $$("button", group)) o.setAttribute("aria-pressed", String(o === b));
      onPick(b);
    });
  }
  return () => $$("button", group).find((b) => b.getAttribute("aria-pressed") === "true");
}

// ---- comparison sliders (click to zoom where data-zoom is set)
function compare(el) {
  el.innerHTML = `<img class="left" alt=""><img class="right" alt=""><div class="handle"></div>
    <span class="tag l">${el.dataset.ltag}</span><span class="tag r">${el.dataset.rtag}</span>`;
  el.tabIndex = 0;
  const right = $(".right", el), handle = $(".handle", el);
  let x = 50, down = null;
  const set = (v) => { x = Math.min(100, Math.max(0, v)); right.style.clipPath = `inset(0 0 0 ${x}%)`; handle.style.left = `${x}%`; };
  const pos = (e) => { const r = el.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * 100; };
  el.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); if (!el.classList.contains("zoomed")) set(pos(e)); });
  el.addEventListener("pointermove", (e) => { if (down && !el.classList.contains("zoomed")) set(pos(e)); });
  el.addEventListener("pointerup", (e) => {
    const still = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4;
    down = null;
    if (still && el.dataset.zoom !== undefined) {
      const r = el.getBoundingClientRect();
      const ox = ((e.clientX - r.left) / r.width) * 100, oy = ((e.clientY - r.top) / r.height) * 100;
      for (const im of $$("img", el)) im.style.transformOrigin = `${ox}% ${oy}%`;
      el.classList.toggle("zoomed");
    }
  });
  el.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") set(x - 4); if (e.key === "ArrowRight") set(x + 4); });
  set(50);
  return (left, rightSrc) => { el.classList.remove("zoomed"); $(".left", el).src = left; right.src = rightSrc; };
}

// ---- steps: each with its own examples and widgets
const steps = {};
function onStep(id, f) { (steps[id] ??= []).push(f); }
async function setStepExample(stepEl, ex) {
  await meta(ex);
  stepEl.dataset.ex = ex;
  for (const b of $$(".examples button", stepEl)) b.setAttribute("aria-pressed", String(b.dataset.ex === ex));
  for (const f of steps[stepEl.id] || []) f(ex);
}

// image-swapping buttons inside a step
for (const group of $$(".seg[data-target]")) {
  const img = document.getElementById(group.dataset.target), stepEl = group.closest(".step");
  const current = segButtons(group, (b) => (img.src = file(stepEl.dataset.ex, b.dataset.file)));
  onStep(stepEl.id, (ex) => (img.src = file(ex, current().dataset.file)));
}
// comparison sliders with fixed files
for (const el of $$(".step .compare[data-left]")) {
  const setImgs = compare(el);
  onStep(el.closest(".step").id, (ex) => setImgs(file(ex, el.dataset.left), file(ex, el.dataset.right)));
}

// step 2: watershed flooding and the 3D topography
const flood = { canvas: $("#flood"), h: null };
async function floodLoad(ex) {
  const [h, a, p] = await Promise.all([loadImage(file(ex, "height.png")), loadImage(file(ex, "atoms.png")), loadImage(file(ex, "photo.jpg"))]);
  const H = pixels(h), A = pixels(a), Pp = pixels(p);
  const n = H.width * H.height, id = new Int32Array(n);
  let maxId = 0;
  for (let i = 0; i < n; i++) { id[i] = (A.data[4 * i] << 16) | (A.data[4 * i + 1] << 8) | A.data[4 * i + 2]; if (id[i] > maxId) maxId = id[i]; }
  const sum = new Float64Array(3 * (maxId + 1)), cnt = new Float64Array(maxId + 1);
  for (let i = 0; i < n; i++) { const k = id[i]; cnt[k]++; for (let c = 0; c < 3; c++) sum[3 * k + c] += Pp.data[4 * i + c]; }
  const mean = new Uint8ClampedArray(3 * (maxId + 1));
  for (let k = 0; k <= maxId; k++) for (let c = 0; c < 3; c++) mean[3 * k + c] = cnt[k] ? sum[3 * k + c] / cnt[k] : 255;
  Object.assign(flood, { w: H.width, hgt: H.height, h: H.data, id, mean, maxId });
  flood.canvas.width = H.width; flood.canvas.height = H.height;
  floodDraw();
}
function floodDraw() {
  if (!flood.h) return;
  const level = (+$("#flood-level").value / 1000) * 255;
  const g = flood.canvas.getContext("2d"), out = g.createImageData(flood.w, flood.hgt), d = out.data;
  const seen = new Uint8Array(flood.maxId + 1);
  let basins = 0;
  for (let i = 0, n = flood.w * flood.hgt; i < n; i++) {
    const k = flood.id[i], s = flood.h[4 * i];
    if (k === 0) { d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = 255; }
    else if (s <= level) {
      d[4 * i] = 0.8 * flood.mean[3 * k] + 0.2 * 70; d[4 * i + 1] = 0.8 * flood.mean[3 * k + 1] + 0.2 * 120; d[4 * i + 2] = 0.8 * flood.mean[3 * k + 2] + 0.2 * 200;
      if (!seen[k]) { seen[k] = 1; basins++; }
    } else { const v = 245 - 0.85 * s; d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v; }
    d[4 * i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  $("#flood-readout").innerHTML = `water level <b>${(level / 255).toFixed(2)}</b> of the edge strength · <b>${basins}</b> basins flooded`;
}
$("#flood-level").addEventListener("input", floodDraw);
$("#flood-play").addEventListener("click", () => {
  const t0 = performance.now(), r = $("#flood-level");
  const tick = (t) => { const u = Math.min(1, (t - t0) / 5000); r.value = String(Math.round(1000 * u)); floodDraw(); if (u < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
onStep("s-topo", floodLoad);

let topo = null;
async function topoInit() {
  const THREE = await import("three");
  const { OrbitControls } = await import("three/addons/controls/OrbitControls.js");
  const el = $("#topo3d");
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(0, -1.15, 2.35);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-1, -1, 2); scene.add(sun);
  const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  new ResizeObserver(resize).observe(el); resize();
  topo = { THREE, scene, mesh: null, tex: "strength.jpg" };
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
  await topoBuild();
}
async function topoBuild() {
  if (!topo) return;
  const { THREE, scene } = topo, ex = $("#s-topo").dataset.ex;
  const img = await loadImage(file(ex, "height.png"));
  const aspect = img.naturalWidth / img.naturalHeight, nx = 300, ny = Math.round(300 / aspect);
  // heights at the mesh resolution: area-averaged by the canvas, then two 3x3 box blurs
  const c = document.createElement("canvas"); c.width = nx; c.height = ny;
  const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, nx, ny);
  const d = g.getImageData(0, 0, nx, ny).data;
  let z = Float32Array.from({ length: nx * ny }, (_, k) => d[4 * k] / 255);
  for (let it = 0; it < 2; it++) {
    const o = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const jj = j + dj, ii = i + di;
        if (jj >= 0 && jj < ny && ii >= 0 && ii < nx) { s += z[jj * nx + ii]; n++; }
      }
      o[j * nx + i] = s / n;
    }
    z = o;
  }
  const geo = new THREE.PlaneGeometry(2 * Math.min(aspect, 1.6), (2 * Math.min(aspect, 1.6)) / aspect, nx - 1, ny - 1);
  const pos = geo.attributes.position;
  for (let k = 0; k < nx * ny; k++) pos.setZ(k, z[k] * 0.25);
  geo.computeVertexNormals();
  const tex = await new THREE.TextureLoader().loadAsync(file(ex, topo.tex));
  tex.colorSpace = THREE.SRGBColorSpace;
  if (topo.mesh) { scene.remove(topo.mesh); topo.mesh.geometry.dispose(); topo.mesh.material.dispose(); }
  topo.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  scene.add(topo.mesh);
}
new IntersectionObserver((es, obs) => { if (es.some((e) => e.isIntersecting)) { obs.disconnect(); topoInit(); } }, { rootMargin: "200px" }).observe($("#topo3d"));
segButtons($("#topo-tex"), (b) => { if (topo) { topo.tex = b.dataset.tex; topoBuild(); } });
onStep("s-topo", () => topoBuild());

// step 3: segmentation stages
async function segShow() {
  const ex = $("#s-seg").dataset.ex, m = await meta(ex), k = +$("#seg-level").value, lv = m.levels[k];
  $("#seg-img").src = file(ex, lv.file);
  $("#seg-readout").innerHTML = `${lv.stage}: <b>${lv.segments}</b> ${k === 0 ? "atomic segments" : "segments"}`;
}
$("#seg-level").addEventListener("input", segShow);
onStep("s-seg", async (ex) => {
  const m = await meta(ex);
  $("#seg-level").max = String(m.levels.length - 1); $("#seg-level").value = "0";
  for (const lv of m.levels) loadImage(file(ex, lv.file));
  segShow();
});

// step 5: direction field with and without propagation or the luminance term
const dirField = compare($("#cmp-dir-field")), dirStitch = compare($("#cmp-dir-stitch"));
const ABL = { nopropagation: ["lic_no_propagation.jpg", "render_nopropagation.jpg", "without propagation"],
              noluminance: ["lic_no_luminance.jpg", "render_noluminance.jpg", "without the luminance term"] };
const dirAbl = segButtons($("#dir-abl"), () => dirShow());
function dirShow() {
  const ex = $("#s-dir").dataset.ex, [lic, ren, tag] = ABL[dirAbl().dataset.abl];
  for (const el of $$("#s-dir .compare .tag.l")) el.textContent = tag;
  dirField(file(ex, lic), file(ex, "lic_ours.jpg"));
  dirStitch(file(ex, ren), file(ex, "render.jpg"));
}
onStep("s-dir", (ex) => {
  const want = ex === "balloons" ? "nopropagation" : "noluminance";        // the ablation each example shows best
  for (const b of $$("#dir-abl button")) b.setAttribute("aria-pressed", String(b.dataset.abl === want));
  dirShow();
});

// step 8: chaining
const chain = { data: null, stage: "rows" };
async function chainLoad(ex) { chain.data = null; chain.data = await (await fetch(file(ex, "strokes.json"))).json(); chain.ex = ex; chainDraw(); }
async function chainDraw() {
  if (!chain.data) return;
  const m = await meta(chain.ex), c = $("#chain");
  c.width = m.width; c.height = m.height;
  const g = c.getContext("2d");
  g.fillStyle = "#faf8f5"; g.fillRect(0, 0, c.width, c.height);
  g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = Math.max(1, m.width / 900);
  const st = chain.data[chain.stage];
  for (const s of st.strokes) {
    g.strokeStyle = s.c; g.beginPath();
    for (let i = 0; i < s.p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, s.p[i], s.p[i + 1]);
    g.stroke();
  }
  $("#chain-readout").innerHTML = `<b>${st.count}</b> strokes · <b>${st.cuts}</b> thread cuts · <b>${hm(st.machine_min)}</b> of machine time`;
}
segButtons($("#chain-stage"), (b) => { chain.stage = b.dataset.stage; chainDraw(); });
onStep("s-chain", chainLoad);

// step 9: machine-time budget
onStep("s-budget", async (ex) => {
  const m = await meta(ex);
  const show = () => {
    const b = m.budget[+$("#budget").value];
    $("#budget-img").src = file(ex, b.file);
    $("#budget-readout").innerHTML = `<b>${hm(b.machine_min)}</b> of machine time · <b>${b.cuts}</b> thread cuts · <b>${b.segments}</b> segments`;
  };
  $("#budget").oninput = show;
  for (const b of m.budget) loadImage(file(ex, b.file));
  show();
});

// example pickers: one per step, shown when the step has more than one example
fetch(`${DATA}/examples.json`).then((r) => r.json()).then((list) => {
  const title = Object.fromEntries(list.map((e) => [e.name, e.title]));
  for (const stepEl of $$(".step[data-examples]")) {
    const exs = stepEl.dataset.examples.split(",").filter((e) => title[e]);
    if (exs.length > 1) {
      const box = document.createElement("div");
      box.className = "examples"; box.innerHTML = `<span class="label">Example:</span>`;
      for (const ex of exs) {
        const b = document.createElement("button");
        b.dataset.ex = ex; b.title = title[ex]; b.innerHTML = `<img src="${DATA}/${ex}/thumb.jpg" alt="${title[ex]}">`;
        b.addEventListener("click", () => setStepExample(stepEl, ex));
        box.appendChild(b);
      }
      $(".text", stepEl).appendChild(box);
    }
    if (exs.length) setStepExample(stepEl, exs[0]);
  }
});

// ---- fabrication
fetch("assets/img/fab/fab.json").then((r) => r.json()).then((items) => {
  for (const it of items) {
    const fig = document.createElement("figure");
    const time = it.minutes == null ? "" : ` · ${hm(it.minutes)}`;
    fig.innerHTML = `<div class="compare" data-ltag="rendering" data-rtag="stitch-out"></div><figcaption>${it.title}${time} · ${it.threads} thread loads</figcaption>`;
    $("#fab").appendChild(fig);
    compare($(".compare", fig))(`assets/img/fab/${it.name}_render.jpg`, `assets/img/fab/${it.name}_photo.jpg`);
  }
});

// ---- gallery
fetch("assets/gallery/gallery.json").then((r) => r.json()).then((items) => {
  const grid = $("#gallery-grid"), lb = $("#lightbox");
  const figs = items.map((it) => {
    const f = document.createElement("figure");
    f.tabIndex = 0; f.dataset.set = it.set;
    f.innerHTML = `<img loading="lazy" src="assets/gallery/${it.id}.jpg" width="${it.w}" height="${it.h}" alt="embroidery pattern of UHRSD image ${it.id}">
      <img class="in" loading="lazy" src="assets/gallery/${it.id}_in.jpg" alt="">
      <figcaption>${hm(it.machine_min)}</figcaption>`;
    const open = () => {
      $("#lb-in").src = `assets/gallery/${it.id}_in.jpg`; $("#lb-out").src = `assets/gallery/${it.id}.jpg`;
      $("#lb-text").textContent = `UHRSD ${it.id} · ${hm(it.machine_min)} of machine time · ${it.cuts} thread cuts · ${it.threads} thread colors · ${it.segments} segments`;
      lb.showModal();
    };
    f.addEventListener("click", open);
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    grid.appendChild(f);
    return f;
  });
  segButtons($("#gallery-tabs"), (b) => { for (const f of figs) f.hidden = b.dataset.set !== "all" && f.dataset.set !== b.dataset.set; });
  $("#lb-close").addEventListener("click", () => lb.close());
  lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
});
