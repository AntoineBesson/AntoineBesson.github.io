/* ===================================================
   pkspace — Plato's Key, the finding in 3D.
   Synthetic states of a few trajectories, drawn in the world
   model's feature space. A greedy planner walks toward the goal
   by picking, among nearby states, the one closest to it.
   - native: the world model's own encoder, the planner reaches the goal
   - rotation + scale: the coarse shape survives, but the order of
     nearby states is scrambled, so the planner loops and stalls
   - small MLP: the order comes back, the planner reaches the goal
   An illustration, not data.

   Source file. The site loads the bundled build:
   npx esbuild src/pkspace.js --bundle --minify --format=esm --outfile=assets/js/pkspace.min.js
   =================================================== */
import {
  WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute,
  Points, LineSegments, Line, ShaderMaterial, LineBasicMaterial, Vector3,
} from "three";

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const T = 5, N = 56, REACH = 5;
const GOAL = [0, -0.15, 0];
// noise amplitudes and seeds chosen so the greedy planner fails on every
// trajectory after the rotation and succeeds on every one after the MLP
const MODES = { native: 0, rotation: 0.12, mlp: 0.02 };
const PAL = ["#804080", "#00008e", "#6b8e23", "#dc143c", "#4682b4"];
const PAL_DARK = ["#b06ab0", "#5a5aff", "#8fb83a", "#ff4d6d", "#6fa8dc"];

function buildSpace() {
  const r = rng(7);
  const native = [];
  for (let k = 0; k < T; k++) {
    const th0 = (k / T) * Math.PI * 2 + 0.3 * r(), ph0 = 0.5 + 0.9 * r();
    const pts = [];
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), R = 1.75 * Math.pow(1 - s, 0.85);
      const th = th0 + 2.4 * s, ph = ph0 + 0.8 * s * (k % 2 ? 1 : -1);
      pts.push([GOAL[0] + R * Math.sin(ph) * Math.cos(th), GOAL[1] + R * Math.cos(ph) * 0.75, GOAL[2] + R * Math.sin(ph) * Math.sin(th)]);
    }
    native.push(pts);
  }
  const mapped = (amp, seed) => {
    const q = rng(seed);
    const g = () => ((q() + q() + q() - 1.5) / 0.5) * amp;
    return native.map((t) => t.map((p) => (amp ? [p[0] * 0.97 + g(), p[1] * 0.97 + g(), p[2] * 0.97 + g()] : p.slice())));
  };
  return { native, rotation: mapped(MODES.rotation, 16), mlp: mapped(MODES.mlp, 3) };
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// greedy planner: among states within REACH steps, go to the one the space says is closest to the goal
function plan(P, k) {
  let i = 0;
  const path = [0], seen = new Set([0]);
  for (let s = 0; s < 120; s++) {
    let best = i, bd = Infinity;
    for (let j = Math.max(0, i - REACH); j <= Math.min(N - 1, i + REACH); j++) {
      if (j === i) continue;
      const d = dist(P[k][j], GOAL);
      if (d < bd) { bd = d; best = j; }
    }
    if (seen.has(best)) return { path, ok: false };
    seen.add(best); path.push(best); i = best;
    if (i >= N - 2) return { path, ok: true };
  }
  return { path, ok: false };
}

const VERT_PTS = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  uniform float uScale;
  varying vec3 vColor;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG_PTS = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float a = 1.0 - smoothstep(0.42, 0.5, d);
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export function mount(root, opts = {}) {
  const reduced = !!opts.reduced;
  const stage = root.querySelector(".pkx__stage");
  const statusEl = root.querySelector("[data-pkx-status]");
  const buttons = [...root.querySelectorAll("[data-pkx-mode]")];
  const space = buildSpace();
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;

  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 2 : 1.75));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  stage.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(36, 1, 0.1, 50);

  // ——— states as points, consecutive states joined ———
  const M = T * N;
  const pos = new Float32Array(M * 3), col = new Float32Array(M * 3), size = new Float32Array(M);
  const ptsGeo = new BufferGeometry();
  ptsGeo.setAttribute("position", new BufferAttribute(pos, 3));
  ptsGeo.setAttribute("color", new BufferAttribute(col, 3));
  ptsGeo.setAttribute("size", new BufferAttribute(size, 1));
  const ptsMat = new ShaderMaterial({ vertexShader: VERT_PTS, fragmentShader: FRAG_PTS, transparent: true, uniforms: { uScale: { value: 1 } } });
  scene.add(new Points(ptsGeo, ptsMat));
  const topMat = new ShaderMaterial({ vertexShader: VERT_PTS, fragmentShader: FRAG_PTS, transparent: true, depthTest: false, uniforms: ptsMat.uniforms });

  const segPos = new Float32Array(T * (N - 1) * 6), segCol = new Float32Array(T * (N - 1) * 6);
  const segGeo = new BufferGeometry();
  segGeo.setAttribute("position", new BufferAttribute(segPos, 3));
  segGeo.setAttribute("color", new BufferAttribute(segCol, 3));
  const segMat = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45 });
  scene.add(new LineSegments(segGeo, segMat));

  // ——— the planner's walk ———
  const trailPos = new Float32Array(130 * 3);
  const trailGeo = new BufferGeometry();
  trailGeo.setAttribute("position", new BufferAttribute(trailPos, 3));
  trailGeo.setDrawRange(0, 0);
  const trailMat = new LineBasicMaterial({ color: 0x111317, depthTest: false });
  const trailLine = new Line(trailGeo, trailMat);
  trailLine.renderOrder = 1;
  scene.add(trailLine);
  // the states the planner has visited, as ink dots on top
  const visCol = new Float32Array(130 * 3), visSize = new Float32Array(130).fill(small ? 34 : 38);
  const visGeo = new BufferGeometry();
  visGeo.setAttribute("position", trailGeo.attributes.position);
  visGeo.setAttribute("color", new BufferAttribute(visCol, 3));
  visGeo.setAttribute("size", new BufferAttribute(visSize, 1));
  const visPts = new Points(visGeo, topMat);
  visPts.renderOrder = 1;
  scene.add(visPts);

  const markPos = new Float32Array(6), markCol = new Float32Array(6), markSize = new Float32Array([small ? 230 : 260, small ? 110 : 120]);
  const markGeo = new BufferGeometry();
  markGeo.setAttribute("position", new BufferAttribute(markPos, 3));
  markGeo.setAttribute("color", new BufferAttribute(markCol, 3));
  markGeo.setAttribute("size", new BufferAttribute(markSize, 1));
  const marks = new Points(markGeo, topMat);
  marks.renderOrder = 2;
  scene.add(marks);
  markPos.set(GOAL, 0);

  // ——— colours follow the theme ———
  // raw sRGB values: nothing converts them on the way to the screen
  const hex = (h) => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });
  let inkHex = "#111317";
  function paint() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    const pal = dark ? PAL_DARK : PAL;
    for (let k = 0; k < T; k++) {
      const c = hex(pal[k]);
      for (let i = 0; i < N; i++) {
        const m = k * N + i;
        col[m * 3] = c.r; col[m * 3 + 1] = c.g; col[m * 3 + 2] = c.b;
        size[m] = (small ? 52 : 60) * (0.55 + 0.45 * (1 - i / N));
        if (i < N - 1) {
          const s = (k * (N - 1) + i) * 6;
          segCol.set([c.r, c.g, c.b, c.r, c.g, c.b], s);
        }
      }
    }
    inkHex = dark ? "#eceef1" : "#111317";
    const ink = hex(inkHex), sign = hex("#dcdc00");
    markCol.set([sign.r, sign.g, sign.b, ink.r, ink.g, ink.b]);
    trailMat.color.setRGB(ink.r, ink.g, ink.b);
    for (let i = 0; i < 130; i++) visCol.set([ink.r, ink.g, ink.b], i * 3);
    visGeo.attributes.color.needsUpdate = true;
    ptsGeo.attributes.color.needsUpdate = true;
    ptsGeo.attributes.size.needsUpdate = true;
    segGeo.attributes.color.needsUpdate = true;
    markGeo.attributes.color.needsUpdate = true;
  }
  // colours are written raw: keep the renderer from converting them
  renderer.outputColorSpace = "srgb-linear";
  paint();
  new MutationObserver(() => { paint(); request(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ——— mode morph ———
  let from = space.native, to = space.native, morphAt = -1e9;
  const MORPH = reduced ? 1 : 750;
  let mode = "native";
  const cur = (k, i, e) => {
    const a = from[k][i], b = to[k][i];
    return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
  };

  // ——— walk state ———
  let walkK = 0, walk = plan(space.native, 0), walkStep = 0, walkAt = 0, walkDone = false;
  const STEP_MS = 150, HOLD_MS = 1600;
  function startWalk(now) {
    walk = plan(space[mode], walkK);
    walkStep = reduced ? walk.path.length - 1 : 0;
    walkAt = now; walkDone = reduced;
    if (reduced) say();
    else if (statusEl) statusEl.textContent = "Planning…";
  }
  function say() {
    if (!statusEl) return;
    statusEl.textContent = walk.ok
      ? "The plan reaches the goal."
      : "The plan loops back on a state it has visited and stalls.";
    statusEl.dataset.ok = walk.ok ? "1" : "0";
  }
  function setMode(m) {
    if (m === mode) return;
    const now = performance.now();
    const e = Math.min(1, (now - morphAt) / MORPH);
    // freeze the current blend as the new start
    from = space.native.map((t, k) => t.map((_, i) => cur(k, i, 1 - Math.pow(1 - e, 3))));
    to = space[m]; morphAt = now; mode = m;
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pkxMode === m)));
    startWalk(now + MORPH * 0.6);
    request();
  }
  buttons.forEach((b) => b.addEventListener("click", () => setMode(b.dataset.pkxMode)));

  // ——— orbit: slow drift, drag to turn ———
  let az = 0.6, el = 0.38, drag = null, lastInput = -1e9;
  stage.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, az, el }; lastInput = performance.now(); stage.setPointerCapture?.(e.pointerId); });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    az = drag.az - (e.clientX - drag.x) * 0.008;
    el = Math.max(-0.2, Math.min(1.2, drag.el + (e.clientY - drag.y) * 0.004));
    lastInput = performance.now(); request();
  });
  const endDrag = () => { drag = null; };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  // ——— sizing ———
  let W = 1, H = 1;
  function resize() {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    ptsMat.uniforms.uScale.value = (H / 520) * Math.min(window.devicePixelRatio || 1, 2);
    request();
  }
  new ResizeObserver(resize).observe(stage);

  // ——— loop ———
  let raf = 0, visible = false, last = 0;
  const target = new Vector3(0, -0.05, 0);
  function frame(ts) {
    raf = 0;
    const dt = last ? Math.min(ts - last, 64) : 16;
    last = ts;
    const now = performance.now();
    if (!reduced && !drag && now - lastInput > 2500) az += dt * 0.00012;

    const e0 = Math.min(1, (now - morphAt) / MORPH), e = 1 - Math.pow(1 - e0, 3);
    for (let k = 0; k < T; k++) {
      for (let i = 0; i < N; i++) {
        const p = cur(k, i, e);
        pos.set(p, (k * N + i) * 3);
        if (i > 0) segPos.set([pos[(k * N + i - 1) * 3], pos[(k * N + i - 1) * 3 + 1], pos[(k * N + i - 1) * 3 + 2], p[0], p[1], p[2]], (k * (N - 1) + i - 1) * 6);
      }
    }
    ptsGeo.attributes.position.needsUpdate = true;
    segGeo.attributes.position.needsUpdate = true;

    // walk
    if (!reduced && now >= walkAt) {
      const want = Math.min(walk.path.length - 1, Math.floor((now - walkAt) / STEP_MS));
      if (want !== walkStep) walkStep = want;
      if (walkStep === walk.path.length - 1 && !walkDone) { walkDone = true; say(); }
      if (walkDone && now - walkAt > walk.path.length * STEP_MS + HOLD_MS) {
        walkK = (walkK + 1) % T; startWalk(now);
      }
    }
    const n = Math.max(0, walkStep) + 1;
    for (let s = 0; s < n; s++) trailPos.set(pos.subarray((walkK * N + walk.path[s]) * 3, (walkK * N + walk.path[s]) * 3 + 3), s * 3);
    trailGeo.setDrawRange(0, n);
    visGeo.setDrawRange(0, n);
    trailGeo.attributes.position.needsUpdate = true;
    markPos.set(trailPos.subarray((n - 1) * 3, n * 3), 3);
    markGeo.attributes.position.needsUpdate = true;

    const R = W / H < 0.9 ? 5.4 : 4.5;
    camera.position.set(R * Math.cos(el) * Math.sin(az), R * Math.sin(el), R * Math.cos(el) * Math.cos(az));
    camera.lookAt(target);
    renderer.render(scene, camera);

    const busy = !reduced && visible && !document.hidden;
    if (busy || (reduced && now - morphAt < MORPH)) raf = requestAnimationFrame(frame); else last = 0;
  }
  function request() { if (!raf) raf = requestAnimationFrame(frame); }

  new IntersectionObserver((es) => { es.forEach((x) => { visible = x.isIntersecting; if (visible) request(); }); }).observe(stage);
  document.addEventListener("visibilitychange", request);

  startWalk(performance.now() + 400);
  resize(); request();
  root.classList.add("is-ready");
}
