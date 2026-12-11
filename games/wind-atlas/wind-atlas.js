/* Wind Atlas: a slow ASCII game of walking, charting and planting.
 *
 * Rendering: every visible cell is one glyph blitted from a lazily packed
 * atlas (glyph x colour). Grass is drawn as stroke glyphs that turn with the
 * wind, an idea taken from yusen-dev/living-ascii (MIT, (c) 2026 Yusen),
 * re-implemented here in plain 2D canvas so it runs live on a phone.
 *
 * State lives in localStorage; plants grow on the wall clock, so the world
 * keeps moving while the tab is closed.
 */
(() => {
  'use strict';

  // ---------- tiny utils ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const TAU = Math.PI * 2;

  function hash2(x, y, s = 0) {
    let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = smooth(xf), v = smooth(yf);
    const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s);
    const c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  function fbm(x, y, s, oct = 5) {
    let sum = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * vnoise(x * f, y * f, s + i * 17);
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
  }

  // ---------- world ----------
  const SEED = 7;
  const B = { DEEP: 0, SEA: 1, SAND: 2, MEADOW: 3, FOREST: 4, HILL: 5, MOUNT: 6, SNOW: 7 };
  const BIOME_NAME = ['deep water', 'shallows', 'dunes', 'meadow', 'forest', 'hills', 'mountain', 'snowfield'];
  const CH = 32;
  const chunks = new Map();

  function terrain(x, y) {
    // warp the coordinates a little so coasts curl instead of blobbing
    const wx = x + (fbm(x / 40, y / 40, SEED + 90, 3) - 0.5) * 30;
    const wy = y + (fbm(x / 40, y / 40, SEED + 91, 3) - 0.5) * 30;
    let e = fbm(wx / 90, wy / 90, SEED, 6);
    e = e + (fbm(wx / 22, wy / 22, SEED + 5, 3) - 0.5) * 0.12;
    const m = fbm(wx / 70 + 100, wy / 70, SEED + 40, 4);
    let b;
    if (e < 0.4) b = B.DEEP;
    else if (e < 0.45) b = B.SEA;
    else if (e < 0.475) b = B.SAND;
    else if (e < 0.6) b = m > 0.56 ? B.FOREST : B.MEADOW;
    else if (e < 0.66) b = m > 0.62 ? B.FOREST : B.HILL;
    else if (e < 0.71) b = B.MOUNT;
    else b = B.SNOW;
    return [b, e, m];
  }
  function genChunk(cx, cy) {
    const n = CH * CH;
    const biome = new Uint8Array(n), elev = new Float32Array(n), dens = new Float32Array(n), moist = new Float32Array(n);
    for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) {
      const x = cx * CH + i, y = cy * CH + j;
      const [b, e, m] = terrain(x, y);
      const k = j * CH + i;
      elev[k] = e; moist[k] = m; biome[k] = b;
      dens[k] = fbm(x / 6, y / 6, SEED + 60, 2);
    }
    return { biome, elev, dens, moist };
  }
  // the opening shot needs a wide meadow running down to the sea
  function findHome() {
    let best = [0, 0], bs = -1;
    for (let gy = -12; gy <= 12; gy++) for (let gx = -12; gx <= 12; gx++) {
      const cx = gx * 80, cy = gy * 80;
      if (terrain(cx, cy)[0] !== B.MEADOW) continue;
      let sc = 0;
      for (let j = -4; j <= 4; j++) for (let i = -7; i <= 7; i++) {
        const b = terrain(cx + i * 9, cy + j * 9)[0];
        sc += b === B.MEADOW ? 1 : b === B.SEA || b === B.SAND ? 0.25 : 0;
      }
      sc -= Math.hypot(gx, gy) * 0.4;
      if (sc > bs) { bs = sc; best = [cx, cy]; }
    }
    return best;
  }
  function chunkAt(cx, cy) {
    const key = cx + ',' + cy;
    let c = chunks.get(key);
    if (!c) { c = genChunk(cx, cy); chunks.set(key, c); if (chunks.size > 600) chunks.delete(chunks.keys().next().value); }
    return c;
  }
  // row-coherent access: remember the last chunk touched
  let lcx = 1e9, lcy = 1e9, lc = null;
  const C = { b: 0, e: 0, d: 0, m: 0 };
  function chunkFor(x, y) {
    const cx = Math.floor(x / CH), cy = Math.floor(y / CH);
    if (cx !== lcx || cy !== lcy) { lc = chunkAt(cx, cy); lcx = cx; lcy = cy; }
    return (y - cy * CH) * CH + (x - cx * CH);
  }
  function cell(x, y) {
    const k = chunkFor(x, y);
    C.b = lc.biome[k]; C.e = lc.elev[k]; C.d = lc.dens[k]; C.m = lc.moist[k];
    return C;
  }
  const biomeAt = (x, y) => { const k = chunkFor(x, y); return lc.biome[k]; };
  const walkable = (b) => b !== B.DEEP && b !== B.SEA;

  // ---------- species ----------
  const SPECIES = [
    { id: 0, name: 'wind barley', likes: B.MEADOW, col: 'sign' },
    { id: 1, name: 'salt thistle', likes: B.SAND, col: 'pink' },
    { id: 2, name: 'lantern moss', likes: B.FOREST, col: 'lamp' },
    { id: 3, name: 'sky poppy', likes: B.HILL, col: 'skyb' },
  ];
  const BLOOM_LIKED = 25 * 60e3;       // 25 min where it belongs
  const BLOOM_OTHER = 6 * 3600e3;      // 6 h anywhere else that will hold it
  const SEED_EVERY = 90 * 60e3;        // a bloom gives one seed per 90 min
  const canHold = (b) => b === B.SAND || b === B.MEADOW || b === B.FOREST || b === B.HILL;

  // ---------- items fixed in the world ----------
  // seeds lie in their own biome so following a species teaches you its home
  function itemAt(x, y, b) {
    if (taken.has(x + ',' + y)) return null;
    const h = hash2(x, y, 1234);
    if (b === B.MEADOW && h < 0.004) return { t: 'seed', s: 0 };
    if (b === B.SAND && h < 0.012) return { t: 'seed', s: 1 };
    if (b === B.FOREST && h < 0.004) return { t: 'seed', s: 2 };
    if (b === B.HILL && h < 0.006) return { t: 'seed', s: 3 };
    if ((b === B.HILL || b === B.MOUNT) && h > 0.985) return { t: 'stone' };
    if (b === B.SAND && h > 0.99) return { t: 'stone' };
    // one ruin per 48x48 region, if its chosen spot is dry land
    const rx = Math.floor(x / 48), ry = Math.floor(y / 48);
    const ox = Math.floor(hash2(rx, ry, 77) * 40) + 4, oy = Math.floor(hash2(rx, ry, 78) * 40) + 4;
    if (x === rx * 48 + ox && y === ry * 48 + oy && b >= B.SAND && b <= B.HILL) return { t: 'ruin', r: ((rx * 73856093) ^ (ry * 19349663)) >>> 0 };
    return null;
  }

  const FRAGMENTS = [
    'The first cartographers walked downwind. They said a map drawn against the wind forgets itself.',
    'Barley leans the way the weather will come from tomorrow, not today.',
    'A cairn is a sentence of three stones: I was here, I could see, come and look.',
    'The thistle drinks salt so that the dune can stand.',
    'Moss keeps the light of the day it was planted and gives it back at dusk.',
    'Poppies only open where they can see the sea.',
    'Nobody owns the atlas. Each page is a promise to come back.',
    'The wind does not turn. The land turns under it.',
    'Count the strokes in the grass and you will know how far the gust has travelled.',
    'Where four gardens touch, the old walkers left no road, only flowers.',
    'We named the hills after the people who climbed them last, so names drift too.',
    'A seed is a letter addressed to a season.',
    'The fog is not empty. It is the part of the world that has not been asked.',
    'Every snowfield has a single path through it, and it is never the same twice.',
    'Leave the shore before the tide reads your footprints back to you.',
    'The last page of the atlas is blank on purpose.',
  ];
  const SYL = ['ar', 'ven', 'lo', 'mira', 'sel', 'tor', 'na', 'eth', 'ka', 'rin', 'dal', 'ou', 'bry', 'sa', 'len', 'vo'];
  function placeName(r) {
    const a = SYL[r % 16], b = SYL[(r >>> 4) % 16], c = (r >>> 8) % 3 ? SYL[(r >>> 12) % 16] : '';
    const n = a + b + c;
    return n[0].toUpperCase() + n.slice(1);
  }

  // ---------- state ----------
  const KEY = 'wind-atlas/v1';
  let taken = new Set();
  const seen = new Map();  // chunk key -> Uint8Array(CH*CH/8)
  let S = null;
  let dirty = false;

  function fresh() {
    // spawn: walk outward until we stand on meadow
    const [sx, sy] = findHome();
    return {
      hx: sx, hy: sy,
      v: 1, x: sx, y: sy, born: Date.now(), last: Date.now(), steps: 0,
      seeds: [1, 0, 0, 0], sel: 0, stones: 0,
      plants: [], cairns: [], ruins: [], notes: [],
    };
  }
  const b64 = (u8) => btoa(String.fromCharCode.apply(null, u8));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return fresh();
      const d = JSON.parse(raw);
      taken = new Set(d.taken || []);
      for (const k in d.seen || {}) seen.set(k, unb64(d.seen[k]));
      return d.s;
    } catch (e) { return fresh(); }
  }
  function save() {
    S.last = Date.now();
    const sObj = {};
    seen.forEach((v, k) => { sObj[k] = b64(v); });
    try { localStorage.setItem(KEY, JSON.stringify({ s: S, taken: [...taken], seen: sObj })); } catch (e) { /* full or private mode */ }
    dirty = false;
  }

  function isSeen(x, y) {
    const cx = Math.floor(x / CH), cy = Math.floor(y / CH);
    const a = seen.get(cx + ',' + cy);
    if (!a) return false;
    const k = (y - cy * CH) * CH + (x - cx * CH);
    return (a[k >> 3] >> (k & 7)) & 1;
  }
  let newlySeen = 0;
  function markSeen(x, y) {
    const cx = Math.floor(x / CH), cy = Math.floor(y / CH);
    const key = cx + ',' + cy;
    let a = seen.get(key);
    if (!a) { a = new Uint8Array(CH * CH / 8); seen.set(key, a); }
    const k = (y - cy * CH) * CH + (x - cx * CH);
    if (!((a[k >> 3] >> (k & 7)) & 1)) { a[k >> 3] |= 1 << (k & 7); newlySeen++; dirty = true; }
  }
  function reveal(x0, y0, r) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (x * x + y * y <= r * r + r) markSeen(x0 + x, y0 + y);
    }
  }
  const VISION = 13;
  const inVision = (x, y) => {
    const dx = x - S.x, dy = y - S.y;
    if (dx * dx + dy * dy <= VISION * VISION + VISION) return true;
    for (const c of S.cairns) { const ex = x - c.x, ey = y - c.y; if (ex * ex + ey * ey <= 56) return true; }
    return false;
  };

  // ---------- wind (wall clock, so it is the same wind when you come back) ----------
  function windAt(now) {
    const h = now / 3600e3;
    const ang = (fbm(h * 0.35, 3.3, 500, 3) - 0.5) * TAU * 2.2 + 0.6;
    const str = 0.45 + 0.55 * fbm(h * 1.3, 8.1, 501, 2);
    return { ang, str };
  }
  const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  // name the direction the wind comes FROM
  const windName = (a) => COMPASS[(Math.round(((a + Math.PI) % TAU + TAU) % TAU / (TAU / 8))) % 8];

  // ---------- colour ramps (from the site's label-map palette) ----------
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const RAMPS = {
    grass: ['#141c0d', '#3d5418', '#6b8e23', '#b9d46a', '#f3f7c8'],
    sea: ['#0b121c', '#17304b', '#2f5f8d', '#4682b4', '#cfe3f2'],
    sand: ['#1f1b14', '#5b513b', '#a8987028', '#d9c995', '#fbf3d4'],
    forest: ['#0c150c', '#1c3a1c', '#2f5d2a', '#5f9a4a', '#b8dc9a'],
    rock: ['#17171a', '#3c3c42', '#6e6e75', '#a9a9ae', '#e6e6ea'],
    snow: ['#1c1f24', '#4a5058', '#9aa1aa', '#dfe4ea', '#ffffff'],
    title: ['#2a2a08', '#6b6b12', '#c8c62a', '#f2ef7c', '#fffff0'],
    road: ['#1e101e', '#4c244c', '#804080', '#b77ab7', '#f0d6f0'],
  };
  RAMPS.sand[2] = '#a89870';
  const SOLID = { sign: '#dcdc00', pink: '#f423e8', lamp: '#ffd27a', skyb: '#8fc4ff', person: '#ff3355', ink: '#e9ebee', stone: '#b4b4ba' };
  const LV = 16;
  const PAL = {};
  for (const k in RAMPS) {
    const stops = RAMPS[k].map(hex);
    PAL[k] = [];
    for (let i = 0; i < LV; i++) {
      const t = (i / (LV - 1)) * (stops.length - 1);
      const a = Math.floor(t), f = t - a, p = stops[a], q = stops[Math.min(a + 1, stops.length - 1)];
      PAL[k].push(`rgb(${Math.round(lerp(p[0], q[0], f))},${Math.round(lerp(p[1], q[1], f))},${Math.round(lerp(p[2], q[2], f))})`);
    }
  }

  // ---------- glyph atlas ----------
  const ANG = 16;   // stroke angle bins over half a turn
  const field = document.getElementById('field');
  const ctx = field.getContext('2d', { alpha: false });
  let DPR = 1, W = 0, H = 0;
  const TILE_CSS = 22;  // largest cell we draw, in css px
  let TP = 0;           // tile px in atlas
  let atlas, actx, slots, nextSlot, ACOLS;
  const FONT = '"Martian Mono", ui-monospace, Menlo, Consolas, monospace';

  function resetAtlas() {
    TP = Math.ceil(TILE_CSS * DPR);
    ACOLS = 64;
    atlas = document.createElement('canvas');
    atlas.width = ACOLS * TP; atlas.height = 64 * TP;
    actx = atlas.getContext('2d');
    slots = new Map(); nextSlot = 0;
  }
  // glyph id: 's<w><a>' stroke weight/angle, or 'c<char>'
  function slot(gid, color) {
    const key = gid + '|' + color;
    let s = slots.get(key);
    if (s !== undefined) return s;
    s = nextSlot++;
    if (s >= ACOLS * 64) { resetAtlas(); return slot(gid, color); }
    slots.set(key, s);
    const ox = (s % ACOLS) * TP, oy = Math.floor(s / ACOLS) * TP;
    actx.save();
    actx.translate(ox + TP / 2, oy + TP / 2);
    actx.fillStyle = actx.strokeStyle = color;
    if (gid[0] === 's') {
      const w = +gid[1], a = +gid.slice(2);
      const th = (a / ANG) * Math.PI;
      const len = [0.22, 0.34, 0.42][w] * TP, wid = [0.07, 0.09, 0.12][w] * TP;
      actx.lineCap = 'round'; actx.lineWidth = wid;
      actx.beginPath();
      actx.moveTo(-Math.cos(th) * len, -Math.sin(th) * len);
      actx.lineTo(Math.cos(th) * len, Math.sin(th) * len);
      actx.stroke();
    } else {
      actx.font = `${gid[1] === '@' ? 600 : 400} ${Math.round(TP * 0.68)}px ${FONT}`;
      actx.textAlign = 'center'; actx.textBaseline = 'middle';
      actx.fillText(gid.slice(1), 0, TP * 0.04);
    }
    actx.restore();
    return s;
  }
  function blit(gid, color, px, py, size) {
    const s = slot(gid, color);
    ctx.drawImage(atlas, (s % ACOLS) * TP, Math.floor(s / ACOLS) * TP, TP, TP, px, py, size, size);
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    field.width = Math.round(W * DPR); field.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = true;
    resetAtlas();
  }

  // ---------- one cell's look ----------
  // returns [gid, color] for a terrain cell at world (x,y), time t (s)
  const out = ['', ''];
  function look(x, y, t, wind, lit, flatten) {
    const c = cell(x, y);
    const g = hash2(x, y, 9);
    const biome = flatten > 0 ? B.MEADOW : c.b;
    if (!lit) {
      // remembered, not watched: still, dim, one level above the ground
      switch (biome) {
        case B.DEEP: out[0] = 'c~'; out[1] = PAL.sea[1]; break;
        case B.SEA: out[0] = 'c~'; out[1] = PAL.sea[2]; break;
        case B.SAND: out[0] = 'c.'; out[1] = PAL.sand[3]; break;
        case B.MEADOW: out[0] = 's0' + (ANG / 2 + (g < 0.5 ? 1 : -1)); out[1] = PAL.grass[4]; break;
        case B.FOREST: out[0] = g < 0.5 ? 'cY' : 'cT'; out[1] = PAL.forest[3]; break;
        case B.HILL: out[0] = g < 0.6 ? 'cn' : 'c^'; out[1] = PAL.rock[3]; break;
        case B.MOUNT: out[0] = 'c^'; out[1] = PAL.rock[4]; break;
        default: out[0] = 'c^'; out[1] = PAL.snow[4];
      }
      return out;
    }
    // gust field: travelling bands along the wind, plus slow drifting patches
    const wx = Math.cos(wind.ang), wy = Math.sin(wind.ang);
    const along = x * wx + y * wy * 1.8, across = -x * wy + y * wx * 1.8;
    const gust = Math.sin(along * 0.16 - t * 2.1 + Math.sin(across * 0.07 + t * 0.3) * 1.6) * 0.5 + 0.5;
    const patch = vnoise(x * 0.09 - t * 0.35 * wx, y * 0.09 - t * 0.35 * wy, 33);
    const push = wind.str * (0.35 + 0.65 * gust * patch);
    switch (biome) {
      case B.DEEP:
      case B.SEA: {
        const w = Math.sin(along * 0.35 + across * 0.08 - t * 1.4 + g * 2) + Math.sin(x * 0.21 - y * 0.33 + t * 0.9);
        const deep = c.b === B.DEEP;
        const lv = clamp(Math.round((deep ? 3 : 6) + w * 2 + (c.e - 0.35) * 30), 1, deep ? 8 : 11);
        out[0] = w > 1.1 ? 'c~' : w > 0.2 ? 'c-' : w > -0.7 ? (deep ? 'c.' : 'c~') : 'c ';
        out[1] = PAL.sea[lv];
        return out;
      }
      case B.SAND: {
        const rip = Math.sin(along * 0.9 - t * 0.4 + g);
        out[0] = rip > 0.5 ? 'c:' : rip > -0.4 ? 'c.' : 'c,';
        out[1] = PAL.sand[clamp(Math.round(9 + rip * 2 + g * 2), 6, 13)];
        return out;
      }
      case B.MEADOW:
      case B.HILL: {
        if (biome === B.HILL && g < 0.45) { out[0] = g < 0.15 ? 'c^' : 'cn'; out[1] = PAL.rock[clamp(Math.round(8 + (c.e - 0.6) * 60), 6, 12)]; return out; }
        // blade angle: upright (pi/2, drawn as | on screen) bent downwind by the push
        const lean = 0.06 + push * 0.55 + (g - 0.5) * 0.28 + flatten * (1.5 - push * 0.55);
        let th = -Math.PI / 2 + Math.sign(wx || 1) * lean * (0.6 + 0.4 * Math.abs(wx)) + wy * lean * 0.2;
        th = ((th % Math.PI) + Math.PI) % Math.PI;
        const a = Math.round((th / Math.PI) * ANG) % ANG;
        let w = c.d > 0.62 ? 2 : c.d > 0.42 ? 1 : 0;
        // flash where the turned blades catch the light
        const sun = Math.pow(Math.max(0, Math.cos(th - 0.35)), 6) * push;
        let lv = 7.5 + (Math.min(c.e, 0.62) - 0.5) * 24 + w * 1.3 + gust * 2 + sun * 5 + (g - 0.5) * 2;
        out[0] = flatten > 0.7 ? 's2' + (a < 2 || a > 13 ? a : 0) : 's' + w + a;
        out[1] = flatten > 0.05 ? PAL.title[clamp(Math.round(lv + flatten * 6), 4, 15)] : PAL.grass[clamp(Math.round(lv), 3, 15)];
        return out;
      }
      case B.FOREST: {
        const sway = Math.sin(t * 1.6 + along * 0.2 + g * 5) * push;
        out[0] = sway > 0.35 ? 'cY' : g < 0.5 ? 'cT' : g < 0.75 ? 'cY' : 'c%';
        out[1] = PAL.forest[clamp(Math.round(6 + c.d * 6 + sway * 3), 3, 14)];
        return out;
      }
      case B.MOUNT:
        out[0] = g < 0.5 ? 'c^' : g < 0.8 ? 'cA' : 'c/';
        out[1] = PAL.rock[clamp(Math.round(9 + (c.e - 0.66) * 80 + g * 2), 7, 15)];
        return out;
      default: {
        const drift = Math.sin(along * 0.5 - t * 3 + g * 6) * push;
        out[0] = drift > 0.4 ? 'c\'' : g < 0.5 ? 'c^' : 'c.';
        out[1] = PAL.snow[clamp(Math.round(11 + drift * 4), 9, 15)];
        return out;
      }
    }
  }

  // ---------- plants on the wall clock ----------
  function plantStage(p, now) {
    const sp = SPECIES[p.s];
    const b = biomeAt(p.x, p.y);
    const need = b === sp.likes ? BLOOM_LIKED : BLOOM_OTHER;
    const k = (now - p.t) / need;
    return k >= 1 ? 3 : k >= 0.5 ? 2 : k >= 0.15 ? 1 : 0;
  }
  const plantAt = (x, y) => S.plants.find((p) => p.x === x && p.y === y);
  const cairnAt = (x, y) => S.cairns.find((c) => c.x === x && c.y === y);

  // ---------- render ----------
  let cellSize = 18;
  let camX = 0, camY = 0;          // smoothed camera, world cells
  function draw(t, now, opts) {
    const { size, cx, cy, flattenAt, wake, game, fogK, dimOthers } = opts;
    const wind = windAt(now);
    const motesX = Math.cos(wind.ang), motesY = Math.sin(wind.ang);
    ctx.fillStyle = '#0c0e11';
    ctx.fillRect(0, 0, W, H);
    const cols = Math.ceil(W / size) + 2, rows = Math.ceil(H / size) + 2;
    const x0 = Math.floor(cx - W / size / 2) - 1, y0 = Math.floor(cy - H / size / 2) - 1;
    const offX = -((cx - W / size / 2) - Math.floor(cx - W / size / 2)) * size - size;
    const offY = -((cy - H / size / 2) - Math.floor(cy - H / size / 2)) * size - size;
    for (let j = 0; j < rows; j++) {
      const y = y0 + j, py = offY + j * size;
      for (let i = 0; i < cols; i++) {
        const x = x0 + i, px = offX + i * size;
        let lit = true, show = true;
        let edge = 1;
        if (game) {
          lit = inVision(x, y);
          show = lit || isSeen(x, y);
          if (lit) {
            const dx = x - S.x, dy = y - S.y, d = Math.sqrt(dx * dx + dy * dy);
            edge = d > VISION - 3 ? clamp((VISION + 1 - d) / 4, 0.45, 1) : 1;
          }
        }
        if (!show) {
          // the unknown is not empty: motes drift through it on the same wind
          const mx = x - Math.floor(t * 1.3 * motesX), my = y - Math.floor(t * 1.3 * motesY);
          if (hash2(mx, my, 21) < 0.022) blit('c.', PAL.rock[4], px, py, size);
          continue;
        }
        if (fogK && !(inVision(x, y) || isSeen(x, y))) {
          if (fogK > 0.98) continue;
          ctx.globalAlpha = 1 - fogK;
        }
        let flatten = 0;
        if (flattenAt) { flatten = flattenAt(x, y); if (flatten < 0.05 && dimOthers) ctx.globalAlpha = 1 - dimOthers; }
        if (wake) {
          const wk = wake(px, py);
          if (wk <= 0) { if (hash2(x, y, 3) < 0.06) blit('c.', PAL.grass[2], px, py, size); continue; }
        }
        look(x, y, t, wind, lit, flatten);
        let gid = out[0], col = out[1];
        if (game) {
          const p = plantAt(x, y);
          if (p) {
            const st = plantStage(p, now), sp = SPECIES[p.s];
            gid = ['c,', 'c;', 'cy', 'c*'][st];
            col = st === 3 ? SOLID[sp.col] : PAL.grass[10 + st * 2];
          } else if (cairnAt(x, y)) { gid = 'c#'; col = PAL.road[lit ? 13 : 10]; }
          else if (lit || isSeen(x, y)) {
            const it = itemAt(x, y, biomeAt(x, y));
            if (it) {
              if (it.t === 'seed') { gid = 'c+'; col = SOLID[SPECIES[it.s].col]; }
              else if (it.t === 'stone') { gid = 'co'; col = SOLID.stone; }
              else if (it.t === 'ruin') { gid = 'cΠ'; col = PAL.road[S.ruins.includes(it.r) ? 9 : 14]; }
            }
          }
          if (!lit && gid[0] === 'c' && gid !== 'c#' && gid !== 'cΠ') {
            // keep memory dim
          }
          if (x === S.x && y === S.y) { gid = 'c@'; col = SOLID.person; }
        }
        if (edge < 1) ctx.globalAlpha = edge;
        if (gid !== 'c ') blit(gid, col, px, py, size);
        if (fogK || edge < 1 || dimOthers) ctx.globalAlpha = 1;
      }
    }
  }

  // ---------- intro ----------
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let titleMask = null, titleCols = 0, titleRows = 0;
  function buildTitle(cols, rows) {
    const c = document.createElement('canvas');
    c.width = cols; c.height = rows;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const portrait = rows > cols * 0.9;
    const lines = portrait ? ['WIND', 'ATLAS'] : ['WIND ATLAS'];
    const font = (fs) => `900 ${fs}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    let fs = 100;
    g.font = font(fs);
    const wMax = Math.max(...lines.map((l) => g.measureText(l).width));
    fs = Math.floor(fs * Math.min((cols * 0.9) / wMax, (rows * (portrait ? 0.4 : 0.3)) / 100 / lines.length * 1.0));
    g.font = font(fs);
    lines.forEach((l, i) => g.fillText(l, cols / 2, rows * 0.47 + (i - (lines.length - 1) / 2) * fs * 1.02));
    const d = g.getImageData(0, 0, cols, rows).data;
    titleMask = new Float32Array(cols * rows);
    for (let k = 0; k < cols * rows; k++) titleMask[k] = d[k * 4 + 3] / 255;
    titleCols = cols; titleRows = rows;
  }

  // quality governor: if frames run long during the flight, draw fewer, larger glyphs
  let Q = 0, slowFrames = 0, lastT = 0;
  function govern(t) {
    const dt = t - lastT; lastT = t;
    if (dt > 0.026 && dt < 0.5) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 12 && Q < 3) { Q++; slowFrames = 0; }
  }
  const INTRO_SIZE = () => (W < 700 ? 8 : 10) + Q * 2;
  const GAME_SIZE = () => (W < 700 ? 16 : 19);
  let mode = 'intro';
  let introStart = 0, zoomStart = -1;
  const ZOOM_DUR = 2.4;
  const FLY_END = 4.2, TILT_DUR = 3.2, TITLE_AT = FLY_END + TILT_DUR - 0.6;

  // Low flight over the field: a ground plane in perspective, one glyph per
  // world cell, rows marched from the bottom of the screen to the horizon.
  // Forward is -y so that looking straight down gives the map's orientation.
  function drawFlight(t, now, phi, hgt, cx, cy, wakeR) {
    const wind = windAt(now);
    const f = Math.max(W, H) * 0.9;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const midX = W / 2, midY = H / 2;
    // sky: a thin band of light at the horizon, a few slow motes above
    const horizon = phi < 1.45 ? midY - f * Math.tan(phi) : -1e4;
    ctx.fillStyle = '#0c0e11'; ctx.fillRect(0, 0, W, H);
    if (horizon > -50) {
      // a band of haze at the horizon hides where the glyphs get too small to read
      const gr = ctx.createLinearGradient(0, horizon - H * 0.35, 0, horizon + 4);
      gr.addColorStop(0, 'rgba(12,14,17,0)');
      gr.addColorStop(1, 'rgba(70,130,180,0.2)');
      ctx.fillStyle = gr; ctx.fillRect(0, horizon - H * 0.35, W, H * 0.35);
      const g2 = ctx.createLinearGradient(0, horizon, 0, horizon + H * 0.22);
      g2.addColorStop(0, 'rgba(70,130,180,0.2)'); g2.addColorStop(1, 'rgba(12,14,17,0)');
      ctx.fillStyle = g2; ctx.fillRect(0, horizon, W, H * 0.22);
      const sz = 11;
      for (let k = 0; k < 90; k++) {
        const hx = hash2(k, 1, 50), hy = hash2(k, 2, 50);
        const px = ((hx * W * 1.4 - t * (6 + hy * 10) * Math.cos(wind.ang)) % (W * 1.4) + W * 1.4) % (W * 1.4) - W * 0.2;
        const py = horizon - 20 - hy * hy * (horizon + 40);
        if (py < -sz) continue;
        ctx.globalAlpha = 0.25 + 0.5 * hash2(k, 3, 50);
        blit(hy < 0.2 ? 'c*' : 'c.', PAL.sea[13], px, py, sz);
      }
      ctx.globalAlpha = 1;
    }
    let sy = H + 2;           // screen y of the row's bottom edge
    let lastY = Infinity;
    let guard = 0;
    while (sy > -20 && guard++ < 600) {
      const v = sy - midY;
      // ray through this screen row
      const ry = -cp + (v / f) * sp, rz = -sp - (v / f) * cp;
      if (rz >= -1e-3) break;
      const tt = hgt / -rz;
      let Y = Math.floor(cy + tt * ry);
      if (Y >= lastY) Y = lastY - 1;
      lastY = Y;
      // exact projection of this row's centre
      const py0 = Y + 0.5 - cy;
      const depth = -py0 * cp + hgt * sp;
      if (depth <= 0.5) { sy -= 4; continue; }
      const size = f / depth;
      if (size < 3.4 + Q * 1.6) break;
      const syc = midY - f * (-py0 * sp - hgt * cp) / depth;
      const left = Math.floor(cx - (midX + size) * depth / f), right = Math.ceil(cx + (midX + size) * depth / f);
      const dist = cy - Y;
      const haze = clamp((size - 3.4 - Q * 1.6) / 9, 0, 1);
      ctx.globalAlpha = 0.25 + 0.75 * haze;
      for (let X = left; X <= right; X++) {
        const px = midX + (X + 0.5 - cx) * f / depth - size / 2;
        if (wakeR !== null && dist + (hash2(X, Y, 5) - 0.5) * 6 > wakeR) {
          if (hash2(X, Y, 3) < 0.05) blit('c.', PAL.grass[3], px, syc - size / 2, size);
          continue;
        }
        look(X, Y, t, wind, true, 0);
        if (out[0] === 'c ') continue;
        blit(out[0], out[1], px, syc - size / 2, size);
      }
      sy = syc - size * (0.35 + 0.6 * sp);
    }
    ctx.globalAlpha = 1;
    // distant field dissolves into haze instead of ending at a hard edge
    if (horizon > -50 && sy > horizon) {
      const g3 = ctx.createLinearGradient(0, horizon - 2, 0, sy + 40);
      g3.addColorStop(0, 'rgba(24,37,50,1)'); g3.addColorStop(0.45, 'rgba(20,29,39,0.75)'); g3.addColorStop(1, 'rgba(12,14,17,0)');
      ctx.fillStyle = g3; ctx.fillRect(0, horizon - 2, W, sy + 42 - horizon);
    }
  }

  function introFrame(t, now) {
    const el = t - introStart;
    if (el > 0.3 && el < FLY_END) govern(t);
    const isz = INTRO_SIZE();
    const f = Math.max(W, H) * 0.9;
    // phase 1: fly low toward the horizon; phase 2: tilt down and climb
    if (zoomStart < 0 && el < FLY_END + TILT_DUR) {
      const k = ease((el - FLY_END) / TILT_DUR);
      const kk = smooth(clamp((el - FLY_END) / TILT_DUR, 0, 1));
      const phi = lerp(0.2, Math.PI / 2, kk);
      const hgt = lerp(f / 34, f / isz, Math.pow(kk, 1.6));
      // forward speed tapers as we pitch down; we arrive over home
      const travel = 34 * (1 - ease(el / (FLY_END + TILT_DUR)));
      const e0 = Math.max(0, el - 0.1), wakeR = el < 2.6 ? e0 * 18 + e0 * e0 * 36 : null;
      drawFlight(t, now, phi, hgt, S.hx + 0.5, S.hy + 0.5 + travel, wakeR);
      void k;
      return;
    }
    let size = isz, k = 0;
    if (zoomStart >= 0) {
      k = ease((t - zoomStart) / ZOOM_DUR);
      size = lerp(isz, GAME_SIZE(), k);
    }
    const tc = Math.ceil(W / isz) + 2, tr = Math.ceil(H / isz) + 2;
    if (!titleMask || titleCols !== tc || titleRows !== tr) buildTitle(tc, tr);
    const lay = clamp((el - TITLE_AT) / 1.6, 0, 1) * (1 - k);
    const ox = S.hx - Math.floor(tc / 2), oy = S.hy - Math.floor(tr / 2);
    const flattenAt = (x, y) => {
      if (lay <= 0) return 0;
      const i = x - ox, j = y - oy;
      if (i < 0 || j < 0 || i >= tc || j >= tr) return 0;
      const m = titleMask[j * tc + i];
      if (m < 0.35) return 0;
      // the gust lays the letters down from the windward side
      const fill = clamp(lay * 1.8 - (i / tc) * 0.8, 0, 1);
      return m * ease(fill);
    };
    draw(t, now, {
      size, cx: lerp(S.hx, S.x, smooth(k)) + 0.5, cy: lerp(S.hy, S.y, smooth(k)) + 0.5,
      flattenAt: lay > 0 ? flattenAt : null,
      fogK: k,
      dimOthers: lay * 0.5,
    });
    if (zoomStart >= 0 && k >= 1) startGame();
  }

  // ---------- game ----------
  const $ = (id) => document.getElementById(id);
  const hud = $('hud'), logEl = $('log'), invEl = $('inv'), windEl = $('wind');
  let logTimer = 0;
  function say(msg, hold = 6000) {
    logEl.textContent = msg; logEl.style.opacity = 1;
    clearTimeout(logTimer);
    logTimer = setTimeout(() => { logEl.style.opacity = 0; }, hold);
  }
  function note(text) {
    S.notes.unshift({ t: Date.now(), text });
    if (S.notes.length > 120) S.notes.length = 120;
    dirty = true;
  }
  function renderInv() {
    const parts = SPECIES.map((sp, i) =>
      `<span class="${S.sel === i ? 'sel' : ''}">${sp.name} <b>${S.seeds[i]}</b></span>`);
    parts.push(`<span>stones <b>${S.stones}</b></span>`);
    invEl.innerHTML = parts.join('');
  }
  function renderWind(now) {
    const w = windAt(now);
    const force = w.str > 0.8 ? 'gale' : w.str > 0.6 ? 'strong' : w.str > 0.45 ? 'steady' : 'light';
    const d = new Date(now);
    windEl.textContent = `${force} wind from the ${windName(w.ang)} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  // Bloomed plants sow themselves downwind every few hours, so a garden left
  // alone for days grows into a meadow of its own. Deterministic per plant.
  const SOW_EVERY = 4 * 3600e3;
  function sow(now) {
    let added = 0;
    for (let i = 0; i < S.plants.length && S.plants.length < 500; i++) {
      const p = S.plants[i];
      const bloomAt = p.t + (biomeAt(p.x, p.y) === SPECIES[p.s].likes ? BLOOM_LIKED : BLOOM_OTHER);
      const due = Math.min(3, Math.floor((now - bloomAt) / SOW_EVERY));
      while ((p.k || 0) < due) {
        const n = (p.k = (p.k || 0) + 1);
        const at = bloomAt + n * SOW_EVERY;
        const w = windAt(at);
        const dist = 2 + Math.floor(hash2(p.x * 7 + n, p.y, 61) * 5);
        const ang = w.ang + (hash2(p.x, p.y * 7 + n, 62) - 0.5) * 1.2;
        const x = p.x + Math.round(Math.cos(ang) * dist), y = p.y + Math.round(Math.sin(ang) * dist);
        if (!canHold(biomeAt(x, y)) || plantAt(x, y) || cairnAt(x, y)) continue;
        S.plants.push({ x, y, s: p.s, t: at, w: 1 });
        added++;
      }
    }
    if (added) dirty = true;
    return added;
  }

  function awayRecap() {
    const now = Date.now();
    const gone = now - (S.last || now);
    if (S.steps === 0) {
      say('You arrive with one barley seed. Walk, read the land, plant it where it belongs. Everything you chart is kept.', 12000);
      return;
    }
    if (gone < 5 * 60e3) return;
    let bloomed = 0;
    for (const p of S.plants) {
      if (p.t > S.last) continue;
      const was = plantStage(p, S.last), is = plantStage(p, now);
      if (was < 3 && is === 3) bloomed++;
    }
    const hrs = gone / 3600e3;
    const span = hrs >= 48 ? `${Math.round(hrs / 24)} days` : hrs >= 1.5 ? `${Math.round(hrs)} hours` : `${Math.round(gone / 60e3)} minutes`;
    const bits = [`You were away ${span}.`];
    if (bloomed) bits.push(`${bloomed} plant${bloomed > 1 ? 's' : ''} bloomed.`);
    if (sowedOnReturn) bits.push(`The wind sowed ${sowedOnReturn} new plant${sowedOnReturn > 1 ? 's' : ''} from your blooms.`);
    bits.push(`The wind now comes from the ${windName(windAt(now).ang)}.`);
    say(bits.join(' '), 10000);
  }

  let sowedOnReturn = 0;
  function startGame() {
    if (mode === 'game') return;
    mode = 'game';
    camX = S.x + 0.5; camY = S.y + 0.5;
    $('skip').hidden = true;
    hud.hidden = false;
    reveal(S.x, S.y, VISION);
    sowedOnReturn = sow(Date.now());
    renderInv(); renderWind(Date.now());
    awayRecap();
  }

  function step(dx, dy) {
    const nx = S.x + dx, ny = S.y + dy;
    const b = biomeAt(nx, ny);
    if (!walkable(b)) { say(b === B.SEA ? 'The shallows are too cold to wade.' : 'Deep water.', 2500); return false; }
    S.x = nx; S.y = ny; S.steps++;
    // snow and mountain are slow: you pay a breath for each step
    moveCooldown = b === B.MOUNT || b === B.SNOW ? 260 : b === B.FOREST ? 170 : 120;
    reveal(S.x, S.y, VISION);
    dirty = true;
    pickUp();
    return true;
  }

  function pickUp() {
    const key = S.x + ',' + S.y;
    const p = plantAt(S.x, S.y);
    const now = Date.now();
    if (p && plantStage(p, now) === 3) {
      const bloomAt = p.t + (biomeAt(p.x, p.y) === SPECIES[p.s].likes ? BLOOM_LIKED : BLOOM_OTHER);
      const from = Math.max(bloomAt, p.h || 0);
      const n = Math.min(3, Math.floor((now - from) / SEED_EVERY) + (p.h ? 0 : 1));
      if (n > 0) {
        S.seeds[p.s] += n; p.h = now;
        say(`The ${SPECIES[p.s].name} gives you ${n} seed${n > 1 ? 's' : ''}.`);
        renderInv();
      }
      return;
    }
    const it = itemAt(S.x, S.y, biomeAt(S.x, S.y));
    if (!it) return;
    if (it.t === 'seed') {
      taken.add(key); S.seeds[it.s]++; S.sel = it.s;
      say(`A ${SPECIES[it.s].name} seed, found in the ${BIOME_NAME[biomeAt(S.x, S.y)]}.`);
      renderInv();
    } else if (it.t === 'stone') {
      taken.add(key); S.stones++;
      say(S.stones === 3 && !S.cairns.length ? 'Three stones. Press B to raise a cairn: it keeps watch for you.' : 'A flat stone. Good for a cairn.');
      renderInv();
    } else if (it.t === 'ruin') {
      const first = !S.ruins.includes(it.r);
      const frag = FRAGMENTS[it.r % FRAGMENTS.length];
      const name = placeName(it.r);
      if (first) {
        S.ruins.push(it.r);
        note(`Ruin at ${name}: “${frag}”`);
      }
      say(`${name}. Carved on the lintel: “${frag}”`, 14000);
    }
    dirty = true;
  }

  function plant() {
    const s = S.sel;
    if (S.seeds[s] <= 0) { const any = S.seeds.findIndex((n) => n > 0); if (any < 0) { say('No seeds. Look for + marks; bloomed plants give seeds too.'); return; } S.sel = any; return plant(); }
    const b = biomeAt(S.x, S.y);
    if (!canHold(b)) { say(`Nothing roots in the ${BIOME_NAME[b]}.`); return; }
    if (plantAt(S.x, S.y) || cairnAt(S.x, S.y) || itemAt(S.x, S.y, b)) { say('Something is already here.'); return; }
    S.seeds[s]--;
    S.plants.push({ x: S.x, y: S.y, s, t: Date.now() });
    note(`Planted ${SPECIES[s].name} in the ${BIOME_NAME[b]}.`);
    say(`You plant ${SPECIES[s].name} in the ${BIOME_NAME[b]}. Come back later to see how it took.`);
    renderInv(); dirty = true;
  }
  function cycle() {
    for (let k = 1; k <= 4; k++) { const i = (S.sel + k) % 4; if (S.seeds[i] > 0) { S.sel = i; break; } }
    renderInv(); dirty = true;
  }
  function cairn() {
    const b = biomeAt(S.x, S.y);
    if (S.stones < 3) { say(`A cairn needs three stones. You have ${S.stones}. Hills and dunes hold them (o).`); return; }
    if (cairnAt(S.x, S.y) || plantAt(S.x, S.y)) { say('Something is already here.'); return; }
    S.stones -= 3;
    const name = placeName((Math.abs(S.x) * 2654435761 ^ Math.abs(S.y) * 40503) >>> 0);
    S.cairns.push({ x: S.x, y: S.y, name });
    reveal(S.x, S.y, 7);
    note(`Raised a cairn and named the place ${name}.`);
    say(`You raise a cairn at ${name}, in the ${BIOME_NAME[b]}. It keeps this place in sight, and you can return to it from the atlas.`, 9000);
    renderInv(); dirty = true;
  }

  // what you learned about each species: derived from the plants themselves
  function lessons(now) {
    return SPECIES.map((sp) => {
      const mine = S.plants.filter((p) => p.s === sp.id);
      const byBiome = {};
      for (const p of mine) {
        const b = biomeAt(p.x, p.y);
        const age = now - p.t;
        const r = byBiome[b] || (byBiome[b] = { n: 0, bloomed: 0, fastest: Infinity });
        r.n++;
        if (plantStage(p, now) === 3) { r.bloomed++; }
        const need = b === sp.likes ? BLOOM_LIKED : BLOOM_OTHER;
        if (age >= need) r.fastest = Math.min(r.fastest, need);
      }
      return { sp, byBiome, count: mine.length };
    });
  }
  const fmtDur = (ms) => (ms >= 3600e3 ? `${Math.round(ms / 3600e3)} h` : `${Math.round(ms / 60e3)} min`);

  function openJournal() {
    const now = Date.now();
    const charted = [...seen.values()].reduce((a, u) => a + u.reduce((s, v) => { let c = 0; while (v) { c += v & 1; v >>= 1; } return s + c; }, 0), 0);
    let h = `<h3>Charted</h3><p>${charted.toLocaleString()} cells · ${S.steps.toLocaleString()} steps · ${S.cairns.length} cairn${S.cairns.length === 1 ? '' : 's'} · ${S.ruins.length} ruin${S.ruins.length === 1 ? '' : 's'} read</p>`;
    h += '<h3>Field notes</h3><ul>';
    for (const L of lessons(now)) {
      const rows = Object.entries(L.byBiome).map(([b, r]) => {
        const growing = r.n - r.bloomed;
        let s = `${BIOME_NAME[b]}: ${r.n} planted, ${r.bloomed} in bloom`;
        if (r.bloomed) s += ` (about ${fmtDur(r.fastest === Infinity ? (+b === L.sp.likes ? BLOOM_LIKED : BLOOM_OTHER) : r.fastest)})`;
        else if (growing) s += ', still growing';
        return s;
      });
      h += `<li><b>${L.sp.name}</b><br>${rows.length ? rows.join('<br>') : '<span class="dim">not planted yet</span>'}</li>`;
    }
    h += '</ul><h3>Log</h3><ul>';
    if (!S.notes.length) h += '<li class="dim">Nothing yet.</li>';
    for (const n of S.notes.slice(0, 40)) {
      const d = new Date(n.t);
      h += `<li><span class="dim">${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span> ${n.text}</li>`;
    }
    h += '</ul><h3>Start over</h3><p class="dim">Your atlas lives in this browser only.</p><p><button id="wipe">Forget this world</button></p>';
    $('journalBody').innerHTML = h;
    $('wipe').onclick = () => {
      if ($('wipe').dataset.armed) { localStorage.removeItem(KEY); location.reload(); return; }
      $('wipe').dataset.armed = '1'; $('wipe').textContent = 'Press again to forget everything';
    };
    $('journal').hidden = false;
  }

  // ---------- atlas sheet ----------
  const ac = $('atlasCanvas');
  let atlasView = null;
  function openAtlas() {
    $('atlas').hidden = false;
    drawAtlas();
  }
  function drawAtlas() {
    const r = ac.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ac.width = Math.round(r.width * dpr); ac.height = Math.round(r.height * dpr);
    const g = ac.getContext('2d');
    g.fillStyle = '#0c0e11'; g.fillRect(0, 0, ac.width, ac.height);
    // bounds of everything seen
    let minX = S.x, maxX = S.x, minY = S.y, maxY = S.y;
    seen.forEach((_, k) => {
      const [cx, cy] = k.split(',').map(Number);
      minX = Math.min(minX, cx * CH); minY = Math.min(minY, cy * CH);
      maxX = Math.max(maxX, cx * CH + CH); maxY = Math.max(maxY, cy * CH + CH);
    });
    const pad = 8;
    const sc = Math.max(1, Math.min(ac.width / (maxX - minX + pad * 2), ac.height / ((maxY - minY + pad * 2) * 1.0)));
    const ox = (ac.width - (maxX - minX) * sc) / 2 - minX * sc, oy = (ac.height - (maxY - minY) * sc) / 2 - minY * sc;
    const solid = ['#17304b', '#2f5f8d', '#a89870', '#6b8e23', '#2f5d2a', '#6e6e75', '#a9a9ae', '#dfe4ea'];
    seen.forEach((a, k) => {
      const [cx, cy] = k.split(',').map(Number);
      for (let q = 0; q < CH * CH; q++) {
        if (!((a[q >> 3] >> (q & 7)) & 1)) continue;
        const x = cx * CH + (q % CH), y = cy * CH + Math.floor(q / CH);
        g.fillStyle = solid[biomeAt(x, y)];
        g.fillRect(ox + x * sc, oy + y * sc, Math.ceil(sc), Math.ceil(sc));
      }
    });
    g.font = `${Math.round(11 * dpr)}px ${FONT}`;
    g.textBaseline = 'middle';
    for (const p of S.plants) {
      if (plantStage(p, Date.now()) === 3) { g.fillStyle = SOLID[SPECIES[p.s].col]; g.fillRect(ox + p.x * sc - dpr, oy + p.y * sc - dpr, 2 * dpr + sc, 2 * dpr + sc); }
    }
    for (const c of S.cairns) {
      const px = ox + c.x * sc, py = oy + c.y * sc;
      g.fillStyle = '#d08ad0';
      g.fillRect(px - 3 * dpr, py - 3 * dpr, 6 * dpr + sc, 6 * dpr + sc);
      g.fillStyle = '#e9ebee';
      g.fillText(c.name, px + 8 * dpr, py);
    }
    g.fillStyle = '#ff3355';
    g.beginPath(); g.arc(ox + (S.x + 0.5) * sc, oy + (S.y + 0.5) * sc, 4 * dpr, 0, TAU); g.fill();
    atlasView = { ox, oy, sc, dpr };
    const charted = [...seen.values()].reduce((a, u) => a + u.reduce((s, v) => { let c = 0; while (v) { c += v & 1; v >>= 1; } return s + c; }, 0), 0);
    $('atlasStats').textContent = `${charted.toLocaleString()} cells charted`;
  }
  ac.addEventListener('click', (e) => {
    if (!atlasView) return;
    const r = ac.getBoundingClientRect();
    const mx = (e.clientX - r.left) * atlasView.dpr, my = (e.clientY - r.top) * atlasView.dpr;
    let best = null, bd = 24 * atlasView.dpr;
    for (const c of S.cairns) {
      const d = Math.hypot(atlasView.ox + c.x * atlasView.sc - mx, atlasView.oy + c.y * atlasView.sc - my);
      if (d < bd) { bd = d; best = c; }
    }
    if (best) {
      S.x = best.x; S.y = best.y; camX = S.x + 0.5; camY = S.y + 0.5;
      reveal(S.x, S.y, VISION); dirty = true;
      $('atlas').hidden = true;
      say(`The wind carries you to ${best.name}.`);
    }
  });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { b.closest('.sheet').hidden = true; }));

  // ---------- input ----------
  const held = new Set();
  let moveCooldown = 0, lastMove = 0;
  let walkTarget = null;
  const DIRS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], k: [0, -1], j2: [0, 1], h: [-1, 0], l: [1, 0] };
  function sheetOpen() { return !$('atlas').hidden || !$('journal').hidden; }
  function act(a) {
    if (a === 'plant') plant();
    else if (a === 'cycle') cycle();
    else if (a === 'cairn') cairn();
    else if (a === 'atlas') openAtlas();
    else if (a === 'journal') openJournal();
  }
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (mode === 'intro') { skipIntro(); return; }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'Escape') { $('atlas').hidden = true; $('journal').hidden = true; return; }
    if (k === 'm') { $('atlas').hidden ? openAtlas() : ($('atlas').hidden = true); return; }
    if (k === 'j' && !e.shiftKey) { $('journal').hidden ? openJournal() : ($('journal').hidden = true); return; }
    if (sheetOpen()) return;
    if (DIRS[k]) {
      e.preventDefault(); walkTarget = null;
      if (!e.repeat && !held.has(k)) {
        held.add(k);
        const [dx, dy] = DIRS[k];
        if (!walkable(biomeAt(S.x + dx, S.y + dy))) { step(dx, dy); return; }
        step(dx, dy); lastMove = performance.now() + 140;  // a pause before key-repeat walking
        return;
      }
      held.add(k); return;
    }
    if (k === 'e' || k === ' ') { e.preventDefault(); plant(); }
    else if (k === 'q' || k === 'tab') { e.preventDefault(); cycle(); }
    else if (k === 'Tab') { e.preventDefault(); cycle(); }
    else if (k === 'b') cairn();
    else if (k >= '1' && k <= '4') { S.sel = +k - 1; renderInv(); }
  });
  window.addEventListener('keyup', (e) => { held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });
  window.addEventListener('blur', () => held.clear());
  document.querySelectorAll('.pad button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); act(b.dataset.act); }));

  field.addEventListener('pointerdown', (e) => {
    if (mode === 'intro') { skipIntro(); return; }
    const sz = cellSize;
    const wx = Math.floor(camX + (e.clientX - W / 2) / sz), wy = Math.floor(camY + (e.clientY - H / 2) / sz);
    if (wx === S.x && wy === S.y) { pickUp(); return; }
    walkTarget = [wx, wy];
  });

  function skipIntro() {
    if (mode !== 'intro') return;
    if (zoomStart >= 0) return;
    const now = performance.now() / 1000;
    // during the flight a key jumps to the title; on the title it lands
    if (now - introStart < TITLE_AT) introStart = now - TITLE_AT - 1.2;
    else zoomStart = now;
  }

  function tickMove(nowMs) {
    if (nowMs - lastMove < moveCooldown) return;
    let dx = 0, dy = 0;
    for (const k of held) { dx += DIRS[k][0]; dy += DIRS[k][1]; }
    dx = Math.sign(dx); dy = Math.sign(dy);
    if (!dx && !dy && walkTarget) {
      const tx = walkTarget[0] - S.x, ty = walkTarget[1] - S.y;
      if (!tx && !ty) { walkTarget = null; return; }
      dx = Math.sign(tx); dy = Math.sign(ty);
      // prefer the long axis, slide along obstacles
      if (Math.abs(tx) > Math.abs(ty) * 2) dy = 0; else if (Math.abs(ty) > Math.abs(tx) * 2) dx = 0;
      if (!walkable(biomeAt(S.x + dx, S.y + dy))) {
        if (dx && walkable(biomeAt(S.x + dx, S.y))) dy = 0;
        else if (dy && walkable(biomeAt(S.x, S.y + dy))) dx = 0;
        else { walkTarget = null; say('The water stops you here.', 2500); return; }
      }
    }
    if (!dx && !dy) return;
    if (dx && dy && !walkable(biomeAt(S.x + dx, S.y + dy))) { if (walkable(biomeAt(S.x + dx, S.y))) dy = 0; else dx = 0; }
    lastMove = nowMs;
    if (!step(dx, dy)) walkTarget = null;
    else if (dx && dy) moveCooldown *= 1.3;
  }

  // ---------- loop ----------
  let lastSave = 0, lastHud = 0;
  function frame(ms) {
    const t = ms / 1000, now = Date.now();
    if (mode === 'intro') {
      if (!introStart) introStart = t;
      introFrame(t, now);
      if (t - introStart > TITLE_AT + 5.5 && zoomStart < 0) zoomStart = t;
    } else {
      tickMove(ms);
      cellSize = GAME_SIZE();
      camX = lerp(camX, S.x + 0.5, 0.18); camY = lerp(camY, S.y + 0.5, 0.18);
      if (Math.abs(camX - S.x - 0.5) < 0.01) camX = S.x + 0.5;
      if (Math.abs(camY - S.y - 0.5) < 0.01) camY = S.y + 0.5;
      draw(reduce ? 0 : t, now, { size: cellSize, cx: camX, cy: camY, game: true });
      if (ms - lastHud > 10000) { renderWind(now); if (sow(now)) say('The wind carries seed from one of your blooms.'); lastHud = ms; }
      if (dirty && ms - lastSave > 2000) { save(); lastSave = ms; }
    }
    requestAnimationFrame(frame);
  }

  // ---------- boot ----------
  S = load();
  resize();
  window.addEventListener('resize', resize);
  const flush = () => { if (S && mode === 'game') save(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  if (reduce) {
    startGame();
  } else {
    $('skip').hidden = false;
  }
  const go = () => requestAnimationFrame(frame);
  if (document.fonts && document.fonts.load) {
    Promise.race([document.fonts.load(`16px "Martian Mono"`), new Promise((r) => setTimeout(r, 900))]).then(() => { resetAtlas(); go(); });
  } else go();
})();
