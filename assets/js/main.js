// EmbroiderAnything project page: the interactive method figures, the fabrication comparisons, and the gallery.
// Each method step shows one example image (data-examples, the first one by default).  Steps with the same
// data-group share their example: switching it in one switches all of them.
const DATA = "assets/data";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const metaCache = {};
const meta = async (ex) => (metaCache[ex] ??= await (await fetch(`${DATA}/${ex}/meta.json`)).json());
const file = (ex, f) => `${DATA}/${ex}/${f}`;
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")} min` : `${Math.round(min)} min`);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
}
function pixels(img) {
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height);
}

// ---- videos: play only while visible; no autoplay for reduced motion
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
const ZOOM = 2.6;                                                   // as .compare.zoomed in the CSS
function compare(el) {
  el.innerHTML = `<img class="left" alt=""><img class="right" alt=""><div class="handle"></div>
    <span class="cmp-tag l">${el.dataset.ltag}</span><span class="cmp-tag r">${el.dataset.rtag}</span>`;
  el.tabIndex = 0;
  const right = $(".right", el), handle = $(".handle", el);
  let x = 50, down = null, org = null;                              // org: the zoom's transform origin, as fractions
  const set = (v) => {
    x = Math.min(100, Math.max(0, v));
    const c = org ? org[0] + (x / 100 - org[0]) / ZOOM : x / 100;   // the clip applies before the zoom
    right.style.clipPath = `inset(0 0 0 ${100 * c}%)`; handle.style.left = `${x}%`;
  };
  const zoom = (o) => {
    org = o; el.classList.toggle("zoomed", !!o);
    if (o) for (const im of $$("img", el)) im.style.transformOrigin = `${100 * o[0]}% ${100 * o[1]}%`;
    set(x);
  };
  const pos = (e) => { const r = el.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * 100; };
  el.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); set(pos(e)); });
  el.addEventListener("pointermove", (e) => { if (down) set(pos(e)); });
  el.addEventListener("pointerup", (e) => {
    const still = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4;
    down = null;
    if (still && el.dataset.zoom !== undefined) {
      const r = el.getBoundingClientRect();
      zoom(org ? null : [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
    }
  });
  el.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") set(x - 4); if (e.key === "ArrowRight") set(x + 4); });
  set(50);
  // `at` (optional): [x, y] as fractions of the image; the view opens zoomed in and centered there
  return (left, rightSrc, at) => {
    $(".left", el).src = left; right.src = rightSrc;
    const o = (f) => Math.min(1, Math.max(0, (f - 1 / (2 * ZOOM)) / (1 - 1 / ZOOM)));   // origin that centers f
    zoom(at ? [o(at[0]), o(at[1])] : null);
  };
}
const focusCache = {};
const focusOf = async (ex) => (focusCache[ex] ??= await fetch(file(ex, "focus.json")).then((r) => (r.ok ? r.json() : {})));

// ---- steps
const steps = {};
function onStep(id, f) { (steps[id] ??= []).push(f); }
async function setStepExample(stepEl, ex) {
  await meta(ex);
  const group = stepEl.dataset.group ? $$(`.step[data-group="${stepEl.dataset.group}"]`) : [stepEl];
  for (const s of group) {
    s.dataset.ex = ex;
    for (const b of $$(".examples button", s)) b.setAttribute("aria-pressed", String(b.dataset.ex === ex));
    for (const f of steps[s.id] || []) f(ex);
  }
}
for (const group of $$(".seg[data-target]")) {                      // image-swapping buttons
  const img = document.getElementById(group.dataset.target), stepEl = group.closest(".step");
  const current = segButtons(group, (b) => (img.src = file(stepEl.dataset.ex, b.dataset.file)));
  onStep(stepEl.id, (ex) => (img.src = file(ex, current().dataset.file)));
}
for (const img of $$(".step img[data-file]")) onStep(img.closest(".step").id, (ex) => (img.src = file(ex, img.dataset.file)));
for (const el of $$(".step .compare[data-left]")) {
  const setImgs = compare(el);
  onStep(el.closest(".step").id, async (ex) =>
    setImgs(file(ex, el.dataset.left), file(ex, el.dataset.right), el.dataset.focus ? (await focusOf(ex))[el.dataset.focus] : null));
}

// ---- step 2: the watershed floods the topography from its seeds; one water level drives the 2D and the 3D view
const FLOOD_S = 14, HOLD_S = 2.5;                                   // seconds to fill, seconds to hold before restarting
const LEVEL_POW = 2;                                                // the level rises slowly at first, where most basins fill
const flood = { canvas: $("#flood"), level: 0, playing: !reduceMotion, visible: false, raf: null, last: 0, drawn: 0 };
async function floodLoad(ex) {
  const [h, a, p, seeds] = await Promise.all([loadImage(file(ex, "height.png")), loadImage(file(ex, "atoms.png")),
    loadImage(file(ex, "photo.jpg")), fetch(file(ex, "seeds.json")).then((r) => r.json())]);
  const H = pixels(h), A = pixels(a), Pp = pixels(p);
  const n = H.width * H.height, id = new Int32Array(n);
  let maxId = 0;
  for (let i = 0; i < n; i++) { id[i] = (A.data[4 * i] << 16) | (A.data[4 * i + 1] << 8) | A.data[4 * i + 2]; if (id[i] > maxId) maxId = id[i]; }
  const sum = new Float64Array(3 * (maxId + 1)), cnt = new Float64Array(maxId + 1);
  for (let i = 0; i < n; i++) { const k = id[i]; cnt[k]++; for (let c = 0; c < 3; c++) sum[3 * k + c] += Pp.data[4 * i + c]; }
  const mean = new Uint8ClampedArray(3 * (maxId + 1));
  for (let k = 0; k <= maxId; k++) for (let c = 0; c < 3; c++) mean[3 * k + c] = cnt[k] ? sum[3 * k + c] / cnt[k] : 255;
  Object.assign(flood, { w: H.width, hgt: H.height, h: H.data, id, mean, maxId, seeds, img: null });
  flood.canvas.width = H.width; flood.canvas.height = H.height;
  floodDraw();
}
function floodDraw() {
  if (!flood.h) return;
  const level = flood.level * 255;
  const g = flood.canvas.getContext("2d");
  flood.img ??= g.createImageData(flood.w, flood.hgt);
  const d = flood.img.data, seen = new Uint8Array(flood.maxId + 1);
  let basins = 0;
  for (let i = 0, n = flood.w * flood.hgt; i < n; i++) {
    const k = flood.id[i], s = flood.h[4 * i];
    if (k === 0) { d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = 255; }
    else if (s <= level) {                                           // under water: the basin's mean color, tinted blue
      d[4 * i] = 0.75 * flood.mean[3 * k] + 0.25 * 60; d[4 * i + 1] = 0.75 * flood.mean[3 * k + 1] + 0.25 * 120; d[4 * i + 2] = 0.75 * flood.mean[3 * k + 2] + 0.25 * 210;
      if (!seen[k]) { seen[k] = 1; basins++; }
    } else { const v = 245 - 0.85 * s; d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v; }   // dry land: darker is higher
    d[4 * i + 3] = 255;
  }
  g.putImageData(flood.img, 0, 0);
  const r = Math.max(1.5, flood.w / 650);                            // seeds: the lowest point of each basin
  g.fillStyle = "#c0392b";
  g.beginPath();
  for (const [x, y] of flood.seeds) { g.moveTo(x + r, y); g.arc(x, y, r, 0, 2 * Math.PI); }
  g.fill();
  $("#flood-level").value = String(Math.round(1000 * flood.level));
  $("#flood-readout").innerHTML = `<b>${flood.seeds.length}</b> seeds (red) · water level <b>${flood.level.toFixed(2)}</b> of the edge strength · <b>${basins}</b> basins flooded`;
  if (topo?.mat) topo.mat.uniforms.level.value = flood.level;
}
function floodTick(t) {
  flood.raf = null;
  if (!flood.playing || !flood.visible) return;
  const dt = flood.last ? (t - flood.last) / 1000 : 0; flood.last = t;
  flood.phase = ((flood.phase ?? 0) + dt) % (FLOOD_S + HOLD_S);
  flood.level = Math.min(1, flood.phase / FLOOD_S) ** LEVEL_POW;
  if (t - flood.drawn > 40) { flood.drawn = t; floodDraw(); }       // about 25 redraws per second
  flood.raf = requestAnimationFrame(floodTick);
}
function floodPlay(on) {
  flood.playing = on; $("#flood-play").textContent = on ? "❚❚ pause" : "▶ play";
  if (on && !flood.raf && flood.visible) { flood.last = 0; flood.phase = flood.level ** (1 / LEVEL_POW) * FLOOD_S; flood.raf = requestAnimationFrame(floodTick); }
}
$("#flood-level").addEventListener("input", (e) => { floodPlay(false); flood.level = +e.target.value / 1000; floodDraw(); });
$("#flood-play").addEventListener("click", () => floodPlay(!flood.playing));
new IntersectionObserver(([e]) => { flood.visible = e.isIntersecting; floodPlay(flood.playing); }).observe($("#s-topo .fig"));
onStep("s-topo", floodLoad);
floodPlay(flood.playing);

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
  const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  new ResizeObserver(resize).observe(el); resize();
  topo = { THREE, scene, camera, controls, mesh: null, points: null, mat: null, tex: "strength.jpg" };
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
  await topoBuild();
}
const TOPO_VERT = `varying vec2 vUv; varying vec3 vN;
void main() { vUv = uv; vN = normalize(normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// a cell is under water when its edge strength is at most the level; flooded cells show their basin's color
const TOPO_FRAG = `uniform sampler2D baseTex, basinTex, heightTex, atomsTex; uniform float level; varying vec2 vUv; varying vec3 vN;
void main() {
  vec3 col = texture2D(baseTex, vUv).rgb;
  bool object = dot(texture2D(atomsTex, vUv).rgb, vec3(1.0)) > 0.0;
  if (object && texture2D(heightTex, vUv).r <= level) col = mix(texture2D(basinTex, vUv).rgb, vec3(0.24, 0.47, 0.82), 0.3);
  float light = 0.6 + 0.45 * max(dot(normalize(vN), normalize(vec3(-0.45, 0.55, 1.0))), 0.0);
  gl_FragColor = vec4(col * light, 1.0);
}`;
async function topoBuild() {
  if (!topo) return;
  const { THREE, scene } = topo, ex = $("#s-topo").dataset.ex;
  const img = await loadImage(file(ex, "height.png"));
  const W = img.naturalWidth, H = img.naturalHeight;
  const aspect = W / H, nx = 300, ny = Math.round(300 / aspect);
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
  const PW = 2 * Math.min(aspect, 1.6), PH = PW / aspect, Z = 0.25;
  // the view takes the image's shape, as the flood canvas beside it; the camera backs off until the plane fits
  $("#topo3d").style.aspectRatio = `${W} / ${H}`;
  const fit = 1.1 * Math.max(PH, PW / aspect) / (2 * Math.tan((topo.camera.fov / 2) * Math.PI / 180));
  topo.camera.position.set(0, -1.15, 2.35).setLength(fit); topo.controls.target.set(0, 0, 0); topo.controls.update();
  const geo = new THREE.PlaneGeometry(PW, PH, nx - 1, ny - 1);
  const pos = geo.attributes.position;
  for (let k = 0; k < nx * ny; k++) pos.setZ(k, z[k] * Z);
  geo.computeVertexNormals();
  const loader = new THREE.TextureLoader();
  const [base, basin, height, atoms] = await Promise.all([topo.tex, "seg_00.jpg", "height.png", "atoms.png"].map((f) => loader.loadAsync(file(ex, f))));
  for (const t of [height, atoms]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  const mat = new THREE.ShaderMaterial({ vertexShader: TOPO_VERT, fragmentShader: TOPO_FRAG,
    uniforms: { baseTex: { value: base }, basinTex: { value: basin }, heightTex: { value: height }, atomsTex: { value: atoms }, level: { value: flood.level } } });
  // the seeds, lifted slightly above the surface
  const seeds = await (await fetch(file(ex, "seeds.json"))).json();
  const sp = new Float32Array(3 * seeds.length);
  seeds.forEach(([x, y], k) => {
    const i = Math.round((x / (W - 1)) * (nx - 1)), j = Math.round((y / (H - 1)) * (ny - 1));
    sp.set([(x / (W - 1) - 0.5) * PW, (0.5 - y / (H - 1)) * PH, z[j * nx + i] * Z + 0.004], 3 * k);
  });
  const pgeo = new THREE.BufferGeometry(); pgeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  const points = new THREE.Points(pgeo, new THREE.PointsMaterial({ color: 0xc0392b, size: 2.2, sizeAttenuation: false }));
  for (const o of [topo.mesh, topo.points]) if (o) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
  topo.mesh = new THREE.Mesh(geo, mat); topo.points = points; topo.mat = mat;
  scene.add(topo.mesh, points);
}
new IntersectionObserver((es, obs) => { if (es.some((e) => e.isIntersecting)) { obs.disconnect(); topoInit(); } }, { rootMargin: "200px" }).observe($("#topo3d"));
segButtons($("#topo-tex"), (b) => { if (topo) { topo.tex = b.dataset.tex; topoBuild(); } });
onStep("s-topo", () => topoBuild());

// ---- step 3: segmentation stages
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

// ---- step 8: chaining
const chain = { data: null, stage: "rows" };
async function chainLoad(ex) { chain.data = null; chain.data = await (await fetch(file(ex, "strokes.json"))).json(); chain.ex = ex; chainDraw(); }
async function chainDraw() {
  if (!chain.data) return;
  const m = await meta(chain.ex), c = $("#chain");
  c.width = m.width; c.height = m.height;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = Math.max(1, m.width / 900);
  const st = chain.data[chain.stage];
  for (const s of st.strokes) {
    g.strokeStyle = s.c; g.beginPath();
    for (let i = 0; i < s.p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, s.p[i], s.p[i + 1]);
    g.stroke();
  }
  $("#chain-readout").innerHTML = `<b>${st.count}</b> strokes · <b>${st.cuts}</b> thread cuts · <b>${hm(st.machine_min)}</b> of machine time`;
  $("#chain-note").textContent = $(`#chain-stage button[data-stage="${chain.stage}"]`).dataset.note;
}
segButtons($("#chain-stage"), (b) => { chain.stage = b.dataset.stage; chainDraw(); });
onStep("s-chain", chainLoad);

// ---- step 9: machine-time budget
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

// ---- example pickers: one per step with more than one example; steps of a group share theirs
fetch(`${DATA}/examples.json`).then((r) => r.json()).then((list) => {
  const title = Object.fromEntries(list.map((e) => [e.name, e.title]));
  const started = new Set();
  for (const stepEl of $$(".step[data-examples]")) {
    const exs = stepEl.dataset.examples.split(",").filter((e) => title[e]);
    if (exs.length > 1) {
      const box = document.createElement("div");
      box.className = "examples"; box.innerHTML = `<span class="ex-label">Example:</span>`;
      for (const ex of exs) {
        const b = document.createElement("button");
        b.dataset.ex = ex; b.title = title[ex]; b.innerHTML = `<img src="${DATA}/${ex}/thumb.jpg" alt="${title[ex]}">`;
        b.addEventListener("click", () => setStepExample(stepEl, ex));
        box.appendChild(b);
      }
      $(".text", stepEl).appendChild(box);
    }
    const key = stepEl.dataset.group || stepEl.id;
    if (exs.length && !started.has(key)) { started.add(key); setStepExample(stepEl, exs[0]); }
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
