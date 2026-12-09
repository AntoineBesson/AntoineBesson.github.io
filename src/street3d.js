/* ===================================================
   street3d — the hero label map, lifted into 3D.
   Each cell of the label map becomes a column whose height
   comes from its class. Scrolling raises the street from a
   flat top-down map to an oblique view; a glimpse (pointer,
   touch, or an idle tour of the scene) lifts what it looks at.

   Source file. The site loads the bundled build:
   npx esbuild src/street3d.js --bundle --minify --format=esm --outfile=assets/js/street3d.min.js
   =================================================== */
import {
  WebGLRenderer, Scene, PerspectiveCamera, InstancedMesh, BoxGeometry,
  ShaderMaterial, InstancedBufferAttribute, Object3D, Vector2, Vector3,
} from "three";

const HEIGHT = {
  road: 0.1, sidewalk: 0.32, fence: 1.3, pole: 7.5, sign: 4.2, vegetation: 4.2,
  building: 8, car: 1.7, truck: 3.2, bus: 4.2, motorcycle: 1.1, person: 2.4, rider: 2.2,
};

const VERT = /* glsl */ `
  attribute float aH;
  attribute float aD;
  attribute float aS;
  attribute vec3 aColor;
  uniform float uP, uT, uWave, uGA, uGR;
  uniform vec2 uG;
  varying vec3 vC;
  varying float vShade;
  varying float vDepth;
  void main() {
    vec2 ip = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
    float e = clamp(uP * 1.6 - aD * 0.6, 0.0, 1.0);
    e = 1.0 - pow(1.0 - e, 3.0);
    float g = (1.0 - smoothstep(0.0, uGR, distance(ip, uG))) * uGA;
    float w = uWave * sin(uT * 1.3 + aS * 6.2831 + ip.x * 0.13 + ip.y * 0.09) * (0.06 + 0.05 * aH) * e;
    float h = max(0.06, aH * e + w + g * (0.5 + (1.4 + aH * 0.35) * e));
    vec3 p = position;
    p.y *= h;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
    float side = 0.74 + 0.1 * normal.x + 0.12 * normal.z;
    float base = mix(0.78, 1.0, position.y);
    vShade = normal.y > 0.5 ? 1.0 : (normal.y < -0.5 ? 0.5 : side * base);
    vC = mix(aColor, vec3(1.0), g * 0.22);
  }
`;

const FRAG = /* glsl */ `
  precision mediump float;
  uniform vec3 uFog;
  uniform float uFogNear, uFogFar;
  varying vec3 vC;
  varying float vShade;
  varying float vDepth;
  void main() {
    float f = smoothstep(uFogNear, uFogFar, vDepth);
    gl_FragColor = vec4(mix(vC * vShade, uFog, f), 1.0);
  }
`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

function rasterize(LM, cols, rows) {
  const scale = 0.5;
  const cv = document.createElement("canvas");
  cv.width = LM.W * scale; cv.height = LM.H * scale;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  const names = Object.keys(LM.classes);
  // paint each class with an index colour so sampling is exact
  LM.polys.forEach(([cls, pts]) => {
    const i = names.indexOf(cls) + 1;
    ctx.fillStyle = `rgb(${i * 10},0,0)`;
    ctx.beginPath();
    for (let k = 0; k < pts.length; k += 2) ctx[k ? "lineTo" : "moveTo"](pts[k] * scale, pts[k + 1] * scale);
    ctx.closePath(); ctx.fill();
  });
  const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = Math.floor(((c + 0.5) / cols) * cv.width), y = Math.floor(((r + 0.5) / rows) * cv.height);
      const v = Math.round(data[(y * cv.width + x) * 4] / 10) - 1;
      out.push(names[v] || "sky");
    }
  }
  return out;
}

export function mount(root, LM, opts = {}) {
  const reduced = !!opts.reduced;
  const stage = root.querySelector(".depth__stage");
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;
  const COLS = small ? 84 : 128, ROWS = COLS / 2;

  const renderer = new WebGLRenderer({ antialias: (window.devicePixelRatio || 1) < 1.5, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 1.75));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  stage.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, 0.5, 600);

  // ——— build the instanced street ———
  const labels = rasterize(LM, COLS, ROWS);
  const cells = [];
  labels.forEach((cls, i) => {
    if (cls === "sky") return;
    const c = i % COLS, r = Math.floor(i / COLS);
    let h = HEIGHT[cls] ?? 1;
    if (cls === "building") h += 4.5 * hash(Math.floor(c / 3) + 0.37 * Math.floor(r / 6)) - 1;
    if (cls === "vegetation") h += 2.2 * hash(c * 0.71 + r * 1.3);
    cells.push({ cls, c, r, h: h * (COLS / 128) * 1.6 });
  });

  const n = cells.length;
  const geo = new BoxGeometry(0.9, 1, 0.9);
  geo.translate(0, 0.5, 0);
  const aH = new Float32Array(n), aD = new Float32Array(n), aS = new Float32Array(n), aColor = new Float32Array(n * 3);
  const mat = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: {
      uP: { value: reduced ? 1 : 0 }, uT: { value: 0 }, uWave: { value: reduced ? 0 : 1 },
      uG: { value: new Vector2() }, uGA: { value: 0 }, uGR: { value: COLS * 0.07 },
      uFog: { value: new Vector3(0.95, 0.96, 0.96) }, uFogNear: { value: 50 }, uFogFar: { value: 200 },
    },
  });
  const mesh = new InstancedMesh(geo, mat, n);
  const dummy = new Object3D();
  const X0 = -COLS / 2 + 0.5, Z0 = -ROWS / 2 + 0.5;
  cells.forEach((cell, i) => {
    dummy.position.set(X0 + cell.c, 0, Z0 + cell.r);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    aH[i] = cell.h;
    // the street rises from the viewer outward: near rows first
    aD[i] = 1 - cell.r / ROWS;
    aS[i] = hash(i * 0.618 + 1);
    const col = LM.classes[cell.cls];
    aColor[i * 3] = col[0] / 255; aColor[i * 3 + 1] = col[1] / 255; aColor[i * 3 + 2] = col[2] / 255;
  });
  geo.setAttribute("aH", new InstancedBufferAttribute(aH, 1));
  geo.setAttribute("aD", new InstancedBufferAttribute(aD, 1));
  geo.setAttribute("aS", new InstancedBufferAttribute(aS, 1));
  geo.setAttribute("aColor", new InstancedBufferAttribute(aColor, 3));
  mesh.frustumCulled = false;
  scene.add(mesh);

  // ——— theme ———
  function readFog() {
    const bg = getComputedStyle(root).getPropertyValue("--depth-fog").trim() || "#f4f5f6";
    const m = bg.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (m) mat.uniforms.uFog.value.set(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
  }
  readFog();
  new MutationObserver(() => { readFog(); request(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // ——— sizing ———
  let W = 1, H = 1, aspect = 1, portrait = false;
  function resize() {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    aspect = W / H; portrait = aspect < 0.9;
    renderer.setSize(W, H, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    request();
  }
  new ResizeObserver(resize).observe(stage);

  // ——— scroll progress ———
  let progress = reduced ? 1 : 0;
  function readScroll() {
    if (reduced) return;
    const r = root.getBoundingClientRect();
    const span = r.height - window.innerHeight;
    progress = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 1;
  }
  window.addEventListener("scroll", () => { readScroll(); request(); }, { passive: true });

  // ——— glimpse: pointer, or an idle tour of the scene ———
  const targets = (LM.targets || [[720, 560]]).map(([x, y]) => ({ x: (x / LM.W) * COLS - COLS / 2, y: (y / LM.H) * ROWS - ROWS / 2 }));
  const glimpse = { x: targets[0].x, y: targets[0].y, tx: targets[0].x, ty: targets[0].y, a: 0 };
  let pointerAt = 0, tourIdx = 0, tourAt = 0;
  const v = new Vector3();
  function groundPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    v.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0.5).unproject(camera);
    v.sub(camera.position).normalize();
    if (Math.abs(v.y) < 1e-4) return null;
    const t = -camera.position.y / v.y;
    if (t < 0) return null;
    return { x: camera.position.x + v.x * t, y: camera.position.z + v.z * t };
  }
  function onPoint(e) {
    const p = groundPoint(e.clientX, e.clientY);
    if (!p) return;
    glimpse.tx = Math.max(-COLS / 2, Math.min(COLS / 2, p.x));
    glimpse.ty = Math.max(-ROWS / 2, Math.min(ROWS / 2, p.y));
    pointerAt = performance.now();
    request();
  }
  stage.addEventListener("pointermove", onPoint);
  stage.addEventListener("pointerdown", onPoint);

  // ——— camera path ———
  const look = new Vector3();
  function placeCamera(p, t) {
    const e = smooth(0, 1, p);
    const fovR = (camera.fov * Math.PI) / 360;
    // start: straight down, map framed; end: low oblique view across the street
    const fitTop = (Math.max(ROWS / 2, COLS / 2 / aspect) * 1.04) / Math.tan(fovR);
    const fitEnd = (portrait ? ROWS * 1.25 : ROWS * 1.05) / Math.tan(fovR) * (portrait ? 1.1 : 0.82);
    const dist = lerp(fitTop, fitEnd, e);
    const polar = lerp(0.0001, portrait ? 1.08 : 1.0, e);
    const drift = reduced ? 0 : Math.sin(t * 0.00012) * 0.12 * e;
    const az = lerp(0, portrait ? -0.95 : -0.32, e) + drift;
    look.set(0, 0, lerp(0, -ROWS * (portrait ? 0.3 : 0.2), e));
    camera.position.set(
      look.x + dist * Math.sin(polar) * Math.sin(az),
      look.y + dist * Math.cos(polar),
      look.z + dist * Math.sin(polar) * Math.cos(az),
    );
    camera.up.set(0, e < 0.02 ? 0 : 1, e < 0.02 ? -1 : 0);
    camera.lookAt(look);
    mat.uniforms.uFogNear.value = dist * lerp(1.4, 0.75, e);
    mat.uniforms.uFogFar.value = dist * lerp(2.6, 2.1, e);
  }

  // ——— loop ———
  let raf = 0, visible = false, last = 0, clock = 0;
  const running = () => visible && !document.hidden && !reduced;
  function frame(ts) {
    raf = 0;
    const dt = last ? Math.min(ts - last, 64) : 16;
    last = ts; clock += dt;
    const now = performance.now();
    const usePointer = now - pointerAt < 2600;
    if (!usePointer && !reduced && now - tourAt > 2400) {
      tourIdx = (tourIdx + 1) % targets.length; tourAt = now;
      glimpse.tx = targets[tourIdx].x; glimpse.ty = targets[tourIdx].y;
    }
    const k = 1 - Math.exp(-dt / (usePointer ? 90 : 420));
    glimpse.x += (glimpse.tx - glimpse.x) * k;
    glimpse.y += (glimpse.ty - glimpse.y) * k;
    glimpse.a += ((reduced ? 0 : 1) - glimpse.a) * (1 - Math.exp(-dt / 500));

    placeCamera(progress, clock);
    const u = mat.uniforms;
    u.uP.value = reduced ? 1 : smooth(0.12, 0.8, progress);
    u.uT.value = clock / 1000;
    u.uG.value.x = glimpse.x; u.uG.value.y = glimpse.y;
    u.uGA.value = glimpse.a;
    renderer.render(scene, camera);
    root.style.setProperty("--depth-p", progress.toFixed(3));
    if (running()) raf = requestAnimationFrame(frame); else last = 0;
  }
  function request() { if (!raf) raf = requestAnimationFrame(frame); }

  new IntersectionObserver((es) => {
    es.forEach((e) => { visible = e.isIntersecting; if (visible) { readScroll(); request(); } });
  }).observe(stage);
  document.addEventListener("visibilitychange", request);

  resize(); readScroll(); request();
  root.classList.add("is-ready");
}
