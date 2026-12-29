// Fills in the part of a photo that was brushed over. Runs on the viewer's own device: the photo never leaves it.
// LaMa (Apache-2.0) imagines what is behind the object at 512 x 512, then fine grain is copied from similar parts of the same photo.
import * as ort from './ort.mjs';

const N = 512, FILES = [['ort.wasm', 14848852], ['eraser.onnx', 51516961]], TOTAL = FILES.reduce((s, f) => s + f[1], 0), KEEP = 'eraser-trial-1'; // the name is from the trial, so that devices that tried it need not download again

async function load() {
  const got = [0, 0], store = await caches.open(KEEP).catch(() => null);
  const bufs = await Promise.all(FILES.map(async ([name], i) => {
    const url = new URL(name, import.meta.url), big = name === 'eraser.onnx';
    let res = big && await store?.match(url).catch(() => null); const kept = !!res;
    if (!res) { res = await fetch(url); if (!res.ok) throw new Error(name + ' ' + res.status); }
    const parts = [], reader = res.body.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got[i] += value.length; postMessage({ type: 'progress', value: Math.min(1, (got[0] + got[1]) / TOTAL) }); }
    const blob = new Blob(parts); if (blob.size !== FILES[i][1]) throw new Error(name + ' incomplete');
    if (big && !kept) await store?.put(url, new Response(blob)).catch(() => {});
    return new Uint8Array(await blob.arrayBuffer());
  }));
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = bufs[0].buffer;
  return ort.InferenceSession.create(bufs[1], { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false });
}
let session; const ready = () => session ??= load().then(s => { postMessage({ type: 'ready' }); return s; }, e => { session = null; throw e; });

// Average each block of the big picture into one small pixel. Brushed-over pixels are left out where possible.
function shrink(px, hole, w, h) {
  const sum = new Float32Array(N * N * 3), n = new Float32Array(N * N), any = new Uint8Array(N * N);
  if (w >= N && h >= N) {
    const X = new Int32Array(w); for (let x = 0; x < w; x++) X[x] = x * N / w | 0;
    for (let y = 0, i = 0; y < h; y++) { const row = (y * N / h | 0) * N; for (let x = 0; x < w; x++, i++) { const o = row + X[x]; if (hole[i]) { any[o] = 1; continue; } sum[o * 3] += px[i * 4]; sum[o * 3 + 1] += px[i * 4 + 1]; sum[o * 3 + 2] += px[i * 4 + 2]; n[o]++; } }
    for (let o = 0; o < N * N; o++) if (n[o]) for (let c = 0; c < 3; c++) sum[o * 3 + c] /= n[o];
  } else for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { // small photos are enlarged instead
    const o = y * N + x, fx = Math.max(0, Math.min(w - 1, (x + .5) * w / N - .5)), fy = Math.max(0, Math.min(h - 1, (y + .5) * h / N - .5)), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), u = fx - x0, v = fy - y0;
    for (const [a, b, k] of [[x0, y0, (1 - u) * (1 - v)], [x1, y0, u * (1 - v)], [x0, y1, (1 - u) * v], [x1, y1, u * v]]) { const i = b * w + a; if (k > .01 && hole[i]) any[o] = 1; for (let c = 0; c < 3; c++) sum[o * 3 + c] += px[i * 4 + c] * k; }
  }
  return { low: sum, any };
}

// The model redraws the known part too, with colours that are slightly off. Measure that around the hole and spread it smoothly
// across the hole, so the filled part does not show as a faint patch.
function drift(low, got, any) {
  const levels = []; let n = N, v = new Float32Array(N * N * 3), k = new Float32Array(N * N);
  for (let o = 0; o < N * N; o++) if (!any[o]) { k[o] = 1; for (let c = 0; c < 3; c++) v[o * 3 + c] = Math.max(-20, Math.min(20, low[o * 3 + c] - got[c * N * N + o] * 255)); }
  for (;;) { // shrink, counting only known pixels
    levels.push({ n, v, k }); if (n === 1) break; const m = n >> 1, V = new Float32Array(m * m * 3), K = new Float32Array(m * m);
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const o = y * m + x, p = y * 2 * n + x * 2; for (const q of [p, p + 1, p + n, p + n + 1]) { K[o] += k[q] / 4; for (let c = 0; c < 3; c++) V[o * 3 + c] += v[q * 3 + c] * k[q]; } if (K[o]) for (let c = 0; c < 3; c++) V[o * 3 + c] /= K[o] * 4; }
    n = m; v = V; k = K;
  }
  for (let l = levels.length - 2; l >= 0; l--) { // grow back, filling the unknown from the smaller copy
    const a = levels[l], b = levels[l + 1];
    for (let y = 0; y < a.n; y++) for (let x = 0; x < a.n; x++) {
      const o = y * a.n + x; if (a.k[o] >= 1) continue; const fx = Math.max(0, Math.min(b.n - 1, x / 2 - .25)), fy = Math.max(0, Math.min(b.n - 1, y / 2 - .25)), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(b.n - 1, x0 + 1), y1 = Math.min(b.n - 1, y0 + 1), u = fx - x0, w = fy - y0;
      for (let c = 0; c < 3; c++) { const g = i => b.v[i * 3 + c], t = (g(y0 * b.n + x0) * (1 - u) + g(y0 * b.n + x1) * u) * (1 - w) + (g(y1 * b.n + x0) * (1 - u) + g(y1 * b.n + x1) * u) * w; a.v[o * 3 + c] = a.v[o * 3 + c] * a.k[o] + t * (1 - a.k[o]); }
    }
  }
  return levels[0].v;
}

// For small squares inside the hole, find the known square that looks most like it. Neighbours tend to copy from neighbours, which keeps the grain joined up.
const STEP = 8, SIDE = 16, G = N / STEP - 1;
function twins(low, any) {
  const bad = new Int32Array((N + 1) * (N + 1)); // running totals, to ask quickly if a square holds any of the hole
  for (let y = 0; y < N; y++) for (let x = 0, r = 0; x < N; x++) { r += any[y * N + x]; bad[(y + 1) * (N + 1) + x + 1] = bad[y * (N + 1) + x + 1] + r; }
  const holes = (x, y) => bad[(y + SIDE) * (N + 1) + x + SIDE] - bad[y * (N + 1) + x + SIDE] - bad[(y + SIDE) * (N + 1) + x] + bad[y * (N + 1) + x];
  const from = new Int32Array(G * G).fill(-1); let seed = 7; const rnd = () => (seed = seed * 1103515245 + 12345 & 0x7fffffff) / 0x7fffffff;
  const cost = (ax, ay, bx, by, best) => { let s = 0; for (let j = 1; j < SIDE; j += 3) { for (let i = 1; i < SIDE; i += 3) { const p = ((ay + j) * N + ax + i) * 3, q = ((by + j) * N + bx + i) * 3; for (let c = 0; c < 3; c++) { const d = low[p + c] - low[q + c]; s += d * d; } } if (s > best) return s; } return s; };
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
    const ax = gx * STEP, ay = gy * STEP; if (!holes(ax, ay)) continue;
    let best = Infinity, at = -1;
    const attempt = (x, y, k = 1) => { if (x < 0 || y < 0 || x > N - SIDE || y > N - SIDE || holes(x, y)) return; const s = cost(ax, ay, x, y, best / k) * k; if (s < best) { best = s; at = y * N + x; } };
    for (const [dx, dy] of [[-1, 0], [0, -1], [-1, -1], [1, -1]]) { const f = gx + dx < 0 || gx + dx >= G || gy + dy < 0 ? -1 : from[(gy + dy) * G + gx + dx]; if (f >= 0) attempt(f % N - dx * STEP, (f / N | 0) - dy * STEP, .7); }
    for (let t = 0; t < 260; t++) { const r = t < 160 ? 40 + t : N; attempt(Math.round(ax + (rnd() * 2 - 1) * r), Math.round(ay + (rnd() * 2 - 1) * r)); }
    from[gy * G + gx] = at;
  }
  return from;
}

async function fill({ px, hole, w, h }) {
  const s = await ready(), { low, any } = shrink(px, hole, w, h);
  const image = new Float32Array(3 * N * N), mask = new Float32Array(N * N);
  for (let o = 0; o < N * N; o++) { mask[o] = any[o]; for (let c = 0; c < 3; c++) image[c * N * N + o] = low[o * 3 + c] / 255; }
  const out = await s.run({ image: new ort.Tensor('float32', image, [1, 3, N, N]), mask: new ort.Tensor('float32', mask, [1, 1, N, N]) }), got = out.output.data;
  const off = drift(low, got, any);
  for (let o = 0; o < N * N; o++) if (any[o]) for (let c = 0; c < 3; c++) low[o * 3 + c] = Math.max(0, Math.min(255, got[c * N * N + o] * 255 + off[o * 3 + c]));
  out.output.dispose?.();

  // Back to full size, with the fine detail that the small picture could not hold
  const kx = N / w, ky = N / h, fine = Math.max(w, h) > N * 1.15, from = fine && twins(low, any), t = [0, 0, 0];
  const at = (x, y, r) => { x = Math.max(0, Math.min(N - 1.001, x)); y = Math.max(0, Math.min(N - 1.001, y)); const a = x | 0, b = y | 0, u = x - a, v = y - b, o = (b * N + a) * 3, q = o + N * 3, k0 = (1 - u) * (1 - v), k1 = u * (1 - v), k2 = (1 - u) * v, k3 = u * v; for (let c = 0; c < 3; c++) r[c] = low[o + c] * k0 + low[o + 3 + c] * k1 + low[q + c] * k2 + low[q + 3 + c] * k3; };
  const sx = w / N, sy = h / N, bell = d => { const q = 1 - Math.abs(d); return q <= 0 ? 0 : q * q * (3 - 2 * q); }, e = [0, 0, 0], res = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    if (!hole[i]) continue;
    const lx = (x + .5) * kx - .5, ly = (y + .5) * ky - .5; at(lx, ly, t); let r0 = t[0], r1 = t[1], r2 = t[2];
    if (fine) {
      const gx = Math.floor((lx - STEP) / STEP), gy = Math.floor((ly - STEP) / STEP); let d0 = 0, d1 = 0, d2 = 0, sq = 0;
      for (let b = gy; b < gy + 2; b++) for (let a = gx; a < gx + 2; a++) {
        if (a < 0 || b < 0 || a >= G || b >= G) continue; const f = from[b * G + a]; if (f < 0) continue;
        const k = bell((lx - a * STEP - STEP) / STEP) * bell((ly - b * STEP - STEP) / STEP); if (k < .004) continue;
        const X = Math.round(x + (f % N - a * STEP) * sx), Y = Math.round(y + ((f / N | 0) - b * STEP) * sy); if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X; if (hole[j]) continue; at((X + .5) * kx - .5, (Y + .5) * ky - .5, e);
        d0 += (px[j * 4] - e[0]) * k; d1 += (px[j * 4 + 1] - e[1]) * k; d2 += (px[j * 4 + 2] - e[2]) * k; sq += k * k;
      }
      const g = sq ? 1 / Math.sqrt(sq) : 0, m = Math.min(1.35, g); r0 += d0 * m; r1 += d1 * m; r2 += d2 * m; // mixing copies would flatten the grain, so lift it back
    }
    res[i * 4] = r0; res[i * 4 + 1] = r1; res[i * 4 + 2] = r2; res[i * 4 + 3] = 255;
  }
  return res;
}

onmessage = async ({ data }) => {
  try { if (data.type === 'load') await ready(); else { const t = performance.now(), res = await fill(data); postMessage({ type: 'filled', id: data.id, px: res, ms: performance.now() - t }, [res.buffer]); } }
  catch (e) { postMessage({ type: 'failed', id: data.id, message: String(e?.message ?? e) }); }
};
