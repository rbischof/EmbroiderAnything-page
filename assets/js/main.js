// EmbroiderAnything project page: example picker and the interactive method figures.
const DATA = "assets/data";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const state = { ex: null, meta: {} };
const listeners = [];
const onExample = (f) => listeners.push(f);
const url = (file, ex = state.ex) => `${DATA}/${ex}/${file}`;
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

// ---- hero videos: play only while visible; no autoplay for reduced motion
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
for (const v of $$("#hero video")) {
  if (reduceMotion) { v.autoplay = false; v.pause(); v.controls = true; continue; }
  new IntersectionObserver(([e]) => (e.isIntersecting ? v.play().catch(() => {}) : v.pause())).observe(v);
}

// ---- hero captions
fetch("assets/video/videos.json").then((r) => r.json()).then((v) => {
  for (const cap of $$("[data-cap]")) {
    const d = v[cap.dataset.cap];
    if (d) cap.textContent = `${d.title} · ${hm(d.minutes)} of machine time · ${d.threads} thread loads`;
  }
});

// ---- segmented buttons that swap an image
function segButtons(group, onPick) {
  for (const b of $$("button", group)) {
    b.addEventListener("click", () => {
      for (const o of $$("button", group)) o.setAttribute("aria-pressed", String(o === b));
      onPick(b);
    });
  }
  return () => $$("button", group).find((b) => b.getAttribute("aria-pressed") === "true");
}
for (const group of $$(".seg[data-target]")) {
  const img = document.getElementById(group.dataset.target);
  const current = segButtons(group, (b) => (img.src = url(b.dataset.file)));
  onExample(() => (img.src = url(current().dataset.file)));
}

// ---- comparison sliders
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
  return (left, rightSrc) => { $(".left", el).src = left; right.src = rightSrc; };
}
for (const el of $$(".compare[data-left]")) {
  const setImgs = compare(el);
  onExample(() => setImgs(url(el.dataset.left), url(el.dataset.right)));
}
$("#cmp-ridge").dataset.zoom = "";

// ---- step 2: watershed flooding and the 3D topography
const flood = { canvas: $("#flood"), h: null, atoms: null, mean: null, n: 0 };
async function floodLoad() {
  const [h, a, p] = await Promise.all([loadImage(url("height.png")), loadImage(url("atoms.png")), loadImage(url("photo.jpg"))]);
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
onExample(floodLoad);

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
  const { THREE, scene } = topo;
  const img = await loadImage(url("height.png"));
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
  const tex = await new THREE.TextureLoader().loadAsync(url(topo.tex));
  tex.colorSpace = THREE.SRGBColorSpace;
  if (topo.mesh) { scene.remove(topo.mesh); topo.mesh.geometry.dispose(); topo.mesh.material.dispose(); }
  topo.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  scene.add(topo.mesh);
}
new IntersectionObserver((es, obs) => { if (es.some((e) => e.isIntersecting)) { obs.disconnect(); topoInit(); } }, { rootMargin: "200px" }).observe($("#topo3d"));
segButtons($("#topo-tex"), (b) => { if (topo) { topo.tex = b.dataset.tex; topoBuild(); } });
onExample(() => topoBuild());

// ---- step 3: segmentation stages
function segShow() {
  const m = state.meta[state.ex], k = +$("#seg-level").value, lv = m.levels[k];
  $("#seg-img").src = url(lv.file);
  $("#seg-readout").innerHTML = `${lv.stage}: <b>${lv.segments}</b> ${k === 0 ? "atomic segments" : "segments"}`;
}
$("#seg-level").addEventListener("input", segShow);
onExample(() => {
  const m = state.meta[state.ex];
  $("#seg-level").max = String(m.levels.length - 1); $("#seg-level").value = "0";
  for (const lv of m.levels) loadImage(url(lv.file));
  segShow();
});

// ---- step 5: direction field
const dirCurrent = segButtons($("#dir-var"), (b) => ($("#dir-lic").src = url(b.dataset.file)));
$("#dir-mix").addEventListener("input", (e) => ($("#dir-lic").style.opacity = String(e.target.value / 100)));
$("#dir-lic").style.opacity = "0.9";
onExample(() => { $("#dir-base").src = url("image.jpg"); $("#dir-lic").src = url(dirCurrent().dataset.file); });

// ---- step 8: chaining
const chain = { data: null, stage: "rows" };
async function chainLoad() { chain.data = null; chain.data = await (await fetch(url("strokes.json"))).json(); chainDraw(); }
function chainDraw() {
  const m = state.meta[state.ex], c = $("#chain");
  if (!chain.data) return;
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
onExample(chainLoad);

// ---- step 9: budget (the running example)
async function budget() {
  const m = await (await fetch(`${DATA}/rooster/meta.json`)).json();
  const show = () => {
    const b = m.budget[+$("#budget").value];
    $("#budget-img").src = `${DATA}/rooster/${b.file}`;
    $("#budget-readout").innerHTML = `<b>${hm(b.machine_min)}</b> of machine time · <b>${b.cuts}</b> thread cuts · <b>${b.segments}</b> segments`;
  };
  $("#budget").addEventListener("input", show);
  for (const b of m.budget) loadImage(`${DATA}/rooster/${b.file}`);
  show();
}
budget();

// ---- fabrication
fetch("assets/img/fab/fab.json").then((r) => r.json()).then((items) => {
  for (const it of items) {
    const fig = document.createElement("figure");
    fig.innerHTML = `<div class="compare" data-ltag="rendering" data-rtag="stitch-out"></div><figcaption>${it.title} · ${hm(it.minutes)} · ${it.threads} thread loads</figcaption>`;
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

// ---- examples
async function setExample(ex) {
  if (!state.meta[ex]) state.meta[ex] = await (await fetch(url("meta.json", ex))).json();
  state.ex = ex;
  for (const b of $$("#examples button")) b.setAttribute("aria-pressed", String(b.dataset.ex === ex));
  for (const f of listeners) f();
}
for (const a of $$("a[data-ex]")) a.addEventListener("click", (e) => { e.preventDefault(); setExample(a.dataset.ex); });
fetch(`${DATA}/examples.json`).then((r) => r.json()).then((list) => {
  for (const e of list) {
    const b = document.createElement("button");
    b.dataset.ex = e.name; b.title = e.title; b.innerHTML = `<img src="${DATA}/${e.name}/thumb.jpg" alt="${e.title}">`;
    b.addEventListener("click", () => setExample(e.name));
    $("#examples").appendChild(b);
  }
  setExample(list[0].name);
});
