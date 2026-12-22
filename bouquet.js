(() => {
  "use strict";

  const TAU = Math.PI * 2;
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));

  // Material IDs & repeating mosaic tokens
  const ROSE_M = 0;
  const LEAF_M = 1;
  const PAPER_M = 2;
  const RIBBON_M = 3;
  const MORPHO_M = 4;
  const BABY_M = 5;

  const MAT_TOKENS = [
    "rose{}",
    "leaf()",
    "paper[]-",
    "ribbon[]",
    "morpho[]",
    "bloom*",
  ];

  // Rich crimson/scarlet red rose palette + luxury wrap & accents (0..1 RGB)
  const rgb = (r, g, b) => [r / 255, g / 255, b / 255];
  const ROSE_CORE_DARK = rgb(24, 1, 5);
  const ROSE_DARK = rgb(102, 4, 14);
  const ROSE_MID = rgb(196, 10, 28);
  const ROSE_LIGHT = rgb(244, 28, 48);
  const ROSE_RIM = rgb(255, 108, 124);

  const LEAF_DARK = rgb(8, 34, 14);
  const LEAF_MID = rgb(28, 92, 36);
  const LEAF_LIGHT = rgb(84, 162, 72);

  const PAPER_DARK = rgb(5, 5, 7);
  const PAPER_MID = rgb(22, 22, 25);
  const PAPER_LIGHT = rgb(66, 66, 72);
  const PAPER_INNER = rgb(118, 118, 124);

  const RIBBON_DARK = rgb(8, 8, 10);
  const RIBBON_MID = rgb(38, 38, 42);
  const RIBBON_LIGHT = rgb(112, 112, 118);

  const BABY_CENTER = rgb(255, 230, 175);
  const BABY_PETAL = rgb(255, 248, 250);

  const DOME_CENTER = [0, 0.28, 0];
  const ROSE_SIZE = 0.96;
  const CYCLE_DURATION = 15.0;

  let seed = 133791;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function mix3(a, b, t) {
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
  }

  function interpStops(q, stops, vals) {
    if (q <= stops[0]) return vals[0];
    const last = stops.length - 1;
    if (q >= stops[last]) return vals[last];
    for (let i = 0; i < last; i++) {
      if (q <= stops[i + 1]) {
        const t = (q - stops[i]) / (stops[i + 1] - stops[i]);
        return vals[i] + (vals[i + 1] - vals[i]) * t;
      }
    }
    return vals[last];
  }

  function spreadOrder(r, c) {
    const v = Math.sin(c * 12.9898 + r * 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  function norm3(x, y, z) {
    const len = Math.hypot(x, y, z) || 1;
    return [x / len, y / len, z / len];
  }

  function flowerFrame(axis, spin) {
    const up = norm3(axis[0], axis[1], axis[2]);
    const ref = Math.abs(up[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
    const rx = ref[1] * up[2] - ref[2] * up[1];
    const ry = ref[2] * up[0] - ref[0] * up[2];
    const rz = ref[0] * up[1] - ref[1] * up[0];
    const right = norm3(rx, ry, rz);
    const fwd = [
      up[1] * right[2] - up[2] * right[1],
      up[2] * right[0] - up[0] * right[2],
      up[0] * right[1] - up[1] * right[0],
    ];
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    const rRot = [
      right[0] * cs + fwd[0] * sn,
      right[1] * cs + fwd[1] * sn,
      right[2] * cs + fwd[2] * sn,
    ];
    const fRot = [
      -right[0] * sn + fwd[0] * cs,
      -right[1] * sn + fwd[1] * cs,
      -right[2] * sn + fwd[2] * cs,
    ];
    return [rRot, up, fRot];
  }

  class PointCloudBuilder {
    constructor() {
      this.pos = [];
      this.nrm = [];
      this.col = [];
      this.mat = [];
      this.t0 = [];
      this.scatter = [];
      this.swayAmp = [];
      this.swayPhase = [];
    }

    addPoint(px, py, pz, nx, ny, nz, cr, cg, cb, mat, ord, tStart, tSpan) {
      this.pos.push(px, py, pz);
      this.nrm.push(nx, ny, nz);
      this.col.push(cr, cg, cb);
      this.mat.push(mat);
      this.t0.push(tStart + ord * tSpan);

      // Gentle wind sway: stronger higher up, zero at the waist/stem.
      let sAmp = 0;
      if (mat === ROSE_M) sAmp = 0.038;
      else if (mat === LEAF_M) sAmp = 0.062;
      else if (mat === BABY_M) sAmp = 0.072;
      else if (mat === RIBBON_M) sAmp = 0.022;
      const hf = clamp((py + 3.3) / 3.8, 0, 1.2);
      this.swayAmp.push(sAmp * hf);
      this.swayPhase.push((((px * 1.7 + py * 1.1 + pz * 1.3) % TAU) + TAU) % TAU / TAU);

      const ang = rand() * TAU;
      const rad = 1.6 + rand() * 3.8;
      this.scatter.push(
        -3.8 + Math.cos(ang) * rad * 0.7,
        -1.5 + rand() * 4.4,
        Math.sin(ang) * rad * 0.7
      );
    }

    addGrid(rows, cols, gridPos, gridCol, mat, revealGrid, tStart, tSpan, maskFn) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (maskFn && !maskFn(r, c)) continue;
          const idx = (r * cols + c) * 3;
          const px = gridPos[idx], py = gridPos[idx + 1], pz = gridPos[idx + 2];

          const c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1);
          const r0 = Math.max(0, r - 1), r1 = Math.min(rows - 1, r + 1);
          const iu0 = (r * cols + c0) * 3, iu1 = (r * cols + c1) * 3;
          const iv0 = (r0 * cols + c) * 3, iv1 = (r1 * cols + c) * 3;
          const ux = gridPos[iu1] - gridPos[iu0];
          const uy = gridPos[iu1 + 1] - gridPos[iu0 + 1];
          const uz = gridPos[iu1 + 2] - gridPos[iu0 + 2];
          const vx = gridPos[iv1] - gridPos[iv0];
          const vy = gridPos[iv1 + 1] - gridPos[iv0 + 1];
          const vz = gridPos[iv1 + 2] - gridPos[iv0 + 2];
          const nx = uy * vz - uz * vy;
          const ny = uz * vx - ux * vz;
          const nz = ux * vy - uy * vx;
          const nlen = Math.hypot(nx, ny, nz) || 1;

          const ord = revealGrid ? revealGrid[r * cols + c] : spreadOrder(r, c);
          this.addPoint(
            px, py, pz,
            nx / nlen, ny / nlen, nz / nlen,
            gridCol[idx], gridCol[idx + 1], gridCol[idx + 2],
            mat, ord, tStart, tSpan
          );
        }
      }
    }

    finalize() {
      const swayIdx = new Uint16Array(this.swayPhase.length);
      for (let i = 0; i < swayIdx.length; i++) {
        swayIdx[i] = Math.round(this.swayPhase[i] * 1023) & 1023;
      }
      return {
        count: this.mat.length,
        pos: new Float32Array(this.pos),
        nrm: new Float32Array(this.nrm),
        col: new Float32Array(this.col),
        mat: new Uint8Array(this.mat),
        t0: new Float32Array(this.t0),
        scatter: new Float32Array(this.scatter),
        swayAmp: new Float32Array(this.swayAmp),
        swayIdx,
      };
    }
  }

  // Two-layer pleated atelier wrapping paper with black inner collar & folds
  function buildPaper(pts, spacing = 0.032) {
    const stops = [0.0, 0.16, 0.27, 0.42, 0.72, 0.88, 1.0];
    const radii = [1.14, 0.70, 0.42, 0.64, 2.08, 2.66, 2.90];
    const heights = [-4.85, -4.12, -3.65, -2.12, -0.78, -0.02, 0.48];
    const layers = [[5, 0.2, 0.0], [6, 0.75, 0.10]];

    for (let layer = 0; layer < layers.length; layer++) {
      const [corners, turn, gap] = layers[layer];
      const na = Math.floor((TAU * 2.5) / spacing);
      const ns = Math.floor(6.4 / spacing);
      const gPos = new Float32Array(ns * na * 3);
      const gCol = new Float32Array(ns * na * 3);
      const gRev = new Float32Array(ns * na);
      const gKeep = new Uint8Array(ns * na);

      for (let si = 0; si < ns; si++) {
        const s = si / (ns - 1);
        for (let ai = 0; ai < na; ai++) {
          const a = (ai / na) * TAU;
          const frac = ((a / TAU) * corners + turn) % 1.0;
          const wedge = Math.abs((frac < 0 ? frac + 1 : frac) * 2 - 1);
          const q = s * (0.84 + (0.25 - 0.05 * layer) * Math.pow(wedge, 1.2));
          const fold = Math.sin(a * corners * 3 + 1.4 * layer) + 0.5 * Math.sin(a * corners * 5 + 2.0);

          let r = interpStops(q, stops, radii) + gap * smoothstep(0.2, 0.8, q);
          r *= 1 + 0.052 * fold * smoothstep(0.02, 0.35, q) * (1 - 0.45 * q) + 0.055 * fold * smoothstep(0.12, 0.0, q);
          const frontDip = (0.58 * Math.cos(a) - 0.24) * smoothstep(0.45, 1.0, q);
          const y = interpStops(q, stops, heights) - 0.12 * layer * smoothstep(0.3, 0.9, q) - frontDip;

          const idx3 = (si * na + ai) * 3;
          gPos[idx3] = r * Math.sin(a);
          gPos[idx3 + 1] = y;
          gPos[idx3 + 2] = r * Math.cos(a);

          const crease = Math.exp(-Math.pow((q - 0.27) / 0.055, 2));
          const tone = clamp(0.50 + 0.18 * fold + 0.32 * smoothstep(0.35, 1.0, s) - 0.48 * crease, 0, 1);
          let c = layer === 0
            ? mix3(PAPER_MID, PAPER_INNER, smoothstep(0.55, 0.98, s) * 0.82)
            : mix3(PAPER_DARK, PAPER_MID, tone);
          c = mix3(c, PAPER_LIGHT, tone * 0.45);
          c = mix3(c, PAPER_INNER, 0.88 * smoothstep(0.96, 0.995, s));

          gCol[idx3] = c[0];
          gCol[idx3 + 1] = c[1];
          gCol[idx3 + 2] = c[2];

          const ord = spreadOrder(si, ai);
          gRev[si * na + ai] = clamp(0.12 + 0.55 * s + 0.33 * ord, 0, 1);
          gKeep[si * na + ai] = ((ord * 7.0) % 1.0) < Math.max(0.45, (2.4 * r) / 2.9) ? 1 : 0;
        }
      }
      pts.addGrid(ns, na, gPos, gCol, PAPER_M, gRev, 0.32, 1.45, (r, c) => gKeep[r * na + c] === 1);
    }
  }

  // Sculpted satin crimson-pearl ribbon bow + knot + flowing asymmetric tails
  function buildRibbon(pts, spacing = 0.028) {
    const yWaist = -3.65;
    const rWaist = 0.46;

    // 1. Cinched waist band
    const na = Math.floor((TAU * 0.55) / spacing);
    const nv = 9;
    const bPos = new Float32Array(nv * na * 3);
    const bCol = new Float32Array(nv * na * 3);
    for (let vi = 0; vi < nv; vi++) {
      const v = -0.16 + (0.32 * vi) / (nv - 1);
      const r = rWaist + 0.03 * Math.cos(v * 10);
      for (let ai = 0; ai < na; ai++) {
        const a = (ai / na) * TAU;
        const idx = (vi * na + ai) * 3;
        bPos[idx] = r * Math.sin(a);
        bPos[idx + 1] = yWaist + v;
        bPos[idx + 2] = r * Math.cos(a);
        const tone = clamp(0.5 + 0.38 * Math.cos(v * 10) + 0.14 * Math.sin(a * 2), 0, 1);
        const c = mix3(RIBBON_DARK, RIBBON_LIGHT, tone * 0.85);
        bCol[idx] = c[0];
        bCol[idx + 1] = c[1];
        bCol[idx + 2] = c[2];
      }
    }
    pts.addGrid(nv, na, bPos, bCol, RIBBON_M, null, 0.82, 1.05, null);

    // 2. Center knot
    const nku = 10, nkv = 10;
    const kPos = new Float32Array(nkv * nku * 3);
    const kCol = new Float32Array(nkv * nku * 3);
    for (let vi = 0; vi < nkv; vi++) {
      const v = -1 + (2 * vi) / (nkv - 1);
      for (let ui = 0; ui < nku; ui++) {
        const u = -1 + (2 * ui) / (nku - 1);
        const idx = (vi * nku + ui) * 3;
        const bulge = Math.sqrt(Math.max(0, 1 - 0.55 * u * u - 0.55 * v * v));
        kPos[idx] = u * 0.16;
        kPos[idx + 1] = yWaist + v * 0.15;
        kPos[idx + 2] = rWaist + 0.05 + bulge * 0.14;
        const c = mix3(RIBBON_MID, RIBBON_LIGHT, bulge * 0.78);
        kCol[idx] = c[0];
        kCol[idx + 1] = c[1];
        kCol[idx + 2] = c[2];
      }
    }
    pts.addGrid(nkv, nku, kPos, kCol, RIBBON_M, null, 0.88, 1.05, null);

    // 3. Curved 3D double bow loops
    for (const side of [-1, 1]) {
      const nt = 48, nw = 10;
      const lPos = new Float32Array(nw * nt * 3);
      const lCol = new Float32Array(nw * nt * 3);
      for (let wi = 0; wi < nw; wi++) {
        const wRib = -1 + (2 * wi) / (nw - 1);
        for (let ti = 0; ti < nt; ti++) {
          const t = (ti / (nt - 1)) * TAU;
          const idx = (wi * nt + ti) * 3;
          const lobe = 0.5 - 0.5 * Math.cos(t);
          lPos[idx] = side * (0.14 + 0.58 * lobe);
          lPos[idx + 1] = yWaist + 0.05 + 0.28 * Math.sin(t) * (0.55 + 0.45 * lobe) + 0.11 * wRib * (0.65 + 0.35 * lobe);
          lPos[idx + 2] = rWaist + 0.08 + 0.22 * Math.sin(t * 0.5) * lobe;
          const sheen = clamp(0.35 + 0.45 * (1 - Math.abs(wRib)) + 0.25 * Math.sin(t * 0.5), 0, 1);
          const c = mix3(RIBBON_DARK, RIBBON_LIGHT, sheen);
          lCol[idx] = c[0];
          lCol[idx + 1] = c[1];
          lCol[idx + 2] = c[2];
        }
      }
      pts.addGrid(nw, nt, lPos, lCol, RIBBON_M, null, 0.92, 1.10, null);
    }

    // 4. Two flowing wavy ribbon tails
    for (const [side, angOut, len] of [[-1, 0.38, 1.18], [1, 0.28, 1.04]]) {
      const ns = 30, nu = 8;
      const tPos = new Float32Array(ns * nu * 3);
      const tCol = new Float32Array(ns * nu * 3);
      for (let si = 0; si < ns; si++) {
        const s = si / (ns - 1);
        for (let ui = 0; ui < nu; ui++) {
          const u = -1 + (2 * ui) / (nu - 1);
          const idx = (si * nu + ui) * 3;
          // Swallow-tail notch at bottom tip
          const notch = s > 0.88 ? (1 - Math.abs(u)) * 0.12 : 0;
          tPos[idx] = side * (0.09 + angOut * s + 0.10 * Math.sin(s * 3.8)) + 0.10 * u * (1 + 0.2 * s);
          tPos[idx + 1] = yWaist - 0.08 - len * s + notch;
          tPos[idx + 2] = rWaist + 0.09 + 0.08 * Math.sin(s * 4.5) + 0.025 * u;
          const sheen = clamp(0.32 + 0.48 * (1 - Math.abs(u)) + 0.20 * Math.cos(s * 4.5), 0, 1);
          const c = mix3(RIBBON_DARK, RIBBON_LIGHT, sheen);
          tCol[idx] = c[0];
          tCol[idx + 1] = c[1];
          tCol[idx + 2] = c[2];
        }
      }
      pts.addGrid(ns, nu, tPos, tCol, RIBBON_M, null, 1.02, 1.10, null);
    }
  }

  // Deeply sculpted crimson/scarlet 3D Rose with petal curl & high-contrast inner spiral
  function buildRose(pts, axis, sizeScale, spin, spacing, tStart, domeBoost = 0.0) {
    const [f0, f1, f2] = flowerFrame(axis, spin);
    const roseR = ROSE_SIZE * sizeScale;
    const axN = norm3(axis[0], axis[1], axis[2]);
    const distFromCenter = 1.66 + 0.14 * sizeScale + domeBoost;
    const ox = DOME_CENTER[0] + axN[0] * distFromCenter;
    const oy = DOME_CENTER[1] + axN[1] * distFromCenter;
    const oz = DOME_CENTER[2] + axN[2] * distFromCenter;
    const petals = 24;

    for (let k = 0; k < petals; k++) {
      const q = k / (petals - 1);
      const reach = roseR * (0.68 + 0.50 * q);
      const span = 1.50 - 0.58 * q;
      const ns = Math.max(8, Math.floor((0.98 * reach) / spacing));
      const nu = Math.max(8, Math.floor((2.25 * span * roseR * (0.26 + 0.74 * q)) / spacing));

      const lean = ((5 + 68 * Math.pow(q, 1.12)) * Math.PI) / 180;
      const sinLean = Math.sin(lean);
      const cosLean = Math.cos(lean);

      const gPos = new Float32Array(ns * nu * 3);
      const gCol = new Float32Array(ns * nu * 3);
      const gRev = new Float32Array(ns * nu);

      for (let si = 0; si < ns; si++) {
        const s = 0.16 + (0.84 * si) / (ns - 1);
        const curl = 0.65 * q * smoothstep(0.52, 1.0, s);
        const sSh = smoothstep(0.16, 0.90, s);
        const sRim = smoothstep(0.84, 1.0, s);
        const ao = 1 - 0.52 * smoothstep(0.52, 0.08, s) * (1 - 0.35 * q);

        for (let ui = 0; ui < nu; ui++) {
          const u = -1 + (2 * ui) / (nu - 1);
          const edge = 1 - 0.24 * Math.pow(Math.abs(u), 2.3);
          let radius = 0.025 + 0.105 * q + reach * s * edge * sinLean * (0.76 + 0.16 * curl);
          radius += 0.032 * u * (1 - 0.38 * q);
          // Slight organic ruffle along upper outer petal margins
          const ruffle = 0.028 * q * smoothstep(0.6, 1.0, s) * Math.sin(u * 3.5 + k * 1.7);
          const height = reach * s * edge * cosLean * (1 - 0.10 * q) - 0.11 * curl + 0.06 * (1 - q) + ruffle;

          const angle = GOLDEN * k + u * span;
          const lx = radius * Math.cos(angle);
          const ly = height;
          const lz = radius * Math.sin(angle);

          const idx = (si * nu + ui) * 3;
          gPos[idx] = ox + lx * f0[0] + ly * f1[0] + lz * f2[0];
          gPos[idx + 1] = oy + lx * f0[1] + ly * f1[1] + lz * f2[1];
          gPos[idx + 2] = oz + lx * f0[2] + ly * f1[2] + lz * f2[2];

          // Rich velvet crimson gradient + luminous scarlet-coral catchlight on curled tip
          const velvet = clamp(sSh * (0.28 + 0.72 * q) + 0.08 * Math.sin(k * 2.1), 0, 1);
          let col = mix3(ROSE_CORE_DARK, ROSE_DARK, smoothstep(0.0, 0.32, velvet));
          col = mix3(col, ROSE_MID, smoothstep(0.25, 0.68, velvet));
          col = mix3(col, ROSE_LIGHT, smoothstep(0.62, 1.0, velvet));

          const rim = sRim * (0.38 + 0.62 * q) * (1 - 0.35 * Math.abs(u));
          col = mix3(col, ROSE_RIM, clamp(rim * 0.85, 0, 1));
          gCol[idx] = col[0] * ao;
          gCol[idx + 1] = col[1] * ao;
          gCol[idx + 2] = col[2] * ao;

          gRev[si * nu + ui] = clamp(0.32 * q + 0.68 * spreadOrder(si, ui), 0, 1);
        }
      }
      pts.addGrid(ns, nu, gPos, gCol, ROSE_M, gRev, tStart, 1.60, null);
    }
  }

  // Delicate white Baby's Breath (Gypsophila) filler sprigs tucked neatly between red roses
  function buildBabysBreathCluster(pts, anchor, axis, tStart) {
    const [f0, f1, f2] = flowerFrame(axis, rand() * TAU);
    // A tidy spray: tiny flowers sit in ordered rings on a short stem tip,
    // so each cluster reads as one clean puff instead of loose scattered dots.
    const rings = [
      { r: 0.000, n: 1, h: 0.190, off: 0.00 },
      { r: 0.095, n: 5, h: 0.140, off: 0.25 },
      { r: 0.160, n: 7, h: 0.075, off: 0.70 },
    ];
    for (let ri = 0; ri < rings.length; ri++) {
      const ring = rings[ri];
      for (let j = 0; j < ring.n; j++) {
        const a = ring.off + (j / ring.n) * TAU;
        // Slight, even variation only; no wild random offsets.
        const rr = ring.r + (ring.r > 0 ? 0.008 * Math.sin(j * 2.3 + ri) : 0);
        const aa = a + 0.06 * Math.sin(j * 1.7 + ri * 0.9);
        const lx = Math.cos(aa) * rr;
        const ly = ring.h + 0.012 * Math.sin(j * 1.9 + ri);
        const lz = Math.sin(aa) * rr;

        const bx = anchor[0] + lx * f0[0] + ly * f1[0] + lz * f2[0];
        const by = anchor[1] + lx * f0[1] + ly * f1[1] + lz * f2[1];
        const bz = anchor[2] + lx * f0[2] + ly * f1[2] + lz * f2[2];

        // Tiny flower head: warm center + 6 small white petals
        pts.addPoint(bx, by, bz, axis[0], axis[1], axis[2], BABY_CENTER[0], BABY_CENTER[1], BABY_CENTER[2], BABY_M, rand(), tStart, 1.2);
        for (let p = 0; p < 6; p++) {
          const pa = (p / 6) * TAU;
          const pr = 0.038;
          const px = bx + (Math.cos(pa) * f0[0] + Math.sin(pa) * f2[0]) * pr;
          const py = by + (Math.cos(pa) * f0[1] + Math.sin(pa) * f2[1]) * pr;
          const pz = bz + (Math.cos(pa) * f0[2] + Math.sin(pa) * f2[2]) * pr;
          pts.addPoint(px, py, pz, axis[0], axis[1], axis[2], BABY_PETAL[0], BABY_PETAL[1], BABY_PETAL[2], BABY_M, rand(), tStart, 1.2);
        }
      }
    }
  }

  function buildLeaf(pts, origin, axis, spin, length = 1.22, width = 0.48, spacing = 0.032, tStart = 1.15) {
    const [f0, f1, f2] = flowerFrame(axis, spin);
    const ns = Math.max(9, Math.floor(length / spacing));
    const nu = Math.max(8, Math.floor((width * 2) / spacing));
    const gPos = new Float32Array(ns * nu * 3);
    const gCol = new Float32Array(ns * nu * 3);

    for (let si = 0; si < ns; si++) {
      const s = si / (ns - 1);
      const profile = Math.sin(Math.PI * Math.pow(s, 0.72)) * (1 - 0.14 * s);
      const lz = s * length;
      for (let ui = 0; ui < nu; ui++) {
        const u = -1 + (2 * ui) / (nu - 1);
        const serrate = 1 + (Math.abs(u) > 0.58 ? 0.10 * Math.sin(s * 26) : 0);
        const lx = u * width * profile * serrate;
        const ly = 0.18 * Math.sin(s * Math.PI) - 0.14 * s * s - 0.09 * u * u * profile;

        const idx = (si * nu + ui) * 3;
        gPos[idx] = origin[0] + lx * f0[0] + ly * f1[0] + lz * f2[0];
        gPos[idx + 1] = origin[1] + lx * f0[1] + ly * f1[1] + lz * f2[1];
        gPos[idx + 2] = origin[2] + lx * f0[2] + ly * f1[2] + lz * f2[2];

        const vein = Math.exp(-Math.pow(u / 0.12, 2)) * 0.48 * (1 - s * 0.35);
        const sideVein = Math.max(0, Math.sin((s * 14 - Math.abs(u) * 6) * Math.PI)) * 0.14 * (1 - Math.abs(u));
        const tone = clamp(0.25 + 0.42 * s + vein + sideVein, 0, 1);
        let col = mix3(LEAF_DARK, LEAF_MID, smoothstep(0.0, 0.55, tone));
        col = mix3(col, LEAF_LIGHT, smoothstep(0.45, 1.0, tone));
        gCol[idx] = col[0];
        gCol[idx + 1] = col[1];
        gCol[idx + 2] = col[2];
      }
    }
    pts.addGrid(ns, nu, gPos, gCol, LEAF_M, null, tStart, 1.35, null);
  }

  // Touch phones & tablets share a slower CPU than laptops, so they get a coarser
  // point cloud (about 33k points) while desktop keeps the full cloud.
  function isMobileDevice() {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      if (window.matchMedia("(pointer: coarse)").matches) return true;
    }
    if (typeof navigator === "undefined") return false;
    const w = (window && window.innerWidth) || 1280;
    const h = (window && window.innerHeight) || 800;
    const touchPoints = navigator.maxTouchPoints || 0;
    if (touchPoints > 0 && Math.min(w, h) < 900) return true;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  }

  // Pick point spacing from screen size: full detail on desktop, coarser on phones
  // so the per-frame loop stays small.
  function qualitySpacing() {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 800;
    if (isMobileDevice()) return 0.13;
    const factor = clamp(Math.sqrt((w * h) / (1920 * 1080)), 0.40, 1);
    return 0.032 / factor;
  }

  function buildBouquetCloud() {
    const pts = new PointCloudBuilder();
    const sp = qualitySpacing();
    buildPaper(pts, sp);
    buildRibbon(pts, sp * 0.875);

    // 15 blooming red roses with natural height offsets for sculptural 3D depth
    const roseSpecs = [
      // Center hero rose
      [[0.00, 0.90, 0.44], 1.12, 0.30, 1.40, 0.22],
      // Inner ring (5 lush roses)
      [[0.48, 0.80, 0.40], 0.98, 1.10, 1.50, 0.12],
      [[-0.48, 0.80, 0.40], 0.98, 2.20, 1.52, 0.14],
      [[0.36, 0.52, 0.78], 1.02, 0.80, 1.46, 0.10],
      [[-0.36, 0.52, 0.78], 1.02, 1.90, 1.48, 0.10],
      [[0.00, 0.99, -0.18], 0.94, 2.70, 1.60, 0.18],
      // Outer ring (9 rich roses)
      [[0.80, 0.48, 0.38], 0.88, 0.40, 1.64, 0.02],
      [[-0.80, 0.48, 0.38], 0.88, 1.50, 1.66, 0.02],
      [[0.00, 0.28, 0.96], 0.96, 2.10, 1.54, 0.08],
      [[0.66, 0.32, 0.68], 0.86, 2.90, 1.68, 0.02],
      [[-0.66, 0.32, 0.68], 0.86, 0.90, 1.70, 0.02],
      [[0.52, 0.78, -0.36], 0.85, 1.40, 1.72, 0.08],
      [[-0.52, 0.78, -0.36], 0.85, 2.40, 1.74, 0.08],
      [[0.26, 0.82, -0.52], 0.82, 0.60, 1.76, 0.05],
      [[-0.26, 0.82, -0.52], 0.82, 1.80, 1.78, 0.05],
    ];
    for (const [ax, sc, spin, ts, boost] of roseSpecs) {
      buildRose(pts, ax, sc, spin, sp, ts, boost);
    }

    // Baby's Breath white sprigs tucked neatly into gaps between roses
    const babySpecs = [
      [0.24, 0.72, 0.66], [-0.24, 0.72, 0.66],
      [0.62, 0.60, 0.56], [-0.62, 0.60, 0.56],
      [0.00, 0.62, 0.82], [0.34, 0.92, 0.14],
      [-0.34, 0.92, 0.14], [0.56, 0.44, 0.78],
      [-0.56, 0.44, 0.78], [0.18, 0.40, 0.90],
      [-0.18, 0.40, 0.90],
    ];
    for (const bax of babySpecs) {
      const ax = norm3(bax[0], bax[1], bax[2]);
      const anchor = [
        DOME_CENTER[0] + ax[0] * 2.72,
        DOME_CENTER[1] + ax[1] * 2.72,
        DOME_CENTER[2] + ax[2] * 2.72,
      ];
      buildBabysBreathCluster(pts, anchor, ax, 1.85);
    }

    // Lush serrated rose-leaf collar framing the dome above the inner blush paper
    const numLeaves = 18;
    for (let i = 0; i < numLeaves; i++) {
      const ang = (i / numLeaves) * TAU + 0.15;
      const ax = norm3(Math.sin(ang) * 0.90, 0.34, Math.cos(ang) * 0.90);
      const origin = [
        DOME_CENTER[0] + ax[0] * 1.72,
        DOME_CENTER[1] + ax[1] * 1.72,
        DOME_CENTER[2] + ax[2] * 1.72,
      ];
      const leafDir = norm3(Math.sin(ang) * 0.96, 0.08 + 0.08 * (i % 2), Math.cos(ang) * 0.96);
      buildLeaf(pts, origin, leafDir, ang, 1.24, 0.48, sp, 1.15);
    }

    return pts.finalize();
  }

  // Anatomical Blue Morpho butterfly: sculpted wings, flexible stroke, natural flight
  class MorphoButterfly {
    constructor(opts = {}) {
      // Local frame: +y = forward (head), +x = lateral (wing span), +z = dorsal (up)
      this.opts = opts || {};
      const sizeMul = this.opts.size || 1;
      const detail = this.opts.detail || 1;
      this.scale = 0.80 * sizeMul;
      this.wingLocal = []; // [wx, wy, wz, wingId, span01]
      this.wingCol = [];
      const pal = this.opts.palette || {};
      const cyan = pal.cyan || rgb(150, 236, 255);
      const skyBlue = pal.skyBlue || rgb(44, 156, 250);
      const cobalt = pal.cobalt || rgb(22, 84, 220);
      const deepBlue = pal.deepBlue || rgb(10, 34, 138);
      const border = pal.border || rgb(14, 10, 16);
      const spotWhite = pal.spot || rgb(244, 250, 255);
      const antTip = pal.antTip || rgb(150, 190, 235);
      const dustCol = pal.dust || rgb(125, 228, 255);
      this.dustCol = dustCol;
      const scale = this.scale;

      const wingColor = (u, v, marginU) => {
        if (
          u > marginU - 0.055 && u < marginU - 0.004 &&
          Math.abs(Math.sin(v * Math.PI * 5.5 + (marginU > 0.8 ? 0.3 : 0.9))) > 0.80
        ) {
          return spotWhite;
        }
        const outer = smoothstep(marginU - 0.10, marginU + 0.01, u);
        const chordEdge = Math.max(smoothstep(0.05, 0.0, v), smoothstep(0.95, 1.0, v));
        const root = smoothstep(0.08, 0.0, u);
        const t = smoothstep(0.04, marginU, u);
        let c = mix3(cyan, skyBlue, smoothstep(0.0, 0.42, t));
        c = mix3(c, cobalt, smoothstep(0.34, 0.72, t));
        c = mix3(c, deepBlue, smoothstep(0.68, 0.93, t));
        const vein = Math.pow(Math.abs(Math.sin(v * Math.PI * 5.0 + 0.35 * u)), 22) * 0.34;
        c = mix3(c, border, vein);
        return mix3(c, border, clamp(Math.max(outer, chordEdge * 0.9, root), 0, 1));
      };

      const addWing = (cfg) => {
        const nu = Math.max(12, Math.round(cfg.nu * detail));
        const nv = Math.max(10, Math.round(cfg.nv * detail));
        const { xRoot, xTip, yRootF, yRootB, yTip, Af, Ab, pF, pB, wingId, marginU, camber } = cfg;
        for (let ui = 0; ui < nu; ui++) {
          const u = ui / (nu - 1);
          const sp = Math.max(0, Math.sin(Math.PI * u));
          const yF = yRootF + (yTip - yRootF) * u + Af * Math.pow(sp, pF);
          const yB = yRootB + (yTip - yRootB) * u - Ab * Math.pow(sp, pB);
          const sweep = -0.05 * u * u;
          for (let vi = 0; vi < nv; vi++) {
            const v = vi / (nv - 1);
            const wx = (xRoot + (xTip - xRoot) * u) * scale;
            const wy = (yF + (yB - yF) * v + sweep) * scale;
            const wz = camber * Math.sin(Math.PI * v) * (0.35 + 0.65 * sp) * scale;
            this.wingLocal.push([wx, wy, wz, wingId, u]);
            this.wingCol.push(wingColor(u, v, marginU));
          }
        }
      };

      // 1. Forewing: sweeping leading edge, convex trailing edge, pointed apex
      addWing({
        nu: 44, nv: 26,
        xRoot: 0.03, xTip: 0.99,
        yRootF: 0.150, yRootB: 0.020, yTip: -0.30,
        Af: 0.20, Ab: 0.15, pF: 0.95, pB: 0.95,
        wingId: 0, marginU: 0.85, camber: 0.045,
      });

      // 2. Hindwing: soft rounded lobe tucked under the forewing
      addWing({
        nu: 40, nv: 24,
        xRoot: 0.03, xTip: 0.80,
        yRootF: -0.020, yRootB: -0.150, yTip: -0.58,
        Af: 0.14, Ab: 0.26, pF: 0.62, pB: 0.62,
        wingId: 1, marginU: 0.80, camber: 0.040,
      });

      // 3. Body: tapered abdomen, fuzzy thorax, head, eyes, curved antennae
      this.bodyLocal = []; // [lx, ly, lz, kind, side, u]
      this.bodyCol = [];
      const bodyDark = rgb(22, 17, 22);
      const bodyMid = rgb(44, 36, 44);
      const bodyFuzz = rgb(62, 72, 92);
      const eyeCol = rgb(10, 8, 12);
      const antCol = rgb(30, 26, 34);

      const abdN = 18;
      for (let i = 0; i < abdN; i++) {
        const u = i / (abdN - 1);
        const y = (-0.46 + 0.47 * u) * scale;
        const taper = Math.sin(Math.PI * Math.pow(0.12 + 0.88 * u, 0.85));
        const r = (0.012 + 0.034 * taper) * scale;
        const band = 0.5 + 0.5 * Math.sin(u * Math.PI * 8.0);
        const c = mix3(bodyDark, bodyMid, 0.25 + 0.45 * band);
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * TAU;
          this.bodyLocal.push([Math.cos(a) * r, y, Math.sin(a) * r * 0.92 + 0.008 * scale, 0, 0, u]);
          this.bodyCol.push(c);
        }
      }

      const thN = 10;
      for (let i = 0; i < thN; i++) {
        const u = i / (thN - 1);
        const y = (0.01 + 0.21 * u) * scale;
        const r = (0.030 + 0.026 * Math.sin(Math.PI * u)) * scale;
        const c = mix3(bodyMid, bodyFuzz, 0.35 + 0.35 * Math.sin(Math.PI * u));
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU;
          this.bodyLocal.push([Math.cos(a) * r, y, Math.sin(a) * r + 0.008 * scale, 0, 0, 0.5]);
          this.bodyCol.push(c);
        }
      }

      const headY = 0.295 * scale;
      const headZ = 0.012 * scale;
      for (let ring = 0; ring < 5; ring++) {
        const phi = -Math.PI * 0.5 + (ring / 4) * Math.PI;
        const rr = Math.cos(phi) * 0.040 * scale;
        const yy = headY + Math.sin(phi) * 0.040 * scale;
        const nk = ring === 0 || ring === 4 ? 1 : 8;
        for (let k = 0; k < nk; k++) {
          const a = (k / nk) * TAU;
          this.bodyLocal.push([Math.cos(a) * rr, yy, Math.sin(a) * rr + headZ, 0, 0, 1]);
          this.bodyCol.push(ring === 2 && Math.abs(Math.cos(a)) > 0.7 ? bodyDark : bodyMid);
        }
      }
      for (const side of [-1, 1]) {
        this.bodyLocal.push([side * 0.038 * scale, 0.300 * scale, 0.030 * scale, 0, 0, 1]);
        this.bodyCol.push(eyeCol);
      }

      for (const side of [-1, 1]) {
        for (let i = 0; i <= 12; i++) {
          const u = i / 12;
          const lx = side * (0.012 + 0.150 * Math.pow(u, 1.45)) * scale;
          const ly = (0.320 + 0.420 * u - 0.05 * u * u) * scale;
          const lz = (0.028 + 0.085 * Math.sin(u * Math.PI * 0.85)) * scale;
          this.bodyLocal.push([lx, ly, lz, 1, side, u]);
          this.bodyCol.push(u > 0.86 ? antTip : antCol);
        }
      }

      // 4. Continuous orbit around the outside of the bouquet
      const orb = this.opts.orbit || {};
      this.orbit = {
        rx: orb.rx !== undefined ? orb.rx : 4.0,
        rz: orb.rz !== undefined ? orb.rz : 3.45,
        cy: orb.cy !== undefined ? orb.cy : 1.0,
        bobAmp: orb.bobAmp !== undefined ? orb.bobAmp : 0.70,
        bobFreq: orb.bobFreq !== undefined ? orb.bobFreq : 0.42,
        speed: orb.speed !== undefined ? orb.speed : 0.26,
        dir: orb.dir !== undefined ? orb.dir : 1,
        phase: orb.phase !== undefined ? orb.phase : 0,
        wobble: orb.wobble !== undefined ? orb.wobble : 0.05,
      };
      this.flapFreq = this.opts.flapFreq || 2.4;
      this.flapPhase = this.opts.flapPhase || 0;
      this.dustRate = this.opts.dustRate !== undefined ? this.opts.dustRate : 24;
      this.dustAcc = 0;
      this.dust = [];
    }

    phaseAt(t) {
      const tt = Math.max(0, t);
      return TAU * this.flapFreq * tt + 0.85 * Math.sin(tt * 0.65 + this.flapPhase) + this.flapPhase;
    }

    orbitPoint(t) {
      const o = this.orbit;
      const enter = smoothstep(0.0, 4.5, t);
      const f = 1 + 0.55 * (1 - enter);
      const a = o.phase + o.dir * o.speed * t;
      const rw = 1 + o.wobble * Math.sin(t * 0.5 + o.phase * 1.7);
      return [
        Math.cos(a) * o.rx * f * rw,
        o.cy + o.bobAmp * Math.sin(t * o.bobFreq + o.phase * 0.9) + 0.12 * Math.sin(t * 1.13 + o.phase),
        Math.sin(a) * o.rz * f * rw,
      ];
    }

    pathAt(t) {
      const p = this.orbitPoint(t);
      const h = 0.05;
      const pa = this.orbitPoint(t - h), pb = this.orbitPoint(t + h);
      const v = [(pb[0] - pa[0]) / (2 * h), (pb[1] - pa[1]) / (2 * h), (pb[2] - pa[2]) / (2 * h)];
      return { p, v };
    }

    pose(t) {
      const cross = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const nrm = (v) => norm3(v[0], v[1], v[2]);
      const path = this.pathAt(t);
      const vx = path.v[0], vy = path.v[1], vz = path.v[2];
      const speed = Math.hypot(vx, vy, vz);
      const rawF = speed > 1e-5 ? [vx / speed, vy / speed, vz / speed] : [0.12, 0.18, 0.97];
      const w = smoothstep(0.10, 0.62, speed);
      const fb = norm3(0.12, 0.18, 0.97);
      const fwd = norm3(
        fb[0] * (1 - w) + rawF[0] * w,
        fb[1] * (1 - w) + rawF[1] * w,
        fb[2] * (1 - w) + rawF[2] * w
      );

      const ud = fwd[1];
      let dorsal = [-fwd[0] * ud, 1 - fwd[1] * ud, -fwd[2] * ud];
      const dl = Math.hypot(dorsal[0], dorsal[1], dorsal[2]);
      dorsal = dl > 1e-4 ? [dorsal[0] / dl, dorsal[1] / dl, dorsal[2] / dl] : [0, 0, 1];
      let lateral = nrm(cross(fwd, dorsal));

      // Bank gently into turns from lateral acceleration
      const dlt = 0.07;
      const tA = t - dlt, tB = t + dlt;
      const pa = this.pathAt(tA), pb = this.pathAt(tB);
      const hh = Math.max(1e-4, tB - tA);
      const ax = (pb.v[0] - pa.v[0]) / hh;
      const ay = (pb.v[1] - pa.v[1]) / hh;
      const az = (pb.v[2] - pa.v[2]) / hh;
      const aLat = ax * lateral[0] + ay * lateral[1] + az * lateral[2];
      const bank = clamp(aLat * 0.42, -0.55, 0.55) + 0.035 * Math.sin(t * 1.35);
      const cb = Math.cos(bank), sb = Math.sin(bank);
      dorsal = norm3(
        dorsal[0] * cb + lateral[0] * sb,
        dorsal[1] * cb + lateral[1] * sb,
        dorsal[2] * cb + lateral[2] * sb
      );
      lateral = nrm(cross(fwd, dorsal));

      const cx = path.p[0], cy0 = path.p[1], cz = path.p[2];
      let cy = cy0;
      const phase = this.phaseAt(t);
      cy += 0.028 * Math.sin(phase + 0.35);
      return { cx, cy, cz, fwd, lateral, dorsal, phase, speed };
    }

    sample(t, dt) {
      const { cx, cy, cz, fwd, lateral, dorsal, phase } = this.pose(t);
      const scale = this.scale;
      const minA = -0.22;
      const maxA = 1.12;
      const amp = maxA - minA;
      const shaped = (p) => {
        const u = 0.5 - 0.5 * Math.cos(p);
        return u * u * (3 - 2 * u);
      };
      const flapFore = minA + amp * shaped(phase);
      const flapHind = minA + amp * 0.92 * shaped(phase - 0.55);
      const twist = 0.20 * Math.sin(phase + 0.55);

      const outPos = [];
      const outCol = [];

      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < this.wingLocal.length; i++) {
          const p = this.wingLocal[i];
          const wx = p[0], wy = p[1], wz = p[2], wingId = p[3], span = p[4];
          const isHind = wingId === 1;
          const base = isHind ? flapHind : flapFore;
          const flex = 0.085 * amp * Math.pow(span, 1.5) * Math.sin(phase - 0.85 - 0.55 * span);
          const theta = base + flex;
          const ct = Math.cos(theta), st = Math.sin(theta);
          const pivot = 0.12 * scale;
          const tw = twist * (0.30 + 0.70 * span) * (isHind ? 0.8 : 1.0);
          const dz = wz + (wy - pivot) * (-Math.sin(tw));
          const xp = side * (wx * ct - dz * st);
          const zp = wx * st + dz * ct;
          outPos.push(
            cx + xp * lateral[0] + wy * fwd[0] + zp * dorsal[0],
            cy + xp * lateral[1] + wy * fwd[1] + zp * dorsal[1],
            cz + xp * lateral[2] + wy * fwd[2] + zp * dorsal[2]
          );
          outCol.push(this.wingCol[i]);
        }
      }

      const sway = 0.018 * scale;
      for (let i = 0; i < this.bodyLocal.length; i++) {
        const b = this.bodyLocal[i];
        let lx = b[0], lz = b[2];
        const ly = b[1];
        if (b[3] === 1) {
          const side = b[4], u = b[5];
          lx += side * sway * Math.sin(phase - 0.9 - u * 1.6) * u * 1.3;
          lz += sway * 0.7 * Math.cos(phase - 0.6 - u * 1.2) * u;
        }
        outPos.push(
          cx + lx * lateral[0] + ly * fwd[0] + lz * dorsal[0],
          cy + lx * lateral[1] + ly * fwd[1] + lz * dorsal[1],
          cz + lx * lateral[2] + ly * fwd[2] + lz * dorsal[2]
        );
        outCol.push(this.bodyCol[i]);
      }

      if (dt > 0) {
        const rate = this.dustRate;
        this.dustAcc += dt * rate;
        let n = Math.floor(this.dustAcc);
        if (n > 8) n = 8;
        this.dustAcc -= n;
        for (let i = 0; i < n; i++) {
          const side = Math.random() < 0.5 ? -1 : 1;
          const spanOff = (0.55 + Math.random() * 0.22) * scale;
          const along = (Math.random() - 0.5) * 0.35;
          const c = mix3(this.dustCol, rgb(255, 255, 255), Math.random());
          this.dust.push({
            x: cx + lateral[0] * side * spanOff + fwd[0] * along + (Math.random() - 0.5) * 0.10,
            y: cy + lateral[1] * side * spanOff + fwd[1] * along + (Math.random() - 0.5) * 0.10,
            z: cz + lateral[2] * side * spanOff + fwd[2] * along + (Math.random() - 0.5) * 0.10,
            vx: (Math.random() - 0.5) * 0.32 - fwd[0] * 0.10,
            vy: -0.07 - Math.random() * 0.22,
            vz: (Math.random() - 0.5) * 0.24 - fwd[2] * 0.06,
            r: c[0], g: c[1], b: c[2],
            life: 1.0,
          });
        }
      }

      const nextDust = [];
      for (let i = 0; i < this.dust.length; i++) {
        const d = this.dust[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        d.life -= dt * 0.55;
        if (d.life > 0.04) nextDust.push(d);
      }
      this.dust = nextDust.slice(-220);

      return { pos: outPos, col: outCol, dust: this.dust };
    }
  }

  // Flock of butterflies that circle around the outside of the bouquet
  class ButterflyFlock {
    constructor() {
      // Each butterfly gets its own wing palette: blue, green, pink, gold, violet
      const palettes = [
        {
          cyan: rgb(150, 236, 255), skyBlue: rgb(44, 156, 250), cobalt: rgb(22, 84, 220), deepBlue: rgb(10, 34, 138),
          antTip: rgb(150, 190, 235), dust: rgb(125, 228, 255),
        },
        {
          cyan: rgb(160, 255, 214), skyBlue: rgb(48, 214, 150), cobalt: rgb(12, 150, 100), deepBlue: rgb(4, 78, 58),
          antTip: rgb(160, 240, 200), dust: rgb(130, 245, 190),
        },
        {
          cyan: rgb(255, 196, 220), skyBlue: rgb(255, 104, 158), cobalt: rgb(214, 38, 96), deepBlue: rgb(122, 12, 52),
          antTip: rgb(255, 190, 210), dust: rgb(255, 150, 190),
        },
        {
          cyan: rgb(255, 242, 174), skyBlue: rgb(255, 192, 66), cobalt: rgb(232, 132, 22), deepBlue: rgb(140, 72, 10),
          antTip: rgb(255, 225, 150), dust: rgb(255, 210, 110),
        },
        {
          cyan: rgb(226, 192, 255), skyBlue: rgb(172, 112, 255), cobalt: rgb(112, 62, 222), deepBlue: rgb(56, 22, 132),
          antTip: rgb(210, 180, 250), dust: rgb(190, 150, 255),
        },
      ];
      const specs = [
        { rx: 4.10, rz: 3.70, cy: 1.05, bobAmp: 0.75, bobFreq: 0.40, speed: 0.26, dir: 1, phase: 0.4, size: 0.95, detail: 1.00 },
        { rx: 3.95, rz: 3.55, cy: 0.50, bobAmp: 0.85, bobFreq: 0.34, speed: 0.31, dir: -1, phase: 2.1, size: 0.82, detail: 0.72 },
        { rx: 4.45, rz: 3.85, cy: 1.65, bobAmp: 0.60, bobFreq: 0.47, speed: 0.22, dir: 1, phase: 3.7, size: 0.76, detail: 0.68 },
        { rx: 3.90, rz: 3.60, cy: 0.15, bobAmp: 0.55, bobFreq: 0.52, speed: 0.24, dir: -1, phase: 5.0, size: 0.68, detail: 0.62 },
        { rx: 4.30, rz: 3.75, cy: 2.15, bobAmp: 0.50, bobFreq: 0.38, speed: 0.29, dir: 1, phase: 1.2, size: 0.62, detail: 0.58 },
      ];
      this.butterflies = [];
      for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        this.butterflies.push(new MorphoButterfly({
          size: s.size,
          detail: s.detail,
          orbit: s,
          palette: palettes[i % palettes.length],
          flapFreq: 2.35 + i * 0.12,
          flapPhase: i * 1.7,
          dustRate: 18 + (i % 3) * 5,
        }));
      }
      this._dust = [];
    }

    set dust(v) {
      this._dust = v;
      for (let i = 0; i < this.butterflies.length; i++) this.butterflies[i].dust = v;
    }

    get dust() {
      return this._dust;
    }

    sample(t, dt) {
      const pos = [];
      const col = [];
      const dust = [];
      for (let b = 0; b < this.butterflies.length; b++) {
        const bf = this.butterflies[b];
        const s = bf.sample(t, dt);
        for (let i = 0; i < s.pos.length; i++) pos.push(s.pos[i]);
        for (let i = 0; i < s.col.length; i++) col.push(s.col[i]);
        for (let i = 0; i < bf.dust.length; i++) dust.push(bf.dust[i]);
      }
      this._dust = dust;
      return { pos, col, dust };
    }
  }

  // Ambient floating golden-rose embers & drifting petals around the bouquet
  class AmbientMotes {
    constructor(count = 65) {
      this.motes = [];
      for (let i = 0; i < count; i++) {
        const isPetal = i % 4 === 0;
        const c = isPetal ? rgb(255, 65, 92) : rgb(255, 215, 195);
        this.motes.push({
          ang: rand() * TAU,
          rad: 2.2 + rand() * 2.4,
          y: -4.2 + rand() * 7.4,
          spdY: 0.14 + rand() * 0.22,
          spdA: (rand() - 0.5) * 0.28,
          phase: rand() * TAU,
          r: c[0], g: c[1], b: c[2],
          isPetal,
        });
      }
    }
  }

  // A few rose petals drifting slowly down in front of the bouquet
  class FallingPetals {
    constructor(count = 10) {
      this.petals = [];
      for (let i = 0; i < count; i++) {
        const c = i % 3 === 0 ? rgb(255, 112, 132) : rgb(226, 34, 58);
        this.petals.push({
          bx: (rand() - 0.5) * 4.2,
          bz: 0.4 + rand() * 2.6,
          phase: rand(),
          spd: 0.035 + rand() * 0.03, // loop cycles per second (slow fall)
          swayPh: rand() * TAU,
          swaySpd: 0.45 + rand() * 0.35,
          spin: (rand() - 0.5) * 1.6,
          size: 0.050 + rand() * 0.020,
          r: c[0], g: c[1], b: c[2],
        });
      }
    }
  }

  // WebGL 3D bouquet renderer: renders the sculpted 3D bouquet as soft round
  // lit points (smooth shading, no pixel mosaic). Drag to rotate, wheel to zoom.
  class WebGLBouquetRenderer {
    constructor(canvas, cloud) {
      this.canvas = canvas;
      this.renderScale = 1;
      this.forceScale = 0;
      this.mobile = isMobileDevice();
      this.lowFX = false;
      this.bloomOn = true;
      this.cloud = cloud;

      const opts = { alpha: false, antialias: true, depth: true, powerPreference: "high-performance", preserveDrawingBuffer: false };
      const gl = canvas.getContext("webgl", opts) || canvas.getContext("experimental-webgl", opts);
      if (!gl) throw new Error("WebGL tidak tersedia");
      this.gl = gl;

      // Cinematic camera track: [t, yaw, pitch, zoom, targetX, targetY, roll]
      this.camKeys = [
        [0.0, 0.10, 0.180, 1.14, 0.00, -0.64, 0.000],
        [1.6, -0.18, 0.130, 1.00, 0.00, -0.85, 0.015],
        [3.4, 0.22, 0.200, 1.28, 0.05, -0.40, 0.035],
        [5.4, 0.58, 0.340, 1.72, 0.18, 0.30, 0.050],
        [7.2, 0.34, 0.400, 2.20, 0.28, 0.98, -0.020],
        [8.8, -0.14, 0.340, 2.05, -0.08, 0.86, -0.050],
        [10.4, -0.60, 0.210, 1.55, -0.26, -0.12, -0.020],
        [12.0, -0.34, 0.160, 1.30, -0.12, -0.42, 0.020],
        [13.6, 0.00, 0.170, 1.16, 0.00, -0.58, 0.015],
        [15.0, 0.10, 0.180, 1.14, 0.00, -0.64, 0.000],
      ];

      this.initPrograms();
      this.initCloud(cloud);
      this.initParticles();
      this.resize();
    }

    static isSupported() {
      try {
        const c = document.createElement("canvas");
        return !!(c.getContext("webgl") || c.getContext("experimental-webgl"));
      } catch (e) {
        return false;
      }
    }

    compile(type, source) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error("Shader error: " + gl.getShaderInfoLog(sh));
      }
      return sh;
    }

    makeProgram(vs, fs, attribs, uniforms) {
      const gl = this.gl;
      const prog = gl.createProgram();
      gl.attachShader(prog, this.compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(prog, this.compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error("Program error: " + gl.getProgramInfoLog(prog));
      }
      const out = { prog, a: {}, u: {} };
      for (let i = 0; i < attribs.length; i++) out.a[attribs[i]] = gl.getAttribLocation(prog, attribs[i]);
      for (let i = 0; i < uniforms.length; i++) out.u[uniforms[i]] = gl.getUniformLocation(prog, uniforms[i]);
      return out;
    }

    initPrograms() {
      const gl = this.gl;

      const bouquetVS = [
        "attribute vec3 aPos;",
        "attribute vec3 aNrm;",
        "attribute vec3 aCol;",
        "attribute vec3 aScatter;",
        "attribute float aT0;",
        "attribute float aSway;",
        "attribute float aIdx;",
        "uniform vec3 uRx;",
        "uniform vec3 uRy;",
        "uniform vec3 uRz;",
        "uniform vec2 uRollCS;",
        "uniform vec2 uTarget2;",
        "uniform vec2 uRes;",
        "uniform float uTime;",
        "uniform float uCamZ;",
        "uniform float uFocal;",
        "uniform float uYOffset;",
        "uniform float uPointWorld;",
        "varying vec3 vCol;",
        "varying float vAlpha;",
        "void main() {",
        "  float reveal = clamp((uTime - (aT0 - 0.85)) / 0.85, 0.0, 1.0);",
        "  reveal = reveal * reveal * (3.0 - 2.0 * reveal);",
        "  float sw = sin((aIdx / 1024.0) * 6.2831853 + uTime * 0.85) * aSway;",
        "  vec3 p = aPos + vec3(sw, sw * 0.12, sw * 0.35);",
        "  float rem = 1.0 - reveal;",
        "  p += aScatter * rem * rem;",
        "  vec3 d = vec3(p.x - uTarget2.x, p.y - uTarget2.y, p.z);",
        "  float vx = dot(d, uRx);",
        "  float vy = dot(d, uRy);",
        "  float vz = dot(d, uRz);",
        "  float rx = vx * uRollCS.x - vy * uRollCS.y;",
        "  float ry = vx * uRollCS.y + vy * uRollCS.x;",
        "  float zCam = uCamZ - vz;",
        "  float invZ = 1.0 / max(0.4, zCam);",
        "  vec2 ndc = vec2(rx * invZ * uFocal * (2.0 / uRes.x), ry * invZ * uFocal * (2.0 / uRes.y) + uYOffset);",
        "  gl_Position = vec4(ndc, (zCam - 9.8) * 0.18, 1.0);",
        "  vec3 n = vec3(dot(aNrm, uRx), dot(aNrm, uRy), dot(aNrm, uRz));",
        "  vec3 L = vec3(-0.4484, 0.6776, 0.5780);",
        "  float ndl = abs(dot(n, L));",
        "  float rim = pow(max(0.0, 1.0 - abs(n.z)), 2.2) * 0.24;",
        "  float shade = 0.58 + 0.66 * ndl + rim;",
        "  vCol = aCol * shade * (0.35 + 0.65 * reveal);",
        "  vAlpha = smoothstep(0.0, 0.5, reveal);",
        "  gl_PointSize = clamp(uPointWorld * uFocal * invZ * 1.55, 1.0, 48.0) * (0.55 + 0.45 * reveal);",
        "}",
      ].join("\n");

      const bouquetFS = [
        "precision mediump float;",
        "varying vec3 vCol;",
        "varying float vAlpha;",
        "void main() {",
        "  vec2 c = gl_PointCoord - vec2(0.5);",
        "  float r2 = dot(c, c);",
        "  if (r2 > 0.25) discard;",
        "  float a = smoothstep(0.25, 0.13, r2) * vAlpha;",
        "  float hi = 1.0 - r2 * 0.9;",
        "  gl_FragColor = vec4(vCol * hi, a);",
        "}",
      ].join("\n");

      const spriteVS = [
        "attribute vec3 aPos;",
        "attribute vec3 aCol;",
        "attribute float aSize;",
        "attribute float aAlpha;",
        "uniform vec3 uRx;",
        "uniform vec3 uRy;",
        "uniform vec3 uRz;",
        "uniform vec2 uRollCS;",
        "uniform vec2 uTarget2;",
        "uniform vec2 uRes;",
        "uniform float uCamZ;",
        "uniform float uFocal;",
        "uniform float uYOffset;",
        "varying vec3 vCol;",
        "varying float vAlpha;",
        "void main() {",
        "  vec3 d = vec3(aPos.x - uTarget2.x, aPos.y - uTarget2.y, aPos.z);",
        "  float vx = dot(d, uRx);",
        "  float vy = dot(d, uRy);",
        "  float vz = dot(d, uRz);",
        "  float rx = vx * uRollCS.x - vy * uRollCS.y;",
        "  float ry = vx * uRollCS.y + vy * uRollCS.x;",
        "  float zCam = uCamZ - vz;",
        "  float invZ = 1.0 / max(0.4, zCam);",
        "  vec2 ndc = vec2(rx * invZ * uFocal * (2.0 / uRes.x), ry * invZ * uFocal * (2.0 / uRes.y) + uYOffset);",
        "  gl_Position = vec4(ndc, (zCam - 9.8) * 0.18, 1.0);",
        "  gl_PointSize = clamp(aSize * uFocal * invZ, 1.0, 72.0);",
        "  vCol = aCol;",
        "  vAlpha = aAlpha;",
        "}",
      ].join("\n");

      const spriteFS = [
        "precision mediump float;",
        "varying vec3 vCol;",
        "varying float vAlpha;",
        "void main() {",
        "  vec2 c = gl_PointCoord - vec2(0.5);",
        "  float r2 = dot(c, c);",
        "  if (r2 > 0.25) discard;",
        "  float a = smoothstep(0.25, 0.06, r2) * vAlpha;",
        "  gl_FragColor = vec4(vCol, a);",
        "}",
      ].join("\n");

      const bU = ["uRx", "uRy", "uRz", "uRollCS", "uTarget2", "uRes", "uTime", "uCamZ", "uFocal", "uYOffset", "uPointWorld"];
      this.bouquetProg = this.makeProgram(bouquetVS, bouquetFS, ["aPos", "aNrm", "aCol", "aScatter", "aT0", "aSway", "aIdx"], bU);
      this.spriteProg = this.makeProgram(spriteVS, spriteFS, ["aPos", "aCol", "aSize", "aAlpha"], ["uRx", "uRy", "uRz", "uRollCS", "uTarget2", "uRes", "uCamZ", "uFocal", "uYOffset"]);
    }

    initCloud(cloud) {
      const gl = this.gl;
      const make = (data, size) => {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return { buf, size };
      };
      const idx = new Float32Array(cloud.swayIdx.length);
      for (let i = 0; i < idx.length; i++) idx[i] = cloud.swayIdx[i];
      this.cloudBufs = {
        aPos: make(cloud.pos, 3),
        aNrm: make(cloud.nrm, 3),
        aCol: make(cloud.col, 3),
        aScatter: make(cloud.scatter, 3),
        aT0: make(cloud.t0, 1),
        aSway: make(cloud.swayAmp, 1),
        aIdx: make(idx, 1),
      };
      this.cloudCount = cloud.count;
      this.attribEnabled = false;
    }

    initParticles() {
      const gl = this.gl;
      this.particleBuf = gl.createBuffer();
      this.particleData = new Float32Array(8 * 12000);
      this.particleCount = 0;
      this.butterflyEnd = 0;
      this.particleProg = null;
    }

    desiredScale(cssW, cssH) {
      const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
      if (dpr >= 1.5 && cssW * cssH * 4 <= 4000000) return 2;
      return 1;
    }

    setRenderScale(scale) {
      if (scale >= this.desiredScale(Math.max(320, Math.floor(window.innerWidth)), Math.max(320, Math.floor(window.innerHeight)))) return;
      if (this.forceScale === scale) return;
      this.forceScale = scale;
      this.resize();
    }

    resize() {
      const cssW = Math.max(320, Math.floor(window.innerWidth));
      const cssH = Math.max(320, Math.floor(window.innerHeight));
      const scale = this.forceScale || this.desiredScale(cssW, cssH);
      const w = cssW * scale;
      const h = cssH * scale;
      if (this.width === w && this.height === h && this.renderScale === scale) return;
      this.renderScale = scale;
      this.width = w;
      this.height = h;
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }

    cameraAt(t) {
      const K = this.camKeys;
      const n = K.length;
      const tc = clamp(t, 0, 15);
      let i = 0;
      while (i < n - 2 && tc > K[i + 1][0]) i++;
      const k0 = K[i], k1 = K[i + 1];
      const t0 = k0[0], t1 = k1[0];
      const h = Math.max(1e-6, t1 - t0);
      const s = clamp((tc - t0) / h, 0, 1);
      const km = K[Math.max(0, i - 1)], kn = K[Math.min(n - 1, i + 2)];
      const s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1;
      const h10 = s3 - 2 * s2 + s;
      const h01 = -2 * s3 + 3 * s2;
      const h11 = s3 - s2;
      const names = ["yaw", "pitch", "zoom", "tx", "ty", "roll"];
      const out = {};
      for (let c = 0; c < 6; c++) {
        const m0 = i > 0 ? (k1[c + 1] - km[c + 1]) / (t1 - km[0]) : 0;
        const m1 = i + 1 < n - 1 ? (kn[c + 1] - k0[c + 1]) / (kn[0] - t0) : 0;
        out[names[c]] = h00 * k0[c + 1] + h10 * h * m0 + h01 * k1[c + 1] + h11 * h * m1;
      }
      return out;
    }

    pushPoint(x, y, z, r, g, b, size, alpha) {
      if (this.particleCount >= this.particleData.length / 8) return;
      const o = this.particleCount * 8;
      const d = this.particleData;
      d[o] = x; d[o + 1] = y; d[o + 2] = z;
      d[o + 3] = r; d[o + 4] = g; d[o + 5] = b;
      d[o + 6] = size; d[o + 7] = alpha;
      this.particleCount++;
    }

    updateParticles(butterfly, motes, petals, t, dt, pointWorld) {
      this.particleCount = 0;

      // Morpho butterfly (animated point cloud from the 3D wing model)
      if (butterfly && typeof butterfly.sample === "function") {
        const bs = butterfly.sample(t, dt);
        const bp = bs.pos;
        const bc = bs.col;
        const bsize = Math.max(0.030, pointWorld * 1.35);
        for (let i = 0; i < bc.length; i++) {
          const c = bc[i];
          this.pushPoint(bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2], c[0] * 1.12, c[1] * 1.12, c[2] * 1.12, bsize, 1.0);
        }
        this.butterflyEnd = this.particleCount;
      }
      this.normalEnd = this.particleCount;

      // Slow-falling rose petals: each petal is three soft points
      if (petals && petals.petals) {
        const psize = Math.max(0.05, pointWorld * 1.9);
        for (let i = 0; i < petals.petals.length; i++) {
          const pt = petals.petals[i];
          const cyc = ((t * pt.spd + pt.phase) % 1 + 1) % 1;
          const y = 3.6 - cyc * 8.0;
          const x = pt.bx + 0.55 * Math.sin(t * pt.swaySpd + pt.swayPh) + 0.25 * Math.sin(t * pt.swaySpd * 1.7 + pt.swayPh * 2.0);
          const z = pt.bz + 0.35 * Math.cos(t * pt.swaySpd * 0.8 + pt.swayPh);
          const fade = smoothstep(0.0, 0.10, cyc) * (1 - smoothstep(0.86, 1.0, cyc)) * 0.85;
          if (fade <= 0.01) continue;
          const ang = t * pt.spin + pt.swayPh;
          const ax = Math.cos(ang) * pt.size * 1.8, ay = Math.sin(ang) * pt.size * 1.8;
          for (let k = -1; k <= 1; k++) {
            const b = k === 0 ? 1.0 : 0.72;
            this.pushPoint(x + ax * k, y + ay * k, z, pt.r * fade * b, pt.g * fade * b, pt.b * fade * b, psize, 0.9);
          }
        }
      }
      this.normalEnd = this.particleCount;

      // Butterfly dust
      if (butterfly && butterfly.dust) {
        for (let i = 0; i < butterfly.dust.length; i++) {
          const d = butterfly.dust[i];
          const k = d.life;
          if (k <= 0.04) continue;
          this.pushPoint(d.x, d.y, d.z, d.r * k, d.g * k, d.b * k, d.life > 0.6 ? 0.07 : 0.045, 0.9);
        }
      }

      // Ambient golden-rose embers and drifting petals
      if (motes && motes.motes) {
        for (let i = 0; i < motes.motes.length; i++) {
          const mt = motes.motes[i];
          const curY = ((mt.y + t * mt.spdY + 4.5) % 7.8) - 4.5;
          const a = mt.ang + t * mt.spdA;
          const twinkle = 0.45 + 0.55 * Math.sin(t * 2.5 + mt.phase);
          this.pushPoint(
            Math.cos(a) * mt.rad,
            curY,
            Math.sin(a) * mt.rad,
            mt.r * twinkle,
            mt.g * twinkle,
            mt.b * twinkle,
            mt.isPetal ? 0.075 : 0.045,
            0.85
          );
        }
      }
      this.sparkEnd = this.particleCount;
    }

    bindCommon(mode) {
      const gl = this.gl;
      const u = mode.u;
      gl.uniform3f(u.uRx, this.mRx[0], this.mRx[1], this.mRx[2]);
      gl.uniform3f(u.uRy, this.mRy[0], this.mRy[1], this.mRy[2]);
      gl.uniform3f(u.uRz, this.mRz[0], this.mRz[1], this.mRz[2]);
      gl.uniform2f(u.uRollCS, this.cRoll, this.sRoll);
      gl.uniform2f(u.uTarget2, this.targetX, this.targetY);
      gl.uniform2f(u.uRes, this.width, this.height);
      gl.uniform1f(u.uCamZ, 9.8);
      gl.uniform1f(u.uFocal, this.focal);
      gl.uniform1f(u.uYOffset, 1 - (2 * this.centerY) / this.height);
    }

    render(cloud, butterfly, motes, petals, t, dt, userYaw, userPitch, userZoom, autoZoomEnabled) {
      const gl = this.gl;
      const w = this.width;
      const h = this.height;

      let camYaw, camPitch, camZoom, targetX, targetY, camRoll;
      if (autoZoomEnabled) {
        const cam = this.cameraAt(t);
        camYaw = cam.yaw;
        camPitch = cam.pitch;
        camZoom = cam.zoom;
        targetX = cam.tx;
        targetY = cam.ty;
        camRoll = cam.roll;
      } else {
        camYaw = 0;
        camPitch = 0.14;
        camZoom = 1.0;
        targetX = 0;
        targetY = -0.82;
        camRoll = 0;
      }

      // Organic breathing + user drag rotation (yaw/pitch) and zoom
      const swayYaw = camYaw + userYaw + 0.022 * Math.sin(t * 0.9) + 0.008 * Math.sin(t * 2.3);
      const swayPitch = camPitch + userPitch + 0.010 * Math.sin(t * 1.15 + 1.0);
      const aspect = w / h;
      const cinemaZoom = camZoom * clamp(0.62 + 0.22 * aspect, 0.62, 1.0);
      // Short screens (phone landscape): pull the camera back and lower the frame
      // slightly so the bouquet is not clipped at the top.
      const shortSide = clamp(h / 760, 0.55, 1.0);
      if (h < 620) targetY += 1.0 * (1 - h / 620);
      const zoom = Math.max(0.45, cinemaZoom * shortSide * (1 + 0.010 * Math.sin(t * 0.6 + 0.5)) * userZoom);
      const roll = camRoll + 0.006 * Math.sin(t * 0.8 + 2.0);

      const cyw = Math.cos(swayYaw), syw = Math.sin(swayYaw);
      const cp = Math.cos(swayPitch), sp = Math.sin(swayPitch);
      const m00 = cyw, m01 = sp * syw, m02 = -cp * syw;
      const m10 = 0, m11 = cp, m12 = sp;
      const m20 = syw, m21 = -sp * cyw, m22 = cp * cyw;

      this.targetX = targetX;
      this.targetY = targetY;
      this.mRx = [m00, m10, m20];
      this.mRy = [m01, m11, m21];
      this.mRz = [m02, m12, m22];
      this.cRoll = Math.cos(roll);
      this.sRoll = Math.sin(roll);
      const baseScale = Math.min(w / 760, h / 940);
      this.focal = 900 * baseScale * zoom;
      this.centerY = h * 0.475;

      gl.viewport(0, 0, w, h);
      gl.clearColor(0.012, 0.004, 0.008, 1);
      gl.clearDepth(1);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);

      // 1) Bouquet point cloud
      const bp = this.bouquetProg;
      gl.useProgram(bp.prog);
      this.bindCommon(bp);
      gl.uniform1f(bp.u.uTime, t);
      const spacing = qualitySpacing();
      gl.uniform1f(bp.u.uPointWorld, spacing * (this.lowFX ? 1.8 : 1.55));

      const bufs = this.cloudBufs;
      for (const name in bufs) {
        const loc = bp.a[name];
        if (loc < 0) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, bufs[name].buf);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, bufs[name].size, gl.FLOAT, false, 0, 0);
      }
      gl.drawArrays(gl.POINTS, 0, this.cloudCount);
      for (const name in bufs) {
        const loc = bp.a[name];
        if (loc >= 0) gl.disableVertexAttribArray(loc);
      }

      // 2) Butterfly, falling petals, dust and ambient motes as soft point sprites
      this.updateParticles(butterfly, motes, petals, t, dt, spacing);
      if (this.particleCount > 0) {
        const sp2 = this.spriteProg;
        gl.useProgram(sp2.prog);
        this.bindCommon(sp2);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuf);
        gl.bufferData(gl.ARRAY_BUFFER, this.particleData.subarray(0, this.particleCount * 8), gl.DYNAMIC_DRAW);
        const stride = 8 * 4;
        gl.enableVertexAttribArray(sp2.a.aPos);
        gl.vertexAttribPointer(sp2.a.aPos, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(sp2.a.aCol);
        gl.vertexAttribPointer(sp2.a.aCol, 3, gl.FLOAT, false, stride, 3 * 4);
        gl.enableVertexAttribArray(sp2.a.aSize);
        gl.vertexAttribPointer(sp2.a.aSize, 1, gl.FLOAT, false, stride, 6 * 4);
        gl.enableVertexAttribArray(sp2.a.aAlpha);
        gl.vertexAttribPointer(sp2.a.aAlpha, 1, gl.FLOAT, false, stride, 7 * 4);

        gl.depthMask(false);
        // Butterfly and petals: normal alpha blend
        if (this.normalEnd > 0) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          gl.drawArrays(gl.POINTS, 0, this.normalEnd);
        }
        // Dust and embers: soft additive glow
        if (this.sparkEnd > this.normalEnd) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
          gl.drawArrays(gl.POINTS, this.normalEnd, this.sparkEnd - this.normalEnd);
        }
        gl.depthMask(true);

        gl.disableVertexAttribArray(sp2.a.aPos);
        gl.disableVertexAttribArray(sp2.a.aCol);
        gl.disableVertexAttribArray(sp2.a.aSize);
        gl.disableVertexAttribArray(sp2.a.aAlpha);
      }
    }
  }

  // Realistic photo bouquet renderer: sharp bouquet photo with a smooth 2D
  // cinematic camera (zoom, pan, gentle roll), breathing glow, flapping
  // blue Morpho butterflies, drifting rose petals and soft floating motes.
  class PhotoBouquetRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.renderScale = 1;
      this.forceScale = 0;
      this.mobile = isMobileDevice();
      this.lowFX = false;
      this.bloomOn = true;

      this.img = null;
      this.imgReady = false;
      if (typeof Image !== "undefined") {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => { this.img = img; this.imgReady = true; };
        img.src = "bouquet.jpg";
      }

      // Cinematic camera track: [t, yaw, pitch, zoom, targetX, targetY, roll]
      // wide drift -> rising arc -> close-up glide -> pull back -> settle
      this.camKeys = [
        [0.0, 0.10, 0.180, 1.14, 0.00, -0.64, 0.000],
        [1.6, -0.18, 0.130, 1.00, 0.00, -0.85, 0.015],
        [3.4, 0.22, 0.200, 1.28, 0.05, -0.40, 0.035],
        [5.4, 0.58, 0.340, 1.72, 0.18, 0.30, 0.050],
        [7.2, 0.34, 0.400, 2.20, 0.28, 0.98, -0.020],
        [8.8, -0.14, 0.340, 2.05, -0.08, 0.86, -0.050],
        [10.4, -0.60, 0.210, 1.55, -0.26, -0.12, -0.020],
        [12.0, -0.34, 0.160, 1.30, -0.12, -0.42, 0.020],
        [13.6, 0.00, 0.170, 1.16, 0.00, -0.58, 0.015],
        [15.0, 0.10, 0.180, 1.14, 0.00, -0.64, 0.000],
      ];

      // Butterflies: rest points are screen fractions around the bouquet.
      this.butterflies = [
        { rx: 0.36, ry: -0.28, w: 0.16, h: 0.09, sp: 0.44, ph: 0.2, size: 0.082, tint: 0 },
        { rx: -0.35, ry: 0.08, w: 0.14, h: 0.11, sp: 0.35, ph: 2.3, size: 0.068, tint: 1 },
        { rx: 0.24, ry: 0.32, w: 0.15, h: 0.07, sp: 0.29, ph: 4.6, size: 0.058, tint: 0 },
        { rx: -0.26, ry: -0.34, w: 0.12, h: 0.08, sp: 0.38, ph: 1.1, size: 0.050, tint: 1 },
        { rx: 0.40, ry: 0.24, w: 0.11, h: 0.06, sp: 0.33, ph: 3.4, size: 0.046, tint: 0 },
      ];

      this.petals = [];
      for (let i = 0; i < 12; i++) {
        this.petals.push({
          bx: (rand() - 0.5) * 1.05,
          phase: rand(),
          spd: 0.032 + rand() * 0.028,
          swayPh: rand() * TAU,
          swaySpd: 0.45 + rand() * 0.35,
          spin: (rand() - 0.5) * 1.8,
          size: 0.016 + rand() * 0.010,
          bright: i % 3 === 0,
        });
      }

      this.motes = [];
      for (let i = 0; i < 26; i++) {
        this.motes.push({
          x: rand(),
          phase: rand(),
          spd: 0.018 + rand() * 0.030,
          drift: (rand() - 0.5) * 0.06,
          rad: 0.0016 + rand() * 0.0026,
          warm: i % 3 === 0,
          ph: rand() * TAU,
        });
      }

      this.resize();
    }

    // 2x canvas backing on high-density phone screens, capped by total pixels.
    desiredScale(cssW, cssH) {
      const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
      if (dpr >= 1.5 && cssW * cssH * 4 <= 4000000) return 2;
      return 1;
    }

    setRenderScale(scale) {
      if (scale >= this.desiredScale(Math.max(320, Math.floor(window.innerWidth)), Math.max(320, Math.floor(window.innerHeight)))) return;
      if (this.forceScale === scale) return;
      this.forceScale = scale;
      this.resize();
    }

    resize() {
      const cssW = Math.max(320, Math.floor(window.innerWidth));
      const cssH = Math.max(320, Math.floor(window.innerHeight));
      const scale = this.forceScale || this.desiredScale(cssW, cssH);
      const w = cssW * scale;
      const h = cssH * scale;
      if (this.width === w && this.height === h && this.renderScale === scale) return;
      this.renderScale = scale;
      this.width = w;
      this.height = h;
      this.canvas.width = w;
      this.canvas.height = h;

      const ctx = this.ctx;
      this.bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.44, Math.min(w, h) * 0.06, w * 0.5, h * 0.48, Math.max(w, h) * 0.72);
      this.bgGrad.addColorStop(0, "#2c0509");
      this.bgGrad.addColorStop(0.34, "#160206");
      this.bgGrad.addColorStop(0.7, "#060102");
      this.bgGrad.addColorStop(1, "#000000");

      this.vignette = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.30, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      this.vignette.addColorStop(0, "rgba(0,0,0,0)");
      this.vignette.addColorStop(0.62, "rgba(0,0,0,0.22)");
      this.vignette.addColorStop(1, "rgba(0,0,0,0.84)");

      this.glowGrad = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, Math.min(w, h) * 0.58);
      this.glowGrad.addColorStop(0, "rgba(255,84,108,0.22)");
      this.glowGrad.addColorStop(0.42, "rgba(255,42,72,0.08)");
      this.glowGrad.addColorStop(1, "rgba(255,0,40,0)");
    }

    cameraAt(t) {
      const K = this.camKeys;
      const n = K.length;
      const tc = clamp(t, 0, 15);
      let i = 0;
      while (i < n - 2 && tc > K[i + 1][0]) i++;
      const k0 = K[i], k1 = K[i + 1];
      const t0 = k0[0], t1 = k1[0];
      const h = Math.max(1e-6, t1 - t0);
      const s = clamp((tc - t0) / h, 0, 1);
      const km = K[Math.max(0, i - 1)], kn = K[Math.min(n - 1, i + 2)];
      const s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1;
      const h10 = s3 - 2 * s2 + s;
      const h01 = -2 * s3 + 3 * s2;
      const h11 = s3 - s2;
      const names = ["yaw", "pitch", "zoom", "tx", "ty", "roll"];
      const out = {};
      for (let c = 0; c < 6; c++) {
        const m0 = i > 0 ? (k1[c + 1] - km[c + 1]) / (t1 - km[0]) : 0;
        const m1 = i + 1 < n - 1 ? (kn[c + 1] - k0[c + 1]) / (kn[0] - t0) : 0;
        out[names[c]] = h00 * k0[c + 1] + h10 * h * m0 + h01 * k1[c + 1] + h11 * h * m1;
      }
      return out;
    }

    drawButterfly(c, x, y, s, rot, spread, tint, alpha) {
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      c.globalAlpha = alpha;

      const glow = c.createRadialGradient(0, 0, 0, 0, 0, s * 2.6);
      glow.addColorStop(0, tint ? "rgba(120,205,255,0.20)" : "rgba(90,180,255,0.24)");
      glow.addColorStop(1, "rgba(40,100,255,0)");
      c.fillStyle = glow;
      c.beginPath();
      c.arc(0, 0, s * 2.6, 0, TAU);
      c.fill();

      const ww = s * 1.05 * spread;
      const wh = s * 1.12;
      const edge = Math.max(1, s * 0.055);
      const topCol = tint ? ["#d8f4ff", "#64b4ff", "#2349b8", "#101a5e"] : ["#bff2ff", "#48b6ff", "#1c5be0", "#0b1e6e"];
      const botCol = tint ? ["#9fe2ff", "#3f9cff", "#1b3fb0", "#0a1450"] : ["#a6ebff", "#3aa4ff", "#1a45c4", "#081654"];

      for (let side = -1; side <= 1; side += 2) {
        // Fore wing (upper)
        let grd = c.createLinearGradient(0, -wh, side * ww * 1.3, wh * 0.2);
        grd.addColorStop(0, topCol[0]);
        grd.addColorStop(0.32, topCol[1]);
        grd.addColorStop(0.72, topCol[2]);
        grd.addColorStop(1, topCol[3]);
        c.fillStyle = grd;
        c.beginPath();
        c.moveTo(0, -wh * 0.10);
        c.bezierCurveTo(side * ww * 0.55, -wh * 1.02, side * ww * 1.52, -wh * 0.94, side * ww * 1.34, -wh * 0.24);
        c.bezierCurveTo(side * ww * 1.18, wh * 0.00, side * ww * 0.58, wh * 0.05, 0, wh * 0.06);
        c.closePath();
        c.fill();
        c.strokeStyle = "rgba(6,10,30,0.85)";
        c.lineWidth = edge;
        c.stroke();

        // Hind wing (lower)
        grd = c.createLinearGradient(0, wh * 0.05, side * ww * 1.1, wh * 1.0);
        grd.addColorStop(0, botCol[0]);
        grd.addColorStop(0.38, botCol[1]);
        grd.addColorStop(0.78, botCol[2]);
        grd.addColorStop(1, botCol[3]);
        c.fillStyle = grd;
        c.beginPath();
        c.moveTo(0, wh * 0.03);
        c.bezierCurveTo(side * ww * 1.02, wh * 0.04, side * ww * 1.32, wh * 0.50, side * ww * 0.86, wh * 0.94);
        c.bezierCurveTo(side * ww * 0.56, wh * 1.22, side * ww * 0.16, wh * 0.86, 0, wh * 0.50);
        c.closePath();
        c.fill();
        c.stroke();

        // Iridiscent white edge dots
        c.fillStyle = "rgba(244,252,255,0.82)";
        c.beginPath();
        c.arc(side * ww * 1.04, -wh * 0.56, s * 0.048, 0, TAU);
        c.fill();
        c.beginPath();
        c.arc(side * ww * 0.90, wh * 0.62, s * 0.042, 0, TAU);
        c.fill();
        c.beginPath();
        c.arc(side * ww * 1.16, -wh * 0.34, s * 0.032, 0, TAU);
        c.fill();
      }

      // Body
      c.fillStyle = "rgba(9,12,24,0.95)";
      c.beginPath();
      c.ellipse(0, wh * 0.06, s * 0.10, s * 0.52, 0, 0, TAU);
      c.fill();

      // Antennae
      c.strokeStyle = "rgba(9,12,24,0.82)";
      c.lineWidth = Math.max(1, s * 0.032);
      c.beginPath();
      c.moveTo(-s * 0.04, -s * 0.38);
      c.quadraticCurveTo(-s * 0.28, -s * 0.82, -s * 0.34, -s * 0.96);
      c.stroke();
      c.beginPath();
      c.moveTo(s * 0.04, -s * 0.38);
      c.quadraticCurveTo(s * 0.28, -s * 0.82, s * 0.34, -s * 0.96);
      c.stroke();

      c.restore();
    }

    drawPetal(c, x, y, size, rot, alpha, bright) {
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      const g = c.createLinearGradient(0, -size, 0, size);
      if (bright) {
        g.addColorStop(0, "rgba(255,104,128,0.96)");
        g.addColorStop(0.6, "rgba(226,36,62,0.95)");
        g.addColorStop(1, "rgba(92,6,18,0.92)");
      } else {
        g.addColorStop(0, "rgba(206,24,48,0.96)");
        g.addColorStop(0.6, "rgba(158,10,30,0.95)");
        g.addColorStop(1, "rgba(64,4,12,0.92)");
      }
      c.globalAlpha = alpha;
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, -size);
      c.bezierCurveTo(size * 0.95, -size * 0.45, size * 0.72, size * 0.72, 0, size);
      c.bezierCurveTo(-size * 0.72, size * 0.72, -size * 0.95, -size * 0.45, 0, -size);
      c.closePath();
      c.fill();
      c.strokeStyle = "rgba(255,176,186,0.20)";
      c.lineWidth = Math.max(0.6, size * 0.10);
      c.beginPath();
      c.moveTo(0, -size * 0.66);
      c.quadraticCurveTo(size * 0.24, 0, 0, size * 0.64);
      c.stroke();
      c.restore();
    }

    render(cloud, butterfly, motes, petals, t, dt, userYaw, userPitch, userZoom, autoZoomEnabled) {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const u = Math.min(w, h);
      const cx = w * 0.5;
      const cy = h * 0.47;

      // Background
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = this.bgGrad || "#000";
      ctx.fillRect(0, 0, w, h);

      let cam;
      if (autoZoomEnabled) {
        cam = this.cameraAt(t);
      } else {
        cam = { yaw: 0, pitch: 0, zoom: 1.0, tx: 0, ty: -0.1, roll: 0 };
      }

      const baseZoom = clamp(0.92 + (cam.zoom - 1.0) * 0.56, 0.9, 1.65);
      const breath = 1 + 0.012 * Math.sin(t * 1.15) + 0.004 * Math.sin(t * 2.2 + 0.7);
      const zoom = baseZoom * breath * userZoom;
      const roll = cam.roll * 0.25 + 0.004 * Math.sin(t * 0.7 + 2.0);
      const panX = (userYaw * 0.58 - cam.tx * 0.46) * w;
      const panY = (userPitch * 0.42 + cam.ty * 0.085) * h;
      const reveal = smoothstep(0.0, 1.0, (t - 0.30) / 1.35);

      // Bouquet photo
      if (this.imgReady && this.img) {
        const iw = this.img.naturalWidth || 2200;
        const ih = this.img.naturalHeight || 1467;
        const fit = Math.max(w / iw, h / ih);
        const scale = fit * zoom * (0.955 + 0.045 * reveal);
        const dw = iw * scale;
        const dh = ih * scale;
        const maxX = Math.max(0, (dw - w) * 0.5 + w * 0.05);
        const maxY = Math.max(0, (dh - h) * 0.5 + h * 0.05);
        const px = clamp(panX, -maxX, maxX);
        const py = clamp(panY, -maxY, maxY);

        ctx.save();
        ctx.globalAlpha = reveal;
        ctx.translate(cx + px, cy + py);
        ctx.rotate(roll);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(this.img, -dw * 0.5, -dh * 0.5, dw, dh);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else {
        // Soft placeholder before the photo finishes loading
        ctx.fillStyle = "rgba(120,10,24,0.18)";
        ctx.beginPath();
        ctx.arc(cx, cy, u * 0.30 * reveal, 0, TAU);
        ctx.ellipse(cx, cy, u * 0.30 * reveal, u * 0.34 * reveal, 0, 0, TAU);
        ctx.fill();
      }

      // Breathing warm glow (additive)
      if (this.bloomOn && this.glowGrad) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = (this.lowFX ? 0.4 : 0.62) + 0.20 * Math.sin(t * 1.15) + 0.08 * Math.sin(t * 2.6 + 1.1);
        ctx.fillStyle = this.glowGrad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      // Vignette for depth and for readable closing text
      if (this.vignette) {
        ctx.fillStyle = this.vignette;
        ctx.fillRect(0, 0, w, h);
      }

      // Floating motes
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        const cyc = ((t * m.spd + m.phase) % 1 + 1) % 1;
        const mx = (m.x + Math.sin(t * 0.5 + m.ph) * 0.03 + m.drift * cyc) * w;
        const my = (1.06 - cyc * 1.16) * h;
        const a = Math.sin(cyc * Math.PI) * (0.28 + 0.22 * Math.sin(t * 1.7 + m.ph));
        if (a <= 0.01) continue;
        const r = Math.max(1, m.rad * u);
        ctx.globalAlpha = a;
        ctx.fillStyle = m.warm ? "#ffd9c4" : "#ff9bb0";
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Falling rose petals
      const petalSize = u;
      for (let i = 0; i < this.petals.length; i++) {
        const p = this.petals[i];
        const cyc = ((t * p.spd + p.phase) % 1 + 1) % 1;
        const x = cx + p.bx * w + Math.sin(t * p.swaySpd + p.swayPh) * w * 0.05 + Math.sin(t * 0.37 + p.phase * 9) * w * 0.015;
        const y = -0.07 * h + cyc * 1.16 * h;
        const fade = smoothstep(0.0, 0.08, cyc) * (1 - smoothstep(0.86, 1.0, cyc)) * 0.9;
        const rot = t * p.spin + p.swayPh;
        this.drawPetal(ctx, x, y, p.size * petalSize * 1.55, rot, fade, p.bright);
      }

      // Morpho butterflies: keep circling around the outside of the bouquet
      for (let i = 0; i < this.butterflies.length; i++) {
        const b = this.butterflies[i];
        const tt = t * b.sp + b.ph;
        const x = cx + b.rx * w + Math.cos(tt) * b.w * w * 0.55;
        const y = cy + b.ry * h * 0.9 + Math.sin(tt * 1.27) * b.h * h * 0.55 + Math.sin(t * 0.8 + b.ph) * h * 0.012;
        const size = u * b.size * (0.94 + 0.06 * Math.sin(t * 1.3 + b.ph));
        const spread = 0.34 + 0.66 * Math.abs(Math.cos(t * 9.2 + b.ph));
        const tilt = Math.sin(t * 0.9 + b.ph) * 0.24 + Math.sin(t * 1.7 + b.ph * 1.3) * 0.05;
        this.drawButterfly(ctx, x, y, size, tilt, spread, b.tint, 0.96);
      }

      // Fade in from black at the start of each cycle
      if (t < 1.4) {
        ctx.fillStyle = `rgba(0,0,0,${(1 - reveal) * 0.92})`;
        ctx.fillRect(0, 0, w, h);
      }
    }
  }

  // Bootstrap scene & interactive controls
  const canvas = document.getElementById("stage");
  const apologyBox = document.getElementById("apology");
  const apologyTextEl = document.getElementById("apology-text");
  // Typewriter reveal for the closing message. Each character is its own span;
  // the caret follows the last typed character.
  const APOLOGY_TYPE_MS = 48;
  const APOLOGY_WORD_PAUSE_MS = 190;
  const APOLOGY_START_DELAY_MS = 380;
  let apologyChars = [];
  let apologyCaret = null;
  let apologyTimer = 0;

  function buildApology(msg) {
    apologyChars = [];
    apologyCaret = null;
    if (!apologyTextEl) return;
    if (typeof apologyTextEl.replaceChildren !== "function") {
      apologyTextEl.textContent = msg;
      return;
    }
    const words = msg.trim().split(/\s+/);
    const frag = document.createDocumentFragment();
    let firstWord = null;
    words.forEach((word) => {
      const wordSpan = document.createElement("span");
      wordSpan.className = "apology-word" + (/^(bibil|sempro)[.,!?]*$/i.test(word) ? " accent" : "");
      for (let i = 0; i < word.length; i++) {
        const ch = document.createElement("span");
        ch.className = "apology-ch";
        ch.textContent = word[i];
        wordSpan.appendChild(ch);
        apologyChars.push({ el: ch, lastInWord: i === word.length - 1 });
      }
      if (!firstWord) firstWord = wordSpan;
      frag.appendChild(wordSpan);
    });
    apologyTextEl.replaceChildren(frag);
    if (apologyChars.length) {
      apologyCaret = document.createElement("span");
      apologyCaret.className = "apology-caret";
      apologyCaret.setAttribute("aria-hidden", "true");
      firstWord.insertBefore(apologyCaret, apologyChars[0].el);
    }
  }

  function placeApologyCaret(chEl) {
    if (!apologyCaret || !chEl.parentNode) return;
    if (chEl.nextSibling) {
      chEl.parentNode.insertBefore(apologyCaret, chEl.nextSibling);
    } else {
      chEl.parentNode.appendChild(apologyCaret);
    }
  }

  function typeApology() {
    if (!apologyChars.length) return;
    clearTimeout(apologyTimer);
    let i = 0;
    function tick() {
      if (i >= apologyChars.length) {
        if (apologyCaret) apologyCaret.classList.add("done");
        return;
      }
      const item = apologyChars[i++];
      item.el.classList.add("typed");
      placeApologyCaret(item.el);
      apologyTimer = setTimeout(tick, APOLOGY_TYPE_MS + (item.lastInWord ? APOLOGY_WORD_PAUSE_MS : 0));
    }
    apologyTimer = setTimeout(tick, APOLOGY_START_DELAY_MS);
  }

  function resetApology() {
    clearTimeout(apologyTimer);
    for (let i = 0; i < apologyChars.length; i++) {
      apologyChars[i].el.classList.remove("typed");
    }
    if (apologyCaret) {
      apologyCaret.classList.remove("done");
      if (apologyChars.length) {
        apologyChars[0].el.parentNode.insertBefore(apologyCaret, apologyChars[0].el);
      }
    }
  }

  if (apologyTextEl) {
    let msg = "Terimalah ini Bibil Sebagai Permintaan Maaf Ku dan Selamat Atas Seminar Proposalnya";
    if (typeof URLSearchParams !== "undefined" && window.location && window.location.search) {
      const customMsg = new URLSearchParams(window.location.search).get("msg");
      if (customMsg) msg = customMsg;
    }
    buildApology(msg);
  }

  const cloud = buildBouquetCloud();
  const butterfly = new ButterflyFlock();
  const motes = new AmbientMotes(65);
  const petals = new FallingPetals(10);
  // WebGL 3D renderer (smooth lit model, drag to rotate). Photo fallback for old browsers.
  let renderer;
  if (WebGLBouquetRenderer.isSupported()) {
    renderer = new WebGLBouquetRenderer(canvas, cloud);
  } else {
    renderer = new PhotoBouquetRenderer(canvas);
  }

  let simT = 0;
  let started = false;
  let paused = false;
  let autoZoom = true;
  let userYaw = 0;
  let userPitch = 0;
  let userZoom = 1.0;

  let dragging = false;
  let lastX = 0, lastY = 0;

  let resizeTimer = 0;
  function scheduleResize() {
    if (resizeTimer) return;
    resizeTimer = setTimeout(() => {
      resizeTimer = 0;
      renderer.resize();
    }, 90);
  }
  window.addEventListener("resize", scheduleResize);
  window.addEventListener("orientationchange", () => setTimeout(scheduleResize, 150));
  if (window.visualViewport) window.visualViewport.addEventListener("resize", scheduleResize);

  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    userYaw += (e.clientX - lastX) * 0.006;
    userPitch = clamp(userPitch + (e.clientY - lastY) * 0.005, -0.75, 0.75);
    lastX = e.clientX;
    lastY = e.clientY;
  });
  canvas.addEventListener("pointerup", () => { dragging = false; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    userZoom = clamp(userZoom * factor, 0.5, 4.0);
  }, { passive: false });

  const btnReplay = document.getElementById("btn-replay");
  const btnZoom = document.getElementById("btn-zoom");
  const btnPause = document.getElementById("btn-pause");

  btnReplay.addEventListener("click", () => {
    simT = 0;
    butterfly.dust = [];
    userYaw = 0;
    userPitch = 0;
    userZoom = 1.0;
    if (apologyBox) apologyBox.classList.remove("visible");
    resetApology();
  });
  btnZoom.addEventListener("click", () => {
    autoZoom = !autoZoom;
    btnZoom.textContent = `Auto Camera: ${autoZoom ? "ON" : "OFF"}`;
  });
  btnPause.addEventListener("click", () => {
    paused = !paused;
    btnPause.textContent = paused ? "Play" : "Pause";
  });

  const introEl = document.getElementById("intro");
  const envelopeEl = document.getElementById("envelope");
  const introBtn = document.getElementById("intro-btn");

  // Background music: "Perfect" instrumental (Ed Sheeran), local file.
  // Put perfect_instrumental.mp3 next to index.html.
  const bgm = document.getElementById("bgm");
  const btnMusic = document.getElementById("btn-music");
  const BGM_READ = 0.18; // soft volume while the letter is read
  const BGM_READ_DONE = 0.42; // lifts a little after the estimated reading time
  const BGM_FULL = 0.7;
  let bgmReady = Boolean(bgm);
  let musicOn = true;
  let musicFadeId = 0;
  let bgmAuto = false; // when true, the loop sets volume from camera motion

  function fadeBgm(target, seconds, done) {
    if (!bgmReady || !bgm) return;
    bgmAuto = false;
    cancelAnimationFrame(musicFadeId);
    const from = bgm.volume;
    const t0 = performance.now();
    const dur = Math.max(100, seconds * 1000);
    function step(now) {
      const k = Math.min(1, (now - t0) / dur);
      bgm.volume = Math.max(0, Math.min(1, from + (target - from) * k));
      if (k < 1) {
        musicFadeId = requestAnimationFrame(step);
      } else if (typeof done === "function") {
        done();
      }
    }
    musicFadeId = requestAnimationFrame(step);
  }

  function playBgm() {
    if (!bgmReady || !bgm || !musicOn) return;
    const p = bgm.play();
    if (p && typeof p.catch === "function") p.catch(() => { });
  }

  if (bgm) {
    bgm.addEventListener("error", () => {
      bgmReady = false;
      if (btnMusic) btnMusic.style.display = "none";
    });
  }
  if (btnMusic && !bgm) btnMusic.style.display = "none";
  if (btnMusic) {
    btnMusic.addEventListener("click", () => {
      musicOn = !musicOn;
      btnMusic.textContent = `Music: ${musicOn ? "ON" : "OFF"}`;
      if (!bgmReady || !bgm) return;
      if (musicOn) {
        playBgm();
        if (started) {
          fadeBgm(BGM_FULL, 1.0, () => { bgmAuto = true; });
        } else {
          fadeBgm(readDone ? BGM_READ_DONE : BGM_READ, 1.0);
        }
      } else {
        fadeBgm(0, 0.4, () => { try { bgm.pause(); } catch (e) { } });
      }
    });
  }

  // Estimate how long the letter takes to read (about 150 words per minute, plus 2s to react).
  const READ_WPM = 150;
  const READ_START_MS = 2000;
  const READ_MIN_MS = 6000;
  let readDone = false;
  let readTimer = 0;
  function estimateReadingMs() {
    const letterEl = document.querySelector("#envelope .env-letter");
    const text = letterEl ? letterEl.textContent.trim() : "";
    const words = text ? text.split(/\s+/).filter(Boolean).length : 15;
    return Math.max(READ_MIN_MS, READ_START_MS + (words / READ_WPM) * 60000);
  }

  function openEnvelope() {
    if (!introEl || introEl.classList.contains("opened")) return;
    introEl.classList.add("opened");
    // "Perfect" starts softly while the letter is read. It loops, so it never runs out.
    if (bgm && bgmReady && musicOn) {
      bgm.volume = 0;
      try { bgm.currentTime = 0; } catch (e) { }
      playBgm();
      fadeBgm(BGM_READ, 2.5);
    }
    clearTimeout(readTimer);
    readTimer = setTimeout(() => {
      readDone = true;
      if (!started && musicOn && bgm && bgmReady) {
        fadeBgm(BGM_READ_DONE, 3.0);
      }
    }, estimateReadingMs());
    if (introBtn) {
      setTimeout(() => { try { introBtn.focus(); } catch (e) { } }, 900);
    }
  }

  function startExperience() {
    if (started) return;
    if (introEl && !introEl.classList.contains("opened")) return;
    started = true;
    simT = 0;
    butterfly.dust = [];
    clearTimeout(readTimer);
    readDone = true;
    // The song keeps playing; it rises to full volume and follows the camera motion.
    if (bgm && bgmReady && musicOn) {
      playBgm();
      fadeBgm(BGM_FULL, 2.0, () => { bgmAuto = true; });
    }
    if (introEl) {
      introEl.classList.add("started");
      setTimeout(() => {
        if (introEl.parentNode) introEl.parentNode.removeChild(introEl);
      }, 1000);
    }
  }

  if (envelopeEl) {
    envelopeEl.addEventListener("click", openEnvelope);
    envelopeEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openEnvelope();
      }
    });
  }
  if (introBtn) introBtn.addEventListener("click", startExperience);

  let lastTs = performance.now();
  let frameEmaMs = 16;
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0.0, (now - lastTs) / 1000));
    lastTs = now;

    if (!started) {
      requestAnimationFrame(loop);
      return;
    }

    // Adaptive quality: step down effects when frames get slow, step back up when smooth.
    frameEmaMs = frameEmaMs * 0.9 + dt * 1000 * 0.1;
    if (!renderer.lowFX && frameEmaMs > 30) {
      renderer.lowFX = true;
    } else if (renderer.lowFX && frameEmaMs < 19) {
      renderer.lowFX = false;
    }
    renderer.bloomOn = !(renderer.lowFX && frameEmaMs > 44);
    // Weak device? Drop the 2x canvas backing to 1x before anything else.
    if (renderer.renderScale > 1 && frameEmaMs > 36) {
      renderer.setRenderScale(1);
    }

    if (!paused) {
      simT += dt;
      if (simT >= CYCLE_DURATION) {
        simT = 0;
        butterfly.dust = [];
      }
    }

    if (apologyBox && apologyBox.classList) {
      if (simT >= 1.6) {
        if (!apologyBox.classList.contains("visible")) {
          apologyBox.classList.add("visible");
          typeApology();
        }
      } else if (apologyBox.classList.contains("visible")) {
        apologyBox.classList.remove("visible");
        resetApology();
      }
    }

    // Match music volume to the camera motion (stronger during close-up glides).
    if (bgmAuto && musicOn && bgm && bgmReady && !paused) {
      const camNow = renderer.cameraAt(simT);
      const ahead = 0.35;
      const camNext = renderer.cameraAt(simT + ahead);
      const dZoom = Math.abs(camNext.zoom - camNow.zoom) / ahead;
      const dYaw = Math.abs(camNext.yaw - camNow.yaw) / ahead;
      const dPitch = Math.abs(camNext.pitch - camNow.pitch) / ahead;
      const dMove = Math.hypot(camNext.tx - camNow.tx, camNext.ty - camNow.ty) / ahead;
      const speed = dZoom * 0.45 + dYaw * 0.5 + dPitch * 0.55 + dMove * 0.28;
      const speedNorm = clamp((speed - 0.12) / 0.4, 0, 1);
      const closeNorm = clamp((camNow.zoom - 1.0) / 1.1, 0, 1);
      const energy = clamp(0.65 * speedNorm + 0.35 * closeNorm, 0, 1);
      const target = 0.45 + 0.28 * energy;
      bgm.volume += (target - bgm.volume) * Math.min(1, dt * 1.8);
    }

    renderer.render(cloud, butterfly, motes, petals, simT, paused ? 0 : dt, userYaw, userPitch, userZoom, autoZoom);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
