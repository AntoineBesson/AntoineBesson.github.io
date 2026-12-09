/* ===================================================
   figures.js — animated research figures
   - glimpse : foveated segmentation pipeline (Active Vision)
   - heston  : Heston Monte Carlo paths (Trading Bot)
   - gesture : ST-GCN hand skeleton (NeuroCalc)
   - pkswap, pkglimpse, pkfloors : Plato's Key steppers
   No dependencies. Every loop pauses offscreen and has a
   prefers-reduced-motion path that renders a still frame.
   =================================================== */

(function () {
  "use strict";

  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)); // exponential ease-out
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  // ——— theme colours, re-read when the theme toggles ———
  let theme = {};
  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    theme = {
      bg: v("--chip"), bgAlt: v("--ground-alt"), ink: v("--ink"),
      muted: v("--ink-muted"), light: v("--rule-light"), accent: document.documentElement.getAttribute("data-theme") === "dark" ? v("--c-sign") : v("--c-road"), mark: v("--c-sign"),
    };
  }
  readTheme();

  const MONO = '"Martian Mono", ui-monospace, monospace';

  function label(ctx, text, x, y, dpr, opts) {
    const o = opts || {};
    const size = (o.size || 11) * dpr;
    ctx.font = `${o.weight || 500} ${size}px ${MONO}`;
    ctx.textBaseline = "middle";
    const padX = 6 * dpr, h = size + 8 * dpr;
    const w = ctx.measureText(text).width + padX * 2;
    const bx = o.align === "right" ? x - w : x;
    ctx.globalAlpha = o.bgAlpha == null ? 0.88 : o.bgAlpha;
    ctx.fillStyle = o.bg || theme.bg;
    ctx.fillRect(bx, y, w, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = o.color || theme.ink;
    ctx.fillText(text, bx + padX, y + h / 2 + 0.5 * dpr);
    return { w, h };
  }

  /* ===================================================
     Procedural street scene — used until real photos load
     =================================================== */
  function drawStreet(ctx, W, H, seed) {
    const r = rng(seed);
    const R = (a, b) => a + (b - a) * r();
    const pick = (a) => a[Math.floor(r() * a.length)];
    const u = W / 400;
    const hz = H * 0.48;
    const vx = W * R(0.44, 0.56);

    let g = ctx.createLinearGradient(0, 0, 0, hz);
    g.addColorStop(0, "#9cb3c6"); g.addColorStop(1, "#e6dccd");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, hz);

    // far skyline
    let x = -5;
    while (x < W) {
      const w = R(18, 40) * u, h = R(0.1, 0.32) * H;
      ctx.fillStyle = pick(["#8b96a1", "#a2a8ac", "#7b858f", "#b0aaa2", "#968f86"]);
      ctx.fillRect(x, hz - h, w + 1, h);
      ctx.fillStyle = "rgba(255,240,200,0.45)";
      for (let wy = hz - h + 3 * u; wy < hz - 3 * u; wy += 5 * u)
        for (let wx = x + 2 * u; wx < x + w - 3 * u; wx += 4 * u)
          if (r() < 0.25) ctx.fillRect(wx, wy, 1.6 * u, 2.2 * u);
      x += w;
    }

    // ground
    ctx.fillStyle = "#b8b0a5"; ctx.fillRect(0, hz, W, H - hz);
    const ground = (l, s) => [vx + ((W * 0.5 - vx) + l * W * 0.42) * s, hz + (H - hz) * s];
    const road = [ground(-1, 1), ground(1, 1), ground(1, 0.001), ground(-1, 0.001)];
    ctx.fillStyle = "#57534f";
    ctx.beginPath(); road.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.fill();
    ctx.fillStyle = "#e9e1d2";
    const depth = (t) => 1 / (1 + t * 30); // t in [0,1] near -> far
    for (let i = 0; i < 14; i++) {
      const s0 = depth(i / 14), s1 = depth((i + 0.45) / 14);
      const a = ground(-0.02, s0), b = ground(0.02, s0), c = ground(0.02, s1), d = ground(-0.02, s1);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.fill();
    }

    // perspective facades
    function facade(side, nearTop, nearBot, far, col) {
      const nx = side < 0 ? 0 : W;
      const P = (t, v) => {
        const s = 1 / (1 + t * (1 / far - 1));
        const px = vx + (nx - vx) * s;
        const top = hz + (nearTop - hz) * s, bot = hz + (nearBot - hz) * s;
        return [px, lerp(top, bot, v)];
      };
      const q = [P(0, 0), P(1, 0), P(1, 1), P(0, 1)];
      ctx.fillStyle = col;
      ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.fill();
      for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) {
        const t0 = i / 9 + 0.02, t1 = (i + 0.6) / 9, v0 = j / 7 + 0.03, v1 = (j + 0.55) / 7;
        if (j === 6) continue;
        const p = [P(t0, v0), P(t1, v0), P(t1, v1), P(t0, v1)];
        ctx.fillStyle = r() < 0.18 ? "#efd9a2" : "#3e4650";
        ctx.beginPath(); p.forEach((pt, k) => (k ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1]))); ctx.fill();
      }
    }
    facade(-1, -H * 0.1, H * 0.86, 0.3, "#a67c5b");
    facade(1, H * 0.05, H * 0.84, 0.28, "#c9b79c");

    // objects, far to near
    const objs = [];
    for (let i = 0; i < 4; i++) objs.push({ k: "car", s: R(0.18, 0.8), l: pick([-0.5, 0.5]) + R(-0.08, 0.08) });
    for (let i = 0; i < 3; i++) objs.push({ k: "ped", s: R(0.3, 0.9), l: pick([-1.12, 1.12]) + R(-0.05, 0.05) });
    objs.push({ k: "light", s: R(0.35, 0.55), l: 1.3 });
    objs.push({ k: "sign", s: R(0.45, 0.7), l: -1.3 });
    objs.sort((a, b) => a.s - b.s);
    for (const o of objs) {
      const [gx, gy] = ground(o.l, o.s);
      const k = o.s * u;
      if (o.k === "car") {
        const w = 88 * k, h = 46 * k;
        ctx.fillStyle = "#1d1d1d";
        ctx.fillRect(gx - w * 0.42, gy - 7 * k, 14 * k, 7 * k); ctx.fillRect(gx + w * 0.42 - 14 * k, gy - 7 * k, 14 * k, 7 * k);
        ctx.fillStyle = pick(["#c0392b", "#2c3e50", "#ece6da", "#7f8c8d", "#c99a2e", "#34495e"]);
        ctx.fillRect(gx - w / 2, gy - h * 0.62, w, h * 0.56);
        ctx.beginPath(); ctx.moveTo(gx - w * 0.38, gy - h * 0.62); ctx.lineTo(gx - w * 0.28, gy - h); ctx.lineTo(gx + w * 0.28, gy - h); ctx.lineTo(gx + w * 0.38, gy - h * 0.62); ctx.fill();
        ctx.fillStyle = "#2a3138";
        ctx.beginPath(); ctx.moveTo(gx - w * 0.32, gy - h * 0.64); ctx.lineTo(gx - w * 0.25, gy - h * 0.94); ctx.lineTo(gx + w * 0.25, gy - h * 0.94); ctx.lineTo(gx + w * 0.32, gy - h * 0.64); ctx.fill();
        ctx.fillStyle = "#e0402e";
        ctx.fillRect(gx - w * 0.47, gy - h * 0.5, w * 0.1, h * 0.08); ctx.fillRect(gx + w * 0.37, gy - h * 0.5, w * 0.1, h * 0.08);
        ctx.fillStyle = "#e8e2d4"; ctx.fillRect(gx - w * 0.1, gy - h * 0.3, w * 0.2, h * 0.09);
      } else if (o.k === "ped") {
        const h = 62 * k;
        ctx.strokeStyle = "#2b2b2b"; ctx.lineWidth = Math.max(1, 5 * k); ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(gx - 5 * k, gy); ctx.lineTo(gx, gy - h * 0.45); ctx.lineTo(gx + 5 * k, gy); ctx.stroke();
        ctx.fillStyle = pick(["#c0392b", "#2c6e8f", "#d9a441", "#4b5d3a", "#f0ebe1"]);
        ctx.fillRect(gx - 7 * k, gy - h * 0.82, 14 * k, h * 0.4);
        ctx.fillStyle = "#c79b7d"; ctx.beginPath(); ctx.arc(gx, gy - h * 0.9, 6 * k, 0, TAU); ctx.fill();
      } else if (o.k === "light") {
        const h = 120 * k;
        ctx.fillStyle = "#33383d"; ctx.fillRect(gx - 2 * k, gy - h, 4 * k, h);
        ctx.fillRect(gx - 8 * k, gy - h - 34 * k, 16 * k, 36 * k);
        const lit = Math.floor(r() * 3);
        ["#e0402e", "#e6b33a", "#3fae6a"].forEach((c, i) => {
          ctx.fillStyle = i === lit ? c : "#1c1f22";
          ctx.beginPath(); ctx.arc(gx, gy - h - 28 * k + i * 11 * k, 4 * k, 0, TAU); ctx.fill();
        });
      } else {
        const h = 90 * k;
        ctx.fillStyle = "#6b6f73"; ctx.fillRect(gx - 1.5 * k, gy - h, 3 * k, h);
        ctx.fillStyle = "#c0392b"; ctx.beginPath(); ctx.arc(gx, gy - h, 13 * k, 0, TAU); ctx.fill();
        ctx.fillStyle = "#f4efe6"; ctx.beginPath(); ctx.arc(gx, gy - h, 9.5 * k, 0, TAU); ctx.fill();
        ctx.fillStyle = "#1a1a1a"; ctx.font = `600 ${10 * k}px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("30", gx, gy - h + 0.5 * k); ctx.textAlign = "left";
      }
    }
  }

  /* ===================================================
     Figure: foveated segmentation pipeline
     =================================================== */
  const GRID_C = 8, GRID_R = 4, K = 4;
  const MODES = {
    full: {
      hud: "Full frame · 100% of pixels",
      note: "Baseline: the backbone sees every pixel of the frame. This is the curve every foveated variant has to beat at equal latency.",
    },
    glimpse: {
      hud: "Context 0.5 + 4 glimpses",
      note: "Method 2: a low-resolution context pass, an uncertainty score per grid cell, then high-resolution glimpses on the top-k cells, written back into the context. Hover the frame to place a glimpse yourself.",
    },
    warp: {
      hud: "Idea · not started",
      note: "Method 5: a single pass on a non-uniformly resampled frame. Uncertain regions get more pixels and the rest is compressed. No crops, no second pass. Tested: it does not beat the full frame on a T4.",
    },
  };

  function glimpseFigure(fig) {
    const cv = fig.querySelector("canvas");
    const ctx = cv.getContext("2d");
    const note = fig.querySelector("[data-note]");
    const buttons = Array.from(fig.querySelectorAll("[data-mode]"));
    const srcs = (fig.dataset.images || "").split(",").map((s) => s.trim()).filter(Boolean);

    let W = 0, H = 0, dpr = 1;
    let sources = []; // HTMLImageElement or canvas
    let idx = 0, frame = null, small = null, scores = null, picks = [], warpX = null, warpY = null, tmp = null;
    let mode = "glimpse", t = 0, hover = null;
    const runner = mount(cv, { resize, draw });

    // load photos; fall back to procedural streets if none load
    let pending = srcs.length;
    srcs.forEach((src) => {
      const im = new Image();
      im.decoding = "async";
      im.onload = () => { sources.push(im); if (--pending === 0) ready(); };
      im.onerror = () => { if (--pending === 0) ready(); };
      im.src = src;
    });
    if (!srcs.length) ready();

    function ready() {
      if (!sources.length) sources = [11, 23, 37].map((s) => ({ seed: s }));
      prepare();
      runner.request();
    }

    function drawSource(c, w, h, s) {
      const x = c.getContext("2d");
      if (s.seed != null) { drawStreet(x, w, h, s.seed); return; }
      const sr = s.naturalWidth / s.naturalHeight, dr = w / h;
      let sw = s.naturalWidth, sh = s.naturalHeight, sx = 0, sy = 0;
      if (sr > dr) { sw = sh * dr; sx = (s.naturalWidth - sw) / 2; } else { sh = sw / dr; sy = (s.naturalHeight - sh) / 2; }
      x.drawImage(s, sx, sy, sw, sh, 0, 0, w, h);
    }

    function prepare() {
      if (!W || !sources.length) return;
      const s = sources[idx % sources.length];
      frame = canvas(W, H); drawSource(frame, W, H, s);
      small = canvas(Math.round(W / 10), Math.round(H / 10));
      small.getContext("2d").drawImage(frame, 0, 0, small.width, small.height);
      tmp = canvas(W, H);
      computeScores();
      computeWarp();
    }

    // Uncertainty proxy: the detail the low-resolution context view loses,
    // pooled per grid cell (the real method uses the context model's entropy).
    function computeScores() {
      const aw = 128, ah = 64;
      const a = canvas(aw, ah), ax = a.getContext("2d");
      ax.drawImage(frame, 0, 0, aw, ah);
      const lo = canvas(aw, ah), lx = lo.getContext("2d");
      const t16 = canvas(16, 8); t16.getContext("2d").drawImage(a, 0, 0, 16, 8);
      lx.imageSmoothingEnabled = true; lx.drawImage(t16, 0, 0, aw, ah);
      scores = new Float32Array(GRID_C * GRID_R);
      try {
        const A = ax.getImageData(0, 0, aw, ah).data, L = lx.getImageData(0, 0, aw, ah).data;
        for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) {
          const i = (y * aw + x) * 4;
          const d = Math.abs(A[i] - L[i]) + Math.abs(A[i + 1] - L[i + 1]) + Math.abs(A[i + 2] - L[i + 2]);
          scores[Math.floor(y / ah * GRID_R) * GRID_C + Math.floor(x / aw * GRID_C)] += d;
        }
      } catch (e) {
        // tainted canvas (file://): centre-weighted prior instead
        for (let i = 0; i < scores.length; i++) {
          const cx = (i % GRID_C + 0.5) / GRID_C - 0.5, cy = (Math.floor(i / GRID_C) + 0.5) / GRID_R - 0.55;
          scores[i] = Math.exp(-(cx * cx * 6 + cy * cy * 10)) + 0.2 * Math.random();
        }
      }
      const ROW_PRIOR = [0.55, 1, 1, 0.8];
      for (let i = 0; i < scores.length; i++) scores[i] *= ROW_PRIOR[Math.floor(i / GRID_C)] || 1;
      let mx = 0; scores.forEach((v) => (mx = Math.max(mx, v)));
      for (let i = 0; i < scores.length; i++) scores[i] /= mx || 1;
      picks = Array.from(scores.keys()).sort((p, q) => scores[q] - scores[p]).slice(0, K);
    }

    // Separable warp: sampling density follows the per-column / per-row uncertainty.
    function computeWarp() {
      const marg = (n, cells, get) => {
        const dens = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const f = (i / n) * cells - 0.5;
          const a = clamp(Math.floor(f), 0, cells - 1), b = clamp(a + 1, 0, cells - 1);
          const v = lerp(get(a), get(b), clamp(f - a, 0, 1));
          dens[i] = 1 + 2.4 * v * v;
        }
        const cdf = new Float32Array(n + 1);
        for (let i = 0; i < n; i++) cdf[i + 1] = cdf[i] + dens[i];
        const inv = new Float32Array(n + 1);
        let j = 0;
        for (let o = 0; o <= n; o++) {
          const target = (o / n) * cdf[n];
          while (j < n && cdf[j + 1] < target) j++;
          const span = cdf[j + 1] - cdf[j] || 1;
          inv[o] = j + (target - cdf[j]) / span;
        }
        return { inv, cdf };
      };
      const colScore = (c) => { let m = 0; for (let r = 0; r < GRID_R; r++) m = Math.max(m, scores[r * GRID_C + c]); return m; };
      const rowScore = (r) => { let m = 0; for (let c = 0; c < GRID_C; c++) m = Math.max(m, scores[r * GRID_C + c]); return m; };
      warpX = marg(W, GRID_C, colScore);
      warpY = marg(H, GRID_R, rowScore);
    }

    function cellRect(i, margin) {
      const cw = W / GRID_C, ch = H / GRID_R;
      const c = i % GRID_C, r = Math.floor(i / GRID_C);
      const m = margin ? cw * 0.25 : 0;
      const x = clamp(c * cw - m, 0, W), y = clamp(r * ch - m, 0, H);
      return { x, y, w: Math.min(W, c * cw + cw + m) - x, h: Math.min(H, r * ch + ch + m) - y, cx: c * cw + cw / 2, cy: r * ch + ch / 2 };
    }

    function drawContext(alpha) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, W, H);
      ctx.restore();
    }

    function drawGlimpse(rc, p) {
      if (p <= 0) return;
      const e = easeOut(p);
      const w = rc.w * e, h = rc.h * e, x = rc.cx - w / 2 + (rc.x + rc.w / 2 - rc.cx) * e, y = rc.cy - h / 2 + (rc.y + rc.h / 2 - rc.cy) * e;
      ctx.drawImage(frame, x, y, w, h, x, y, w, h);
      ctx.strokeStyle = theme.mark; ctx.lineWidth = 1.5 * dpr;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }

    function drawGrid(alpha) {
      ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 1; c < GRID_C; c++) { const x = Math.round(c * W / GRID_C) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let r = 1; r < GRID_R; r++) { const y = Math.round(r * H / GRID_R) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke(); ctx.restore();
    }

    function drawHeat(alpha) {
      if (alpha <= 0) return;
      ctx.save();
      for (let i = 0; i < scores.length; i++) {
        const rc = cellRect(i, false);
        ctx.globalAlpha = alpha * 0.55 * scores[i] * scores[i];
        ctx.fillStyle = theme.accent;
        ctx.fillRect(rc.x, rc.y, rc.w, rc.h);
      }
      ctx.restore();
    }

    function reticle(x, y, w, h) {
      const l = Math.min(w, h) * 0.22;
      ctx.strokeStyle = theme.mark; ctx.lineWidth = 2 * dpr; ctx.lineCap = "square";
      ctx.beginPath();
      [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(([px, py, sx, sy]) => {
        ctx.moveTo(px + sx * l, py); ctx.lineTo(px, py); ctx.lineTo(px, py + sy * l);
      });
      ctx.stroke();
    }

    function hud(text, sub) {
      const css = W / dpr, size = css < 520 ? 9 : 11, m = (css < 520 ? 6 : 10) * dpr;
      const a = label(ctx, text, m, m, dpr, { weight: 600, size });
      if (sub && css >= 420) label(ctx, sub, m, m + a.h + 2 * dpr, dpr, { color: theme.muted, size });
    }

    const CYCLE = 7600, VISIT = 900, V0 = 1200;

    function pixelFraction() {
      let area = 0.25 * W * H; // context at scale 0.5
      picks.forEach((i) => { const rc = cellRect(i, true); area += rc.w * rc.h; });
      return Math.round((area / (W * H)) * 100);
    }

    function renderGlimpse(tt) {
      const fadeIn = REDUCED || hover != null ? 1 : seg(tt, 0, 400);
      ctx.fillStyle = theme.bgAlt; ctx.fillRect(0, 0, W, H);
      drawContext(fadeIn);
      drawGrid(0.18 * fadeIn);
      const heat = REDUCED || hover != null ? 0.6 : seg(tt, 450, 1100) * (1 - 0.6 * seg(tt, V0 + K * VISIT, V0 + K * VISIT + 600));
      drawHeat(heat);

      if (hover != null) {
        const rc = cellRect(hover, true);
        drawGlimpse(rc, 1);
        reticle(rc.x, rc.y, rc.w, rc.h);
        hud("Your glimpse", `cell ${hover % GRID_C},${Math.floor(hover / GRID_C)} · uncertainty ${scores[hover].toFixed(2)}`);
        return;
      }

      // attention path
      let prev = { x: W / 2, y: H / 2, w: W / GRID_C, h: H / GRID_R };
      const pts = [];
      for (let k = 0; k < picks.length; k++) {
        const s = V0 + k * VISIT;
        const p = REDUCED ? 1 : seg(tt, s + 320, s + 620);
        drawGlimpse(cellRect(picks[k], true), p);
        if (REDUCED || tt >= s) pts.push(cellRect(picks[k], false));
      }
      // path line + numbered fixations
      ctx.save();
      ctx.strokeStyle = theme.mark; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.beginPath();
      pts.forEach((rc, i) => (i ? ctx.lineTo(rc.cx, rc.cy) : ctx.moveTo(rc.cx, rc.cy)));
      ctx.stroke(); ctx.restore();
      pts.forEach((rc, i) => {
        ctx.fillStyle = theme.mark; ctx.beginPath(); ctx.arc(rc.cx, rc.cy, 9 * dpr, 0, TAU); ctx.fill();
        ctx.fillStyle = "#111317"; ctx.font = `600 ${10 * dpr}px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), rc.cx, rc.cy + 0.5 * dpr); ctx.textAlign = "left";
      });

      // moving reticle
      if (!REDUCED) {
        let cur = null;
        for (let k = 0; k < picks.length; k++) {
          const s = V0 + k * VISIT;
          const to = cellRect(picks[k], true);
          if (tt >= s && tt < s + VISIT) {
            const e = easeInOut(seg(tt, s, s + 320));
            cur = { x: lerp(prev.x, to.x, e), y: lerp(prev.y, to.y, e), w: lerp(prev.w, to.w, e), h: lerp(prev.h, to.h, e) };
          }
          prev = to;
        }
        if (cur) reticle(cur.x, cur.y, cur.w, cur.h);
      }

      const stage = REDUCED || tt > V0 + K * VISIT ? `${pixelFraction()}% of full-frame pixels`
        : tt < 450 ? "1 · context pass at scale 0.5"
        : tt < V0 ? "2 · score cells by uncertainty"
        : `3 · glimpse ${Math.min(K, Math.floor((tt - V0) / VISIT) + 1)} of ${K} at full resolution`;
      hud(MODES.glimpse.hud, stage);
    }

    function renderFull(tt) {
      ctx.drawImage(frame, 0, 0);
      drawGrid(0.12);
      hud(MODES.full.hud, "scale 1.0 · one pass");
    }

    function warpAmount(tt) {
      if (REDUCED) return 1;
      return easeInOut(seg(tt, 300, 1500)) * (1 - easeInOut(seg(tt, 5600, 6800)));
    }

    function renderWarp(tt) {
      const a = warpAmount(tt);
      const tx = tmp.getContext("2d");
      const step = Math.max(2, Math.round(2 * dpr));
      tx.clearRect(0, 0, W, H);
      for (let o = 0; o < W; o += step) {
        const s0 = lerp(o, warpX.inv[o], a), s1 = lerp(Math.min(W, o + step), warpX.inv[Math.min(W, o + step)], a);
        tx.drawImage(frame, s0, 0, Math.max(0.5, s1 - s0), H, o, 0, step, H);
      }
      for (let o = 0; o < H; o += step) {
        const s0 = lerp(o, warpY.inv[o], a), s1 = lerp(Math.min(H, o + step), warpY.inv[Math.min(H, o + step)], a);
        ctx.drawImage(tmp, 0, s0, W, Math.max(0.5, s1 - s0), 0, o, W, step);
      }
      // sampling lattice: where uniform source lines land after the warp
      ctx.save(); ctx.strokeStyle = theme.mark; ctx.globalAlpha = 0.55; ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      const fwd = (w, n, x) => lerp(x, (w.cdf[Math.round(x)] / w.cdf[n]) * n, a);
      for (let c = 1; c < 16; c++) { const x = fwd(warpX, W, (c * W) / 16); ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let r = 1; r < 8; r++) { const y = fwd(warpY, H, (r * H) / 8); ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke(); ctx.restore();
      hud(MODES.warp.hud, "denser sampling where uncertainty is high");
    }

    function draw(now, dt) {
      if (!frame) return;
      const prevT = t;
      if (!REDUCED && hover == null) t += dt;
      if (t >= CYCLE) {
        t = 0;
        if (sources.length > 1) { idx++; prepare(); }
      }
      if (mode === "full") renderFull(t);
      else if (mode === "warp") renderWarp(t);
      else renderGlimpse(t);
      return prevT !== t;
    }

    function resize(w, h, d) { W = w; H = h; dpr = d; prepare(); }

    // controls
    function setMode(m) {
      mode = m; t = 0; hover = null;
      buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === m)));
      if (note) note.textContent = MODES[m].note;
      runner.request();
    }
    buttons.forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    if (note) note.textContent = MODES[mode].note;

    cv.addEventListener("pointermove", (e) => {
      if (mode !== "glimpse" || !frame) return;
      const r = cv.getBoundingClientRect();
      const c = clamp(Math.floor(((e.clientX - r.left) / r.width) * GRID_C), 0, GRID_C - 1);
      const rr = clamp(Math.floor(((e.clientY - r.top) / r.height) * GRID_R), 0, GRID_R - 1);
      const i = rr * GRID_C + c;
      if (i !== hover) { hover = i; runner.request(); }
    });
    cv.addEventListener("pointerleave", () => { hover = null; runner.request(); });

  }


  /* ===================================================
     Hero: hand-annotated label map with a glimpse
     =================================================== */
  const LM_W = 1440, LM_H = 720;
  const LM_CLASSES = {
    road: [128, 64, 128], sidewalk: [244, 35, 232], building: [70, 70, 70], fence: [190, 153, 153],
    pole: [153, 153, 153], sign: [220, 220, 0], vegetation: [107, 142, 35], sky: [70, 130, 180],
    person: [220, 20, 60], rider: [255, 0, 0], car: [0, 0, 142], truck: [0, 0, 70], bus: [0, 60, 100],
    motorcycle: [0, 0, 230],
  };
  const LM_ORDER = ["road", "sidewalk", "building", "vegetation", "sky", "car", "bus", "truck", "motorcycle", "person", "rider", "sign", "pole", "fence"];
  // polygons in 1440x720 image coordinates, painted in order
  const LM_POLYS = [["sky",[0,0,1440,0,1440,720,0,720]],["building",[0,0,390,0,390,40,370,90,520,105,530,300,560,420,560,500,0,500]],["building",[1150,0,1440,0,1440,620,880,620,890,190,985,165,1050,170,1120,215,1190,240]],["building",[800,330,870,330,880,500,800,500]],["vegetation",[160,330,260,290,350,285,460,310,520,290,560,250,640,240,670,130,730,20,800,8,860,30,930,90,960,150,945,250,905,330,880,420,860,500,780,500,700,490,600,500,460,525,200,505,160,430]],["vegetation",[840,0,895,0,905,560,870,560]],["road",[140,720,160,650,430,575,520,553,880,555,1040,575,1200,615,1180,660,1250,720]],["sidewalk",[1180,660,1200,618,1290,605,1440,595,1440,720,1250,720]],["sidewalk",[870,555,1040,560,1060,592,1040,592,880,575]],["fence",[0,640,140,615,150,720,0,720]],["bus",[0,128,110,150,125,200,122,600,60,640,0,660]],["car",[110,478,190,478,196,540,165,585,110,592]],["car",[160,520,200,490,300,482,370,485,405,520,420,610,402,660,330,666,300,640,190,650,160,622]],["car",[525,513,572,508,578,572,525,577]],["car",[783,493,860,493,866,568,790,573]],["car",[555,520,590,494,772,491,800,520,806,650,800,690,760,702,560,692,551,650]],["truck",[1330,465,1405,458,1405,580,1340,592]],["person",[418,520,520,518,522,562,420,566]],["person",[1395,470,1440,470,1440,600,1395,600]],["motorcycle",[1182,575,1262,568,1272,622,1186,628]],["rider",[1212,520,1252,520,1258,580,1215,585]],["motorcycle",[1042,612,1148,618,1166,690,1112,716,1044,702]],["rider",[1064,522,1100,512,1132,515,1152,560,1146,640,1110,662,1062,650,1052,600]],["pole",[205,0,222,0,140,420,126,420]],["pole",[950,60,962,60,978,582,966,582]],["pole",[1270,240,1282,240,1304,640,1292,640]],["pole",[160,590,195,590,192,705,166,705]],["pole",[905,445,911,445,911,578,905,578]],["sign",[1248,248,1282,248,1282,310,1248,310]],["sign",[1256,343,1290,343,1290,412,1256,412]],["sign",[893,423,921,423,921,451,893,451]],["sign",[896,462,919,462,919,489,896,489]],["sign",[1281,478,1319,478,1319,640,1281,640]]];
  // where an idle viewer's attention goes: objects first, in image coordinates
  const LM_TARGETS = [[680, 600], [1105, 600], [1265, 300], [290, 570], [905, 455], [60, 380], [780, 150], [1225, 590], [1370, 520], [470, 540]];

  window.LABELMAP = { W: LM_W, H: LM_H, classes: LM_CLASSES, polys: LM_POLYS, targets: LM_TARGETS };

  const rgb = (c, a) => (a == null ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`);

  function labelmapFigure(fig) {
    const cv = fig.querySelector("canvas");
    const ctx = cv.getContext("2d");
    const legendEl = fig.parentElement.querySelector(".lm__legend");
    const photo = new Image();
    photo.decoding = "async";
    photo.onload = () => { ready = true; runner.request(); };
    photo.src = fig.dataset.image;

    let W = 0, H = 0, dpr = 1, ready = false;
    let s = 1, ox = 0, oy = 0; // cover transform image -> canvas
    let t = 0, gaze = null, from = null, to = null, leg = 0, legT = 0, ti = 0;
    let pointer = null, pointerUntil = -1, isolate = null;
    let idx = null; // class index map for the glimpse readout
    const IW = 360, IH = 180;
    const names = Object.keys(LM_CLASSES);

    // class index map at low resolution
    (function buildIndex() {
      const c = canvas(IW, IH), x = c.getContext("2d");
      x.imageSmoothingEnabled = false;
      x.scale(IW / LM_W, IH / LM_H);
      LM_POLYS.forEach(([k, p]) => {
        const i = names.indexOf(k) + 1;
        x.fillStyle = `rgb(${i},0,0)`;
        x.beginPath();
        for (let j = 0; j < p.length; j += 2) (j ? x.lineTo(p[j], p[j + 1]) : x.moveTo(p[j], p[j + 1]));
        x.closePath(); x.fill();
      });
      const d = x.getImageData(0, 0, IW, IH).data;
      idx = new Uint8Array(IW * IH);
      for (let i = 0; i < idx.length; i++) idx[i] = d[i * 4];
    })();

    // legend
    const items = {};
    if (legendEl) {
      LM_ORDER.forEach((k) => {
        const li = document.createElement("li");
        li.dataset.in = "0";
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-pressed", "false");
        b.innerHTML = `<span class="sw" style="--sw:${rgb(LM_CLASSES[k])}"></span>${k}<span class="pct">0%</span>`;
        b.addEventListener("click", () => {
          isolate = isolate === k ? null : k;
          Object.entries(items).forEach(([kk, it]) => it.b.setAttribute("aria-pressed", String(kk === isolate)));
          runner.request();
        });
        li.appendChild(b);
        legendEl.appendChild(li);
        items[k] = { li, b, pct: b.querySelector(".pct") };
      });
    }

    const toCanvas = (x, y) => [ox + x * s, oy + y * s];
    const toImage = (x, y) => [(x - ox) / s, (y - oy) / s];

    function resize(w, h, d) {
      W = w; H = h; dpr = d;
      s = Math.max(W / LM_W, H / LM_H);
      ox = (W - LM_W * s) / 2; oy = (H - LM_H * s) * 0.78; // keep the street level in view
      if (!gaze) { gaze = LM_TARGETS[0].slice(); from = gaze.slice(); to = gaze.slice(); }
    }

    function poly(p) {
      ctx.beginPath();
      for (let j = 0; j < p.length; j += 2) {
        const [x, y] = toCanvas(p[j], p[j + 1]);
        j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    }

    function paintMap(reveal) {
      ctx.save();
      if (reveal < 1) { ctx.beginPath(); ctx.rect(0, 0, W * reveal, H); ctx.clip(); }
      LM_POLYS.forEach(([k, p]) => {
        const dim = isolate && k !== isolate;
        ctx.fillStyle = dim ? rgb(LM_CLASSES[k].map((v) => Math.round(v * 0.25 + 40))) : rgb(LM_CLASSES[k]);
        poly(p); ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.28)"; ctx.lineWidth = 1 * dpr; ctx.lineJoin = "round"; ctx.stroke();
      });
      ctx.restore();
    }

    function stats(x0, y0, x1, y1) {
      const cnt = new Array(names.length + 1).fill(0);
      const a = Math.max(0, Math.floor((x0 / LM_W) * IW)), b = Math.min(IW, Math.ceil((x1 / LM_W) * IW));
      const c = Math.max(0, Math.floor((y0 / LM_H) * IH)), d = Math.min(IH, Math.ceil((y1 / LM_H) * IH));
      let n = 0;
      for (let y = c; y < d; y++) for (let x = a; x < b; x++) { cnt[idx[y * IW + x]]++; n++; }
      const out = {};
      names.forEach((k, i) => (out[k] = n ? cnt[i + 1] / n : 0));
      return out;
    }

    function update(dt) {
      const now = t;
      if (pointer && now < pointerUntil) {
        const k = 1 - Math.exp(-dt / 70);
        gaze[0] = lerp(gaze[0], pointer[0], k); gaze[1] = lerp(gaze[1], pointer[1], k);
        from = gaze.slice(); to = gaze.slice(); legT = now; leg = 0;
        return;
      }
      const SAC = 520, DWELL = 1500;
      if (now - legT > SAC + DWELL) {
        from = gaze.slice();
        ti = (ti + 1) % LM_TARGETS.length;
        to = LM_TARGETS[ti].slice();
        legT = now;
      }
      const e = easeInOut(seg(now - legT, 0, SAC));
      gaze[0] = lerp(from[0], to[0], e); gaze[1] = lerp(from[1], to[1], e);
    }

    function draw(now, dt) {
      if (!W) return;
      if (!REDUCED) t += dt;
      update(REDUCED ? 1000 : dt);
      const reveal = REDUCED ? 1 : easeOut(seg(t, 0, 1100));

      ctx.fillStyle = "#464646"; ctx.fillRect(0, 0, W, H);
      paintMap(reveal);
      if (reveal < 1) {
        ctx.fillStyle = theme.mark || "#dcdc00";
        ctx.fillRect(W * reveal - 2 * dpr, 0, 3 * dpr, H);
        return true;
      }

      // glimpse: the photo through a square window
      const side = Math.max(Math.min(W, H) * 0.42, 120 * dpr) / s; // in image px
      const gx0 = clamp(gaze[0] - side / 2, 0, LM_W - side), gy0 = clamp(gaze[1] - side / 2, 0, LM_H - side);
      const [cx0, cy0] = toCanvas(gx0, gy0);
      const cs = side * s;
      const fade = REDUCED ? 1 : seg(t, 1100, 1500);
      if (ready) {
        ctx.save(); ctx.globalAlpha = fade;
        ctx.drawImage(photo, gx0 * (photo.naturalWidth / LM_W), gy0 * (photo.naturalHeight / LM_H),
          side * (photo.naturalWidth / LM_W), side * (photo.naturalHeight / LM_H), cx0, cy0, cs, cs);
        ctx.restore();
      }
      ctx.save(); ctx.globalAlpha = fade;
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5 * dpr;
      ctx.strokeRect(cx0 + 0.75 * dpr, cy0 + 0.75 * dpr, cs - 1.5 * dpr, cs - 1.5 * dpr);
      const L = cs * 0.14;
      ctx.strokeStyle = theme.mark || "#dcdc00"; ctx.lineWidth = 3 * dpr; ctx.beginPath();
      [[cx0, cy0, 1, 1], [cx0 + cs, cy0, -1, 1], [cx0, cy0 + cs, 1, -1], [cx0 + cs, cy0 + cs, -1, -1]].forEach(([x, y, sx, sy]) => {
        ctx.moveTo(x + sx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * L);
      });
      ctx.stroke();

      // readout: top classes inside the glimpse
      const st = stats(gx0, gy0, gx0 + side, gy0 + side);
      const top = Object.entries(st).filter(([, v]) => v > 0.01).sort((a, b) => b[1] - a[1]).slice(0, 3);
      const text = top.map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join("  ");
      const below = cy0 + cs + 26 * dpr < H;
      label(ctx, text, clamp(cx0, 6 * dpr, W - 6 * dpr), below ? cy0 + cs + 6 * dpr : cy0 - 26 * dpr, dpr,
        { bg: "#ffffff", color: "#111317", bgAlpha: 1, size: 10, weight: 500, align: cx0 > W * 0.6 ? "right" : undefined });
      ctx.restore();

      Object.entries(items).forEach(([k, it]) => {
        const p = Math.round((st[k] || 0) * 100);
        it.pct.textContent = p + "%";
        it.li.dataset.in = p > 0 ? "1" : "0";
      });
      return true;
    }

    const runner = mount(cv, { resize, draw });

    cv.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const r = cv.getBoundingClientRect();
      pointer = toImage(((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H);
      pointerUntil = t + 1800;
      runner.request();
    });
    cv.addEventListener("pointerleave", () => { pointerUntil = t + 600; runner.request(); });
  }

  /* ===================================================
     Figure: Heston Monte Carlo paths
     =================================================== */
  function hestonFigure(fig) {
    const cv = fig.querySelector("canvas");
    const ctx = cv.getContext("2d");
    const N = 48, STEPS = 160, GROW = 3600, HOLD = 1800;
    let W, H, dpr, paths, vols, lo, hi, cycle = 0, t = 0;

    function gen() {
      const r = rng(97 + cycle * 13);
      const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(TAU * r());
      const kappa = 2.0, theta = 0.04, xi = 0.6, rho = -0.7, dt = 1 / STEPS;
      paths = []; vols = null; lo = Infinity; hi = -Infinity;
      for (let n = 0; n < N; n++) {
        const p = new Float32Array(STEPS + 1), vv = new Float32Array(STEPS + 1);
        let S = 1, v = 0.04; p[0] = 1; vv[0] = v;
        for (let i = 1; i <= STEPS; i++) {
          const z1 = gauss(), z2 = rho * z1 + Math.sqrt(1 - rho * rho) * gauss();
          const vp = Math.max(v, 0);
          S *= Math.exp(-0.5 * vp * dt + Math.sqrt(vp * dt) * z1);
          v = v + kappa * (theta - vp) * dt + xi * Math.sqrt(vp * dt) * z2;
          p[i] = S; vv[i] = Math.max(v, 0);
          lo = Math.min(lo, S); hi = Math.max(hi, S);
        }
        paths.push(p); if (n === 0) vols = vv;
      }
      const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    }
    gen();

    function draw(now, dt) {
      if (!REDUCED) t += dt;
      if (t > GROW + HOLD) { t = 0; cycle++; gen(); }
      const prog = REDUCED ? 1 : easeOut(seg(t, 0, GROW) * 1.0) ;
      const upto = Math.max(1, Math.floor(prog * STEPS));
      const m = 12 * dpr, histW = W * 0.18, volH = H * 0.16;
      const px0 = m, px1 = W - histW - m, py0 = m + 26 * dpr, py1 = H - volH - m * 2;
      const X = (i) => lerp(px0, px1, i / STEPS), Y = (s) => lerp(py1, py0, (s - lo) / (hi - lo));

      ctx.fillStyle = theme.bgAlt; ctx.fillRect(0, 0, W, H);
      // S0 reference
      ctx.strokeStyle = theme.muted; ctx.globalAlpha = 0.5; ctx.setLineDash([3 * dpr, 4 * dpr]); ctx.lineWidth = 1 * dpr;
      ctx.beginPath(); ctx.moveTo(px0, Y(1)); ctx.lineTo(px1, Y(1)); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;

      ctx.lineWidth = 1 * dpr; ctx.strokeStyle = theme.ink;
      for (let n = 1; n < N; n++) {
        ctx.globalAlpha = 0.16;
        ctx.beginPath();
        for (let i = 0; i <= upto; i++) (i ? ctx.lineTo(X(i), Y(paths[n][i])) : ctx.moveTo(X(i), Y(paths[n][i])));
        ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.strokeStyle = theme.accent; ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      for (let i = 0; i <= upto; i++) (i ? ctx.lineTo(X(i), Y(paths[0][i])) : ctx.moveTo(X(i), Y(paths[0][i])));
      ctx.stroke();
      ctx.fillStyle = theme.accent; ctx.beginPath(); ctx.arc(X(upto), Y(paths[0][upto]), 3.5 * dpr, 0, TAU); ctx.fill();

      // distribution of S_t at the current step
      const bins = 26, cnt = new Array(bins).fill(0);
      paths.forEach((p) => { cnt[clamp(Math.floor(((p[upto] - lo) / (hi - lo)) * bins), 0, bins - 1)]++; });
      const mx = Math.max(...cnt), bh = (py1 - py0) / bins, hx = W - histW;
      ctx.fillStyle = theme.ink; ctx.globalAlpha = 0.75;
      cnt.forEach((c, b) => { const w = (c / mx) * (histW - m * 1.5); ctx.fillRect(hx, Y(lo + ((b + 1) / bins) * (hi - lo)), w, bh - 1 * dpr); });
      ctx.globalAlpha = 1;

      // variance path of the highlighted trajectory
      let vmax = 0; vols.forEach((v) => (vmax = Math.max(vmax, v)));
      const vy1 = H - m, vy0 = vy1 - volH;
      ctx.fillStyle = theme.accent; ctx.globalAlpha = 0.18;
      ctx.beginPath(); ctx.moveTo(X(0), vy1);
      for (let i = 0; i <= upto; i++) ctx.lineTo(X(i), lerp(vy1, vy0, vols[i] / vmax));
      ctx.lineTo(X(upto), vy1); ctx.fill(); ctx.globalAlpha = 1;
      ctx.font = `500 ${10 * dpr}px ${MONO}`; ctx.fillStyle = theme.muted; ctx.textBaseline = "alphabetic";
      ctx.fillText("variance v(t)", X(0) + 4 * dpr, vy0 + 10 * dpr);
      ctx.fillText(`S(t) distribution`, hx, py0 - 6 * dpr);

      label(ctx, `Heston · ${N} paths · κ=2 θ=0.04 ξ=0.6 ρ=−0.7`, m - 6 * dpr, m - 6 * dpr, dpr, { bgAlpha: 0, weight: 600 });
      return true;
    }

    mount(cv, { resize: (w, h, d) => { W = w; H = h; dpr = d; }, draw });
  }

  /* ===================================================
     Figure: ST-GCN hand skeleton
     =================================================== */
  const EDGES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
  const FINGERS = [
    { b: [-0.36, -0.26], a: -0.95, L: [0.3, 0.26, 0.22] },
    { b: [-0.3, -0.92], a: -0.14, L: [0.42, 0.26, 0.2] },
    { b: [-0.08, -1.0], a: 0, L: [0.47, 0.29, 0.21] },
    { b: [0.14, -0.95], a: 0.1, L: [0.43, 0.27, 0.2] },
    { b: [0.33, -0.82], a: 0.22, L: [0.33, 0.21, 0.18] },
  ];
  const HOPS = (() => {
    const d = new Array(21).fill(99); d[0] = 0;
    for (let k = 0; k < 21; k++) EDGES.forEach(([a, b]) => { d[b] = Math.min(d[b], d[a] + 1); d[a] = Math.min(d[a], d[b] + 1); });
    return d;
  })();
  const POSES = [[5, 2], [3, 0], [5, 4], [1, 1], [2, 4]];
  const extended = (n) => [n === 5, n >= 1, n >= 2, n >= 3, n >= 4];

  function handJoints(curls, wob) {
    const J = [[0, 0]];
    FINGERS.forEach((f, fi) => {
      const c = curls[fi];
      let [x, y] = f.b; J.push([x, y]);
      let ang = f.a + wob * (fi - 2) * 0.03;
      const bend = fi === 0 ? [0.7, 1.3, 1.6] : [0.25, 2.3, 3.0];
      for (let s = 0; s < 3; s++) {
        const a = ang + c * bend[s];
        const len = f.L[s] * (1 - (s === 0 ? 0.35 : 0.55) * c);
        x += Math.sin(a) * len; y -= Math.cos(a) * len;
        J.push([x, y]);
      }
    });
    return J;
  }

  function gestureFigure(fig) {
    const cv = fig.querySelector("canvas");
    const ctx = cv.getContext("2d");
    const POSE_MS = 2600;
    let W, H, dpr, t = 0, hist = [], lastPush = -1e9;
    const curls = [[1, 1, 1, 1, 1], [1, 1, 1, 1, 1]];

    function draw(now, dt) {
      if (!REDUCED) t += dt;
      const pi = Math.floor(t / POSE_MS) % POSES.length;
      const pose = POSES[pi];
      const k = REDUCED ? 1 : 1 - Math.exp(-dt / 110);
      for (let h = 0; h < 2; h++) {
        const ex = extended(pose[h]);
        for (let f = 0; f < 5; f++) curls[h][f] = lerp(curls[h][f], ex[f] ? 0 : 1, k);
      }
      const sc = Math.min(W * 0.2, H * 0.4);
      const centers = [[W * 0.29, H * 0.86], [W * 0.71, H * 0.86]];
      const hands = [0, 1].map((h) => {
        const wob = Math.sin(t / 700 + h * 1.7);
        const J = handJoints(curls[h], wob);
        const [cx, cy] = centers[h];
        const rot = (h ? 1 : -1) * 0.12 + wob * 0.03;
        return J.map(([x, y]) => {
          const xx = (h ? x : -x), xr = xx * Math.cos(rot) - y * Math.sin(rot), yr = xx * Math.sin(rot) + y * Math.cos(rot);
          return [cx + xr * sc, cy + yr * sc + Math.sin(t / 900 + h) * 3 * dpr];
        });
      });
      if (t - lastPush > 160) { hist.push(hands); if (hist.length > 4) hist.shift(); lastPush = t; }

      ctx.fillStyle = theme.bgAlt; ctx.fillRect(0, 0, W, H);

      // temporal edges: same joint across past frames (the "T" in ST-GCN)
      ctx.strokeStyle = theme.muted; ctx.lineWidth = 1 * dpr; ctx.setLineDash([2 * dpr, 3 * dpr]);
      [4, 8, 12, 16, 20].forEach((j) => {
        for (let h = 0; h < 2; h++) {
          ctx.globalAlpha = 0.5; ctx.beginPath();
          hist.forEach((fr, i) => (i ? ctx.lineTo(fr[h][j][0], fr[h][j][1]) : ctx.moveTo(fr[h][j][0], fr[h][j][1])));
          ctx.lineTo(hands[h][j][0], hands[h][j][1]); ctx.stroke();
        }
      });
      ctx.setLineDash([]);
      hist.forEach((fr, i) => {
        ctx.globalAlpha = 0.07 + i * 0.03; ctx.strokeStyle = theme.ink;
        fr.forEach((J) => { ctx.beginPath(); EDGES.forEach(([a, b]) => { ctx.moveTo(J[a][0], J[a][1]); ctx.lineTo(J[b][0], J[b][1]); }); ctx.stroke(); });
      });
      ctx.globalAlpha = 1;

      // message passing pulse from the wrist outward
      const phase = REDUCED ? 2 : ((t / 180) % 8) - 1.5;
      const pulse = (j) => Math.exp(-Math.pow(HOPS[j] - phase, 2) / 0.6);
      hands.forEach((J) => {
        EDGES.forEach(([a, b]) => {
          const p = (pulse(a) + pulse(b)) / 2;
          ctx.lineWidth = (1.5 + 1.5 * p) * dpr;
          ctx.strokeStyle = theme.ink; ctx.globalAlpha = 0.6;
          ctx.beginPath(); ctx.moveTo(J[a][0], J[a][1]); ctx.lineTo(J[b][0], J[b][1]); ctx.stroke();
          if (p > 0.05) { ctx.strokeStyle = theme.accent; ctx.globalAlpha = p; ctx.stroke(); }
        });
        ctx.globalAlpha = 1;
        J.forEach(([x, y], j) => {
          const p = pulse(j);
          ctx.fillStyle = theme.bgAlt; ctx.beginPath(); ctx.arc(x, y, (3 + 2 * p) * dpr, 0, TAU); ctx.fill();
          ctx.fillStyle = p > 0.3 ? theme.accent : theme.ink; ctx.beginPath(); ctx.arc(x, y, (2 + 2 * p) * dpr, 0, TAU); ctx.fill();
        });
      });

      const m = 10 * dpr;
      label(ctx, "21 keypoints × 2 hands · 4-frame window", m - 6 * dpr, m - 6 * dpr, dpr, { bgAlpha: 0, weight: 600 });
      label(ctx, "solid: spatial · dotted: temporal", W - m, H - m - 20 * dpr, dpr, { align: "right", bg: theme.bg, color: theme.muted });
      return true;
    }

    mount(cv, { resize: (w, h, d) => { W = w; H = h; dpr = d; hist = []; }, draw });
  }

  /* ===================================================
     Plato's Key figures: 3-step steppers
     - pkswap    : encode, map (x -> sRx), plan
     - pkglimpse : glimpse, canvas, plan
     - pkfloors  : random rotation vs fitted rotation vs small MLP
     One looping timeline per figure, split in 3 steps. A
     step button plays that step and holds; the play button
     pauses and resumes. Reduced motion shows end states.
     =================================================== */
  const PK_STEP_MS = 6000;
  const PK_PAL = [[128, 64, 128], [0, 0, 142], [70, 130, 180], [107, 142, 35], [220, 20, 60], [190, 153, 153]];
  const isDark = () => document.documentElement.getAttribute("data-theme") === "dark";
  const pkCol = {
    car: () => (isDark() ? "#5b5bff" : "#00008e"),
    sky: () => "#4682b4",
    road: () => (isDark() ? "#b070b0" : "#804080"),
    block: () => (isDark() ? "#a3a8b0" : "#464646"),
    sign: () => "#dcdc00",
  };
  const palAt = (u, a) => {
    const x = clamp(u, 0, 0.9999) * (PK_PAL.length - 1), i = Math.floor(x), f = x - i;
    const c0 = PK_PAL[i], c1 = PK_PAL[Math.min(i + 1, PK_PAL.length - 1)];
    return rgb([lerp(c0[0], c1[0], f) | 0, lerp(c0[1], c1[1], f) | 0, lerp(c0[2], c1[2], f) | 0], a);
  };
  const pkPanel = () => (isDark() ? "#20242b" : theme.bgAlt);
  const smooth = (t) => t * t * (3 - 2 * t);
  const fadeIn = (p, a, b) => smooth(seg(p, a, b));

  function pkStepper(fig, render) {
    const cv = fig.querySelector("canvas");
    const ctx = cv.getContext("2d");
    const buttons = Array.from(fig.querySelectorAll("[data-step]"));
    const play = fig.querySelector("[data-play]");
    const note = fig.querySelector("figcaption [data-caption]");
    const notes = buttons.map((b) => b.dataset.text || "");
    let W = 1, H = 1, dpr = 1, step = 0, t = 0, auto = !REDUCED, paused = REDUCED, clock = 0;

    function show(i) {
      step = i;
      buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
      if (note) note.textContent = notes[i];
    }
    function setPaused(v) {
      paused = v;
      if (play) {
        play.setAttribute("aria-pressed", String(v));
        play.setAttribute("aria-label", v ? "Play animation" : "Pause animation");
        play.dataset.state = v ? "paused" : "playing";
      }
      runner.request();
    }
    buttons.forEach((b, k) => b.addEventListener("click", () => {
      auto = false; show(k);
      t = paused ? PK_STEP_MS : 0; // paused: show the end of the step
      runner.request();
    }));
    if (play) {
      if (REDUCED) play.hidden = true;
      play.addEventListener("click", () => {
        if (paused && !auto && t >= PK_STEP_MS * 0.86) { auto = true; t = 0; show((step + 1) % buttons.length); }
        setPaused(!paused);
      });
    }
    show(0);

    function draw(now, dt) {
      if (!paused) { t += dt; clock += dt; }
      if (auto && !paused && t > PK_STEP_MS) { t = 0; show((step + 1) % buttons.length); }
      const p = REDUCED ? 1 : clamp(t / (PK_STEP_MS * 0.86), 0, 1);
      const narrow = W / dpr < 520;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, W, H);
      render(ctx, { W, H, dpr, step, p, narrow, clock,
        u: Math.max(Math.min(W / 720, H / 405), narrow ? 0.7 * dpr : 0) });
      return true;
    }
    const runner = mount(cv, { resize: (w, h, d) => { W = w; H = h; dpr = d; }, draw });
    setPaused(paused);
  }

  function rrect(ctx, x, y, w, h, r) {
    const q = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + q, y); ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q);
    ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q); ctx.closePath();
  }

  function pkText(ctx, s, x, y, k, o) {
    const q = o || {};
    ctx.font = `${q.weight || 500} ${Math.round((q.size || 10.5) * k)}px ${q.body ? '"Hanken Grotesk", system-ui, sans-serif' : MONO}`;
    ctx.textAlign = q.align || "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = q.color || theme.muted; ctx.globalAlpha = q.alpha == null ? 1 : q.alpha;
    ctx.fillText(s, x, y); ctx.globalAlpha = 1; ctx.textAlign = "left";
  }

  // a soft pill: tinted fill, coloured edge, ink text; `solid` for the active element
  function pkPill(ctx, s, x, y, k, col, o) {
    const q = o || {};
    ctx.font = `600 ${Math.round(10.5 * k)}px ${MONO}`;
    const w = ctx.measureText(s).width + 20 * k, h = 24 * k;
    ctx.save(); ctx.globalAlpha = q.alpha == null ? 1 : q.alpha;
    rrect(ctx, x - w / 2, y - h / 2, w, h, h / 2);
    if (q.solid) {
      ctx.fillStyle = col; ctx.fill();
    } else {
      ctx.fillStyle = theme.bg; ctx.fill();
      ctx.globalAlpha *= 0.16; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha /= 0.16;
      ctx.strokeStyle = col; ctx.lineWidth = 1.5 * k; ctx.stroke();
    }
    ctx.fillStyle = q.solid ? (q.dark ? "#111317" : "#fff") : theme.ink;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(s, x, y + 0.5 * k);
    ctx.restore();
    return w;
  }

  // a curved connector with flowing dashes and a round-ended head
  function pkFlow(ctx, x0, y0, x1, y1, k, clock, o) {
    const q = o || {};
    const bend = q.bend == null ? 0.35 : q.bend;
    const mx = (x0 + x1) / 2, cx0 = lerp(x0, mx, 1 + bend), cx1 = lerp(x1, mx, 1 + bend);
    ctx.save();
    ctx.globalAlpha = q.alpha == null ? 1 : q.alpha;
    ctx.strokeStyle = q.color || theme.muted; ctx.lineWidth = 1.5 * k; ctx.lineCap = "round";
    if (q.active) { ctx.setLineDash([2 * k, 5 * k]); ctx.lineDashOffset = -clock * 0.03 * k; }
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(cx0, y0, cx1, y1, x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    const a = x1 >= x0 ? 0 : Math.PI, L = 6 * k;
    ctx.fillStyle = q.color || theme.muted;
    ctx.beginPath(); ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - L * Math.cos(a - 0.5), y1 - L * Math.sin(a - 0.5));
    ctx.lineTo(x1 - L * Math.cos(a + 0.5), y1 - L * Math.sin(a + 0.5));
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // ——— a PushT-like scene: arena, goal outline, T block, agent ———
  const T_START = { x: 0.34, y: 0.64, a: 1.05 }, T_GOAL = { x: 0.6, y: 0.4, a: 0 };
  function tPose(q) {
    const e = easeInOut(clamp(q, 0, 1));
    return { x: lerp(T_START.x, T_GOAL.x, e), y: lerp(T_START.y, T_GOAL.y, e), a: lerp(T_START.a, T_GOAL.a, e) };
  }
  function tPath(ctx, x, y, s, pose) {
    ctx.save(); ctx.translate(x + pose.x * s, y + pose.y * s); ctx.rotate(pose.a);
    const bw = 0.36 * s, bh = 0.09 * s, sw = 0.09 * s, sh = 0.25 * s, top = -(bh + sh) / 2, r = 0.02 * s;
    ctx.beginPath();
    ctx.moveTo(-bw / 2 + r, top); ctx.arcTo(bw / 2, top, bw / 2, top + bh, r); ctx.arcTo(bw / 2, top + bh, sw / 2, top + bh, r);
    ctx.lineTo(sw / 2, top + bh); ctx.arcTo(sw / 2, top + bh + sh, -sw / 2, top + bh + sh, r);
    ctx.arcTo(-sw / 2, top + bh + sh, -sw / 2, top + bh, r); ctx.lineTo(-sw / 2, top + bh);
    ctx.arcTo(-bw / 2, top + bh, -bw / 2, top, r); ctx.arcTo(-bw / 2, top, bw / 2, top, r);
    ctx.closePath();
    ctx.restore();
  }
  function agentPos(q) {
    const pose = tPose(q), back = tPose(Math.max(0, q - 0.08));
    let dx = pose.x - back.x, dy = pose.y - back.y; const n = Math.hypot(dx, dy);
    if (q <= 0 || n < 1e-4) { dx = 0.7; dy = -0.7; } else { dx /= n; dy /= n; }
    return { x: pose.x - dx * 0.2, y: pose.y - dy * 0.2 };
  }
  function drawScene(ctx, x, y, s, q, k, o) {
    const opt = o || {};
    if (!opt.bare) {
      rrect(ctx, x, y, s, s, 10 * k); ctx.fillStyle = pkPanel(); ctx.fill();
    }
    tPath(ctx, x, y, s, T_GOAL);
    ctx.setLineDash([4 * k, 4 * k]); ctx.strokeStyle = pkCol.road(); ctx.lineWidth = 1.5 * k; ctx.stroke(); ctx.setLineDash([]);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.22)"; ctx.shadowBlur = 8 * k; ctx.shadowOffsetY = 2 * k;
    tPath(ctx, x, y, s, tPose(q)); ctx.fillStyle = pkCol.block(); ctx.fill();
    const a = agentPos(q);
    ctx.fillStyle = pkCol.car(); ctx.beginPath(); ctx.arc(x + a.x * s, y + a.y * s, 0.034 * s, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // ——— a 2-D "feature cloud": a curved band, coloured along its length ———
  function makeCloud(n, seed) {
    const r = rng(seed), pts = [];
    const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(TAU * r());
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), v = u * 2 - 1;
      pts.push({ u, x: v * 0.95 + gauss() * 0.04, y: 0.55 * v * v - 0.3 + gauss() * 0.06 + (u > 0.8 ? -1.25 * (u - 0.8) : 0) });
    }
    return pts;
  }
  const xf = (pt, ang, sc) => ({ x: sc * (pt.x * Math.cos(ang) - pt.y * Math.sin(ang)), y: sc * (pt.x * Math.sin(ang) + pt.y * Math.cos(ang)) });
  function drawRings(ctx, pts, cx, cy, R, k, alpha) {
    ctx.lineWidth = 1.5 * k;
    pts.forEach((p) => { ctx.strokeStyle = palAt(p.u, alpha); ctx.beginPath(); ctx.arc(cx + p.x * R, cy + p.y * R, 5.5 * k, 0, TAU); ctx.stroke(); });
  }
  function drawDots(ctx, pts, cx, cy, R, k, alpha) {
    pts.forEach((p) => { ctx.fillStyle = palAt(p.u, alpha); ctx.beginPath(); ctx.arc(cx + p.x * R, cy + p.y * R, 3.4 * k, 0, TAU); ctx.fill(); });
  }

  /* ——— Figure: the swap ——— */
  function pkSwapFigure(fig) {
    const cloud = makeCloud(26, 7);
    const D_ANG = 2.1, D_SC = 0.62;
    const r = rng(11);
    const jit = cloud.map(() => [(r() - 0.5) * 0.08, (r() - 0.5) * 0.08]);
    pkStepper(fig, (ctx, S) => {
      const { W, H, step, p, clock, narrow } = S, k = S.u * 1.15;
      const s = Math.min(H * 0.6, W * 0.3), sx = W * 0.04, sy = (H - s) / 2;
      const R = Math.min(H * 0.19, W * 0.12), rcx = W * 0.8, rcy = H * 0.3, dcy = H * 0.72;
      const mid = W * 0.47;

      const q = step === 2 ? fadeIn(p, 0.25, 1) : 0;
      drawScene(ctx, sx, sy, s, q, k);
      pkText(ctx, "observation", sx + 2 * k, sy - 13 * k, k);

      const enc = step === 0 ? fadeIn(p, 0, 0.25) : 1;
      pkFlow(ctx, sx + s + 6 * k, sy + s * 0.42, mid - 44 * k, rcy, k, clock, { alpha: 0.35 + 0.65 * enc, active: step === 0 });
      pkFlow(ctx, sx + s + 6 * k, sy + s * 0.58, mid - 38 * k, dcy, k, clock, { alpha: 0.35 + 0.65 * enc, active: step === 0 });
      pkPill(ctx, "DINOv2", mid, rcy, k, pkCol.sky());
      pkPill(ctx, "donor", mid, dcy, k, pkCol.car());

      const shown = step === 0 ? Math.round(fadeIn(p, 0.15, 0.8) * cloud.length) : cloud.length;
      const rec = cloud.slice(0, shown);
      drawRings(ctx, rec, rcx, rcy, R, k, 0.9);
      pkText(ctx, narrow ? "DINOv2 space" : "what DINO-WM was trained on", rcx, rcy - R - 10 * k, k, { align: "center" });

      const m = step === 1 ? easeInOut(seg(p, 0.15, 0.85)) : step === 2 ? 1 : 0;
      const ang = lerp(D_ANG, 0, m), sc = lerp(D_SC, 1, m), cy = lerp(dcy, rcy, m);
      const don = rec.map((pt, i) => { const b = xf(pt, ang, sc); return { u: pt.u, x: b.x + jit[i][0] * m, y: b.y + jit[i][1] * m }; });
      drawDots(ctx, don, rcx, cy, R, k, 1);
      pkFlow(ctx, mid + 34 * k, rcy, rcx - R * 1.15, rcy, k, clock, { alpha: 0.5, bend: 0 });
      pkFlow(ctx, mid + 30 * k, dcy, rcx - R * 1.15, dcy, k, clock, { alpha: 0.5 * (1 - m), bend: 0 });
      pkText(ctx, narrow ? "donor space" : "same frames, another model", rcx, dcy + R + 6 * k, k, { align: "center", alpha: 1 - m });

      // the map
      const mapA = step === 0 ? 0 : step === 1 ? fadeIn(p, 0, 0.15) : 1;
      if (mapA > 0) {
        const chipX = W * 0.63, chipY = H * 0.51;
        pkPill(ctx, "x ↦ sRx", chipX, chipY, k, pkCol.sign(), { solid: true, dark: true, alpha: mapA });
        if (step === 1) pkText(ctx, `R ${Math.round((ang * 180) / Math.PI)}° · s ${sc.toFixed(2)}`, chipX, chipY + 22 * k, k, { align: "center", alpha: mapA });
      }

      if (step === 2) {
        const wmA = fadeIn(p, 0, 0.2);
        const a = agentPos(q), ax = sx + a.x * s, ay = sy + a.y * s;
        // candidate action sequences fade as the plan is chosen
        const rr = rng(3);
        ctx.save(); ctx.lineWidth = 1.2 * k; ctx.lineCap = "round";
        for (let c = 0; c < 8; c++) {
          const ex = ax + (rr() - 0.3) * s * 0.5, ey = ay + (rr() - 0.75) * s * 0.5, bx = (rr() - 0.5) * s * 0.2;
          ctx.strokeStyle = theme.muted; ctx.globalAlpha = 0.4 * fadeIn(p, 0.05, 0.2) * (1 - fadeIn(p, 0.25, 0.45));
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo((ax + ex) / 2 + bx, (ay + ey) / 2, ex, ey); ctx.stroke();
        }
        ctx.restore();
        // the chosen plan: agent path to its final position, drawn ahead of the agent
        ctx.save(); ctx.strokeStyle = theme.accent; ctx.lineWidth = 2 * k; ctx.lineCap = "round"; ctx.setLineDash([1 * k, 5 * k]);
        ctx.globalAlpha = fadeIn(p, 0.15, 0.3) * (1 - fadeIn(p, 0.92, 1) * 0.6);
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const qq = lerp(q, 1, i / 24), g = agentPos(qq);
          i ? ctx.lineTo(sx + g.x * s, sy + g.y * s) : ctx.moveTo(sx + g.x * s, sy + g.y * s);
        }
        ctx.stroke(); ctx.restore();

        pkPill(ctx, narrow ? "DINO-WM" : "DINO-WM, frozen", rcx, H * 0.6, k, pkCol.sky(), { solid: true, alpha: wmA });
        // predicted features, one small token grid per step ahead
        const n = 5, cw = Math.min(W * 0.042, 26 * k), gap = 6 * k, x0 = rcx - (n * cw + (n - 1) * gap) / 2, y0 = H * 0.7;
        for (let i = 0; i < n; i++) {
          const on = fadeIn(p, 0.15 + i * 0.1, 0.3 + i * 0.1), rq = rng(40 + i), c = cw / 4;
          for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
            ctx.fillStyle = palAt(rq(), 0.8 * on);
            ctx.beginPath(); ctx.arc(x0 + i * (cw + gap) + (gx + 0.5) * c, y0 + (gy + 0.5) * c, c * 0.38 * (0.6 + 0.4 * on), 0, TAU); ctx.fill();
          }
        }
        pkText(ctx, narrow ? "k = 1 … 5" : "predicted features, k = 1 … 5", rcx, y0 + cw + 12 * k, k, { align: "center", alpha: fadeIn(p, 0.2, 0.4) });
      }
    });
  }

  /* ——— Figure: planning from glimpses ——— */
  function pkGlimpseFigure(fig) {
    const N = 14;
    const QUADS = [[0, 0], [1, 0], [0, 1], [1, 1]]; // Z-order, as in coarse-to-fine
    const box = (g) => (g <= 1 ? [0, 0, 1, 1] : [QUADS[g - 2][0] * 0.5, QUADS[g - 2][1] * 0.5, 0.5, 0.5]);
    // 128 px glimpses on a 224 px frame: 0.33 of the pixels after the whole-scene glimpse, 1.0 after the 4 quadrants
    const PIX = [0, 0.33, 0.5, 0.66, 0.83, 1];

    let sharp = null, blur = null, cacheKey = "", tokSharp = [], tokBlur = [];
    function build(s, k) {
      const key = `${Math.round(s)}|${isDark()}|${pkPanel()}`;
      if (key === cacheKey) return;
      cacheKey = key;
      const S = Math.max(8, Math.round(s));
      sharp = canvas(S, S);
      const c1 = sharp.getContext("2d");
      c1.fillStyle = pkPanel(); c1.fillRect(0, 0, S, S);
      drawScene(c1, 0, 0, S, 0, k, { bare: true });
      // the whole-scene glimpse: same scene, seen through a coarse sampling grid
      const tiny = canvas(16, 16), ct = tiny.getContext("2d");
      ct.imageSmoothingEnabled = true; ct.drawImage(sharp, 0, 0, 16, 16);
      blur = canvas(S, S);
      const c2 = blur.getContext("2d");
      c2.imageSmoothingEnabled = true; c2.imageSmoothingQuality = "high";
      c2.filter = `blur(${Math.max(1, S / 90)}px)`;
      c2.drawImage(tiny, 0, 0, S, S); c2.filter = "none";
      // tokens: how much of each class (floor, block, agent, goal) each 14 x 14 cell holds,
      // read from the sharp scene and from the coarse whole-scene glimpse
      const M = N * 8, cm = canvas(M, M), cc = cm.getContext("2d");
      cc.fillStyle = "#000"; cc.fillRect(0, 0, M, M);
      tPath(cc, 0, 0, M, T_GOAL); cc.fillStyle = "#f00"; cc.fill();
      tPath(cc, 0, 0, M, tPose(0)); cc.fillStyle = "#0f0"; cc.fill();
      const a0 = agentPos(0); cc.fillStyle = "#00f"; cc.beginPath(); cc.arc(a0.x * M, a0.y * M, 0.05 * M, 0, TAU); cc.fill();
      const read = (src, blurPx) => {
        const g = canvas(N, N), cg = g.getContext("2d");
        if (blurPx) {
          const t2 = canvas(M, M), c3 = t2.getContext("2d");
          const tiny2 = canvas(10, 10); tiny2.getContext("2d").drawImage(src, 0, 0, 10, 10);
          c3.imageSmoothingEnabled = true; c3.filter = `blur(${blurPx}px)`; c3.drawImage(tiny2, 0, 0, M, M);
          src = t2;
        }
        cg.imageSmoothingEnabled = true; cg.imageSmoothingQuality = "high"; cg.drawImage(src, 0, 0, N, N);
        const d = cg.getImageData(0, 0, N, N).data, out = [];
        for (let i = 0; i < N * N; i++) out.push([d[i * 4 + 1] / 255, d[i * 4 + 2] / 255, d[i * 4] / 255]); // block, agent, goal
        return out;
      };
      tokSharp = read(cm, 0); tokBlur = read(cm, M / 40);
    }
    const tokColor = (w) => {
      const cols = [[70, 70, 70], isDark() ? [91, 91, 255] : [0, 0, 142], isDark() ? [176, 112, 176] : [128, 64, 128]];
      const tot = w[0] + w[1] * 2.5 + w[2] * 0.8 + 1e-6, c = [0, 0, 0], ws = [w[0], w[1] * 2.5, w[2] * 0.8];
      if (isDark()) cols[0] = [163, 168, 176];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) c[j] += cols[i][j] * ws[i] / tot;
      return { c: [c[0] | 0, c[1] | 0, c[2] | 0], m: clamp(w[0] + w[1] * 2 + w[2] * 0.9, 0, 1) };
    };

    pkStepper(fig, (ctx, S) => {
      const { W, H, step, p, clock, narrow } = S, k = S.u * 1.15;
      const s = Math.min(H * 0.62, W * 0.34), sx = W * 0.04, sy = H * 0.13;
      const gs = Math.min(H * 0.5, W * 0.28), gx = W * 0.47, gy = sy + (s - gs) / 2;
      build(s, k);

      // continuous glimpse clock: tc in [0, 5]; glimpse g lands over [g-1, g)
      const tc = step === 2 ? 5 : seg(p, 0.02, 0.98) * 5;
      const reveal = (g) => smooth(clamp((tc - (g - 1) - 0.45) / 0.45, 0, 1)); // after the window arrives
      const taken = Math.min(5, Math.floor(tc + 0.55));

      // scene: unseen, then blurred everywhere, then sharp quadrant by quadrant
      const q = step === 2 ? fadeIn(p, 0.3, 1) : 0;
      ctx.save(); rrect(ctx, sx, sy, s, s, 10 * k); ctx.clip();
      ctx.fillStyle = pkPanel(); ctx.fillRect(sx, sy, s, s);
      if (step === 2) {
        drawScene(ctx, sx, sy, s, q, k, { bare: true });
      } else {
        ctx.globalAlpha = reveal(1); ctx.drawImage(blur, sx, sy, s, s);
        for (let g = 2; g <= 5; g++) {
          const a = reveal(g); if (!a) continue;
          const b = box(g);
          ctx.globalAlpha = a;
          ctx.drawImage(sharp, b[0] * sharp.width, b[1] * sharp.height, b[2] * sharp.width, b[3] * sharp.height, sx + b[0] * s, sy + b[1] * s, b[2] * s, b[3] * s);
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // the moving glimpse window: glides from the last box to the next
      if (step < 2 && tc > 0) {
        const g = Math.min(5, Math.floor(tc) + 1), f = easeInOut(clamp((tc - (g - 1)) / 0.45, 0, 1));
        const b0 = box(Math.max(1, g - 1)), b1 = box(g);
        const bx = sx + lerp(b0[0], b1[0], f) * s, by = sy + lerp(b0[1], b1[1], f) * s;
        const bw = lerp(b0[2], b1[2], f) * s, bh = lerp(b0[3], b1[3], f) * s, inset = 3 * k;
        ctx.save();
        ctx.shadowColor = "rgba(220,220,0,0.55)"; ctx.shadowBlur = 10 * k;
        rrect(ctx, bx + inset, by + inset, bw - 2 * inset, bh - 2 * inset, 8 * k);
        ctx.strokeStyle = pkCol.sign(); ctx.lineWidth = 2.5 * k; ctx.stroke();
        ctx.restore();
      }
      if (step === 2) {
        // the plan, drawn ahead of the agent
        ctx.save(); ctx.strokeStyle = theme.accent; ctx.lineWidth = 2 * k; ctx.lineCap = "round"; ctx.setLineDash([1 * k, 5 * k]);
        ctx.globalAlpha = fadeIn(p, 0.15, 0.3);
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) { const g = agentPos(lerp(q, 1, i / 24)); i ? ctx.lineTo(sx + g.x * s, sy + g.y * s) : ctx.moveTo(sx + g.x * s, sy + g.y * s); }
        ctx.stroke(); ctx.restore();
      }

      // header and pixels-seen bar, all left-aligned so nothing overlaps
      const tShown = step === 2 ? 5 : taken;
      pkText(ctx, step === 2 ? "planning from the canvas" : `glimpse ${tShown} of 5`, sx + 2 * k, sy - 13 * k, k, { color: theme.ink, weight: 600 });
      const barY = sy + s + 14 * k, ps = step === 2 ? 1 : PIX[taken];
      rrect(ctx, sx, barY, s, 5 * k, 2.5 * k); ctx.fillStyle = pkPanel(); ctx.fill();
      if (ps > 0) { rrect(ctx, sx, barY, s * ps, 5 * k, 2.5 * k); ctx.fillStyle = theme.accent; ctx.fill(); }
      pkText(ctx, `${narrow ? "pixels seen" : "pixels seen at full resolution"} · ${Math.round(ps * 100)}%`, sx + 2 * k, barY + 17 * k, k);

      // the canvas: one soft token per cell of the world model's 14 x 14 grid
      const gridA = step === 0 ? 0.3 : 1, cell = gs / N;
      ctx.save(); ctx.globalAlpha = gridA;
      rrect(ctx, gx - 6 * k, gy - 6 * k, gs + 12 * k, gs + 12 * k, 10 * k); ctx.fillStyle = pkPanel(); ctx.fill();
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const fx = (i + 0.5) / N, fy = (j + 0.5) / N;
        const coarse = step === 2 ? 1 : reveal(1);
        let fine = 0;
        for (let g = 2; g <= 5; g++) {
          const b = box(g);
          if (fx >= b[0] && fx < b[0] + b[2] && fy >= b[1] && fy < b[1] + b[3]) fine = step === 2 ? 1 : reveal(g);
        }
        const wb = tokBlur[j * N + i], ws = tokSharp[j * N + i];
        const w = [lerp(wb[0], ws[0], fine), lerp(wb[1], ws[1], fine), lerp(wb[2], ws[2], fine)];
        const tc2 = tokColor(w);
        const cxp = gx + (i + 0.5) * cell, cyp = gy + (j + 0.5) * cell;
        // empty slot
        ctx.globalAlpha = gridA * 0.9; ctx.fillStyle = theme.light;
        ctx.beginPath(); ctx.arc(cxp, cyp, cell * 0.12, 0, TAU); ctx.fill();
        if (coarse > 0 && tc2.m > 0.04) {
          const rad = cell * (0.16 + 0.3 * tc2.m) * (0.5 + 0.5 * coarse);
          ctx.globalAlpha = gridA * coarse * (0.35 + 0.65 * Math.max(fine, 0.35)) * Math.min(1, 0.3 + tc2.m);
          ctx.fillStyle = rgb(tc2.c);
          ctx.beginPath(); ctx.arc(cxp, cyp, rad, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
      pkText(ctx, narrow ? "canvas, 14 × 14" : "CanViT canvas, 14 × 14 tokens", gx - 4 * k, sy - 13 * k, k, { color: step === 0 ? theme.muted : theme.ink, weight: 600 });
      pkFlow(ctx, sx + s + 8 * k, sy + s / 2, gx - 12 * k, gy + gs / 2, k, clock, { alpha: step === 1 ? 1 : 0.4, active: step === 1, bend: 0 });

      // right: map the canvas, hand it to the world model, plan
      const rx = W * 0.87, on = step === 2 ? fadeIn(p, 0, 0.2) : 0;
      const y1 = H * 0.32, y2 = H * 0.5, y3 = H * 0.68;
      pkFlow(ctx, gx + gs + 10 * k, gy + gs / 2, rx - 40 * k, y1, k, clock, { alpha: 0.3 + 0.7 * on, active: step === 2 });
      pkPill(ctx, "map", rx, y1, k, pkCol.sign(), { solid: !!on, dark: true, alpha: 0.35 + 0.65 * on });
      pkPill(ctx, "DINO-WM", rx, y2, k, pkCol.sky(), { solid: !!on, alpha: 0.35 + 0.65 * on });
      pkPill(ctx, "plan", rx, y3, k, pkCol.road(), { solid: !!on, alpha: 0.35 + 0.65 * on });
      ctx.save(); ctx.globalAlpha = 0.3 + 0.7 * on; ctx.strokeStyle = theme.muted; ctx.lineWidth = 1.5 * k; ctx.lineCap = "round";
      [[y1, y2], [y2, y3]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(rx, a + 14 * k); ctx.lineTo(rx, b - 14 * k); ctx.stroke(); });
      ctx.restore();
    });
  }

  /* ——— Figure: why a rotation is not enough (floor, rotation, MLP) ——— */
  function pkFloorsFigure(fig) {
    const cloud = makeCloud(30, 21);
    const r = rng(5);
    // per-point local scramble: a fitted rotation keeps the cloud but swaps nearby states
    const loc = cloud.map(() => [(r() - 0.5), (r() - 0.5)]);
    const STATES = [
      { ang: 2.4, sc: 1, noise: 0.04 },   // random rotation (floor)
      { ang: 0, sc: 1, noise: 0.2 },      // fitted rotation: aligned overall, nearby states trade places
      { ang: 0, sc: 1, noise: 0.03 },     // small MLP: each state next to its own counterpart
    ];
    const TAGS = ["a random rotation (floor)", "rotation + scale, fitted", "small MLP, fitted on the task"];
    let prev = STATES[0], from = STATES[0], lastStep = 0;
    pkStepper(fig, (ctx, S) => {
      const { W, H, step, p, narrow } = S, k = S.u * 1.15;
      if (step !== lastStep) { from = prev; lastStep = step; }
      const e = easeInOut(seg(p, 0, 0.45)), to = STATES[step];
      const cur = { ang: lerp(from.ang, to.ang, e), sc: lerp(from.sc, to.sc, e), noise: lerp(from.noise, to.noise, e) };
      prev = cur;
      const cx = W * 0.5, cy = H * 0.52, R = Math.min(H * 0.36, W * 0.3);
      const mapped = cloud.map((pt, i) => {
        const b = xf(pt, cur.ang, cur.sc);
        return { u: pt.u, x: b.x + loc[i][0] * cur.noise * 2, y: b.y + loc[i][1] * cur.noise };
      });
      ctx.lineWidth = 1.2 * k; ctx.lineCap = "round";
      mapped.forEach((m, i) => {
        ctx.strokeStyle = palAt(m.u, 0.45);
        ctx.beginPath(); ctx.moveTo(cx + m.x * R, cy + m.y * R); ctx.lineTo(cx + cloud[i].x * R, cy + cloud[i].y * R); ctx.stroke();
      });
      drawRings(ctx, cloud, cx, cy, R, k, 0.9);
      drawDots(ctx, mapped, cx, cy, R, k, 1);
      const lx = W * 0.04, ly = H * 0.09;
      ctx.strokeStyle = palAt(0.3, 1); ctx.lineWidth = 1.5 * k; ctx.beginPath(); ctx.arc(lx + 5 * k, ly, 5.5 * k, 0, TAU); ctx.stroke();
      pkText(ctx, narrow ? "DINOv2 feature" : "DINOv2 feature of a frame", lx + 17 * k, ly, k);
      ctx.fillStyle = palAt(0.3, 1); ctx.beginPath(); ctx.arc(lx + 5 * k, ly + 20 * k, 3.4 * k, 0, TAU); ctx.fill();
      pkText(ctx, narrow ? "donor feature, mapped" : "donor feature of the same frame, mapped", lx + 17 * k, ly + 20 * k, k);
      const plans = ["0 / 20 plans", "2 / 50 plans", "40 / 50 plans"];
      pkText(ctx, plans[step], W * 0.96, ly, k, { align: "right", color: theme.ink, weight: 600, alpha: fadeIn(p, 0.35, 0.55) });
      pkPill(ctx, TAGS[step], W * 0.5, H * 0.92, k, step === 2 ? pkCol.sky() : pkCol.block(), { solid: step === 2 });
    });
  }

  /* ===================================================
     Runner: sizing, visibility, reduced motion, theme
     =================================================== */
  const runners = [];
  function mount(cv, inst) {
    let raf = 0, last = 0, visible = false, sized = false;
    const ctx = cv.getContext("2d");
    const running = () => visible && !REDUCED && !document.hidden;

    function frame(ts) {
      raf = 0;
      const dt = last ? Math.min(ts - last, 64) : 16;
      last = ts;
      if (sized) inst.draw(ts, dt);
      if (running()) raf = requestAnimationFrame(frame); else last = 0;
    }
    function request() { if (!raf) raf = requestAnimationFrame(frame); }

    const ro = new ResizeObserver(() => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d);
      if (!w || !h) return;
      if (w === cv.width && h === cv.height && sized) return;
      cv.width = w; cv.height = h; ctx.setTransform(1, 0, 0, 1, 0, 0);
      inst.resize(w, h, d); sized = true; request();
    });
    ro.observe(cv);

    new IntersectionObserver((es) => {
      es.forEach((e) => { visible = e.isIntersecting; if (visible) request(); });
    }, { rootMargin: "100px" }).observe(cv);

    const r = { request };
    runners.push(r);
    return r;
  }

  document.addEventListener("visibilitychange", () => runners.forEach((r) => r.request()));
  new MutationObserver(() => { readTheme(); runners.forEach((r) => r.request()); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const KINDS = { labelmap: labelmapFigure, glimpse: glimpseFigure, heston: hestonFigure, gesture: gestureFigure,
    pkswap: pkSwapFigure, pkglimpse: pkGlimpseFigure, pkfloors: pkFloorsFigure };
  document.querySelectorAll("[data-figure]").forEach((fig) => {
    const k = KINDS[fig.dataset.figure];
    if (k) k(fig);
  });
})();
