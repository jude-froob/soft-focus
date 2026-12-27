// Finds the people in a photo. Runs on the viewer's own device: the photo never leaves it.
// Two models work together, run by ONNX Runtime Web (MIT):
// RTMDet-Ins (Apache-2.0) finds whole people in any pose, but only roughly. MODNet (Apache-2.0) draws fine outlines such as hair,
// but loses people who hug, face away or are far off.
import * as ort from './ort.mjs';

const FILES = [['ort.wasm', 14848852], ['portrait.onnx', 12984781], ['people.onnx', 12048596]];
const TOTAL = FILES.reduce((s, f) => s + f[1], 0);

async function load() {
  const got = FILES.map(() => 0);
  const bufs = await Promise.all(FILES.map(async ([name], i) => {
    const res = await fetch(new URL(name, import.meta.url)).catch(e => ({ status: e.message }));
    if (!res.ok && name === 'people.onnx') return null; // the app still works without it, less well
    if (!res.ok) throw new Error(name + ' ' + res.status);
    const parts = [], reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got[i] += value.length;
      postMessage({ type: 'progress', value: Math.min(1, got.reduce((a, b) => a + b) / TOTAL) });
    }
    return new Blob(parts);
  }));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await bufs[0].arrayBuffer();
  const start = async b => ort.InferenceSession.create(new Uint8Array(await b.arrayBuffer()), { executionProviders: ['wasm'] });
  const s = { fine: await start(bufs[1]), whole: bufs[2] && await start(bufs[2]).catch(() => null) };
  postMessage({ type: 'ready' });
  return s;
}
const session = load();
session.catch(e => postMessage({ type: 'failed', message: String(e && e.message || e) }));

// Shrink part of the photo by averaging, and hand each small pixel to "put"
function shrink(px, w, [cx, cy, cw, ch], W, H, put) {
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor(y * ch / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ch / H));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor(x * cw / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * cw / W));
      let r = 0, g = 0, b = 0, c = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
        const k = ((j + cy) * w + i + cx) * 4; r += px[k]; g += px[k + 1]; b += px[k + 2]; c++;
      }
      put(x, y, r / c, g / c, b / c);
    }
  }
}

// MODNet: a fine outline of the people inside one part of the photo
async function outline(s, px, w, h, crop) {
  const [cx, cy, cw, ch] = crop, k = Math.min(512 / Math.min(cw, ch), 1024 / Math.max(cw, ch));
  const W = Math.max(32, Math.round(cw * k / 32) * 32), H = Math.max(32, Math.round(ch * k / 32) * 32), n = W * H, a = new Float32Array(3 * n);
  shrink(px, w, crop, W, H, (x, y, r, g, b) => { const o = y * W + x; a[o] = r / 127.5 - 1; a[o + n] = g / 127.5 - 1; a[o + 2 * n] = b / 127.5 - 1; });
  const t = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', a, [1, 3, H, W]) }))[s.outputNames[0]];
  const part = enlarge(t.data, W, H, cw, ch); if (cw === w && ch === h) return part;
  const out = new Float32Array(w * h);
  for (let y = 0; y < ch; y++) out.set(part.subarray(y * cw, (y + 1) * cw), (y + cy) * w + cx);
  return out;
}

// RTMDet: how likely each place is to be part of a person, on a coarse grid. Null when there is nobody
const SIDE = 640, CELL = 8, GRID = SIDE / CELL;
async function whole(s, px, w, h) {
  const k = SIDE / Math.max(w, h), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), a = new Uint8Array(SIDE * SIDE * 4).fill(114);
  for (let i = 3; i < a.length; i += 4) a[i] = 255;
  shrink(px, w, [0, 0, w, h], W, H, (x, y, r, g, b) => { const o = (y * SIDE + x) * 4; a[o] = r; a[o + 1] = g; a[o + 2] = b; });
  const out = await s.run({ image: new ort.Tensor('uint8', a, [1, SIDE, SIDE, 4]) });
  const top = out.top.data, dist = out.dist.data, ker = out.kernels.data, feat = out.feat.data, n = GRID * GRID, boxes = [], people = [];
  for (let i = 0; i < top.length / 3; i++) {
    if (top[i * 3] < .3 || top[i * 3 + 1] !== 0) continue; // class 0 is a person
    // Candidates are numbered through three grids, of 8, 16 and 32 pixel cells
    let j = top[i * 3 + 2], step = 8; while (j >= (SIDE / step) ** 2) { j -= (SIDE / step) ** 2; step *= 2; }
    const g = SIDE / step, cx = j % g * step, cy = Math.floor(j / g) * step, d = dist.subarray(i * 4, i * 4 + 4), b = [cx - d[0], cy - d[1], cx + d[2], cy + d[3]];
    if (boxes.some(q => overlap(b, q) > .6)) continue; // the same person again
    boxes.push(b);
    // Each person comes with their own tiny network (10 to 8 to 8 to 1) that picks them out of the shared features
    const q = ker.subarray(i * 169, i * 169 + 169), m = new Float32Array(n), x = new Float32Array(10), u = new Float32Array(8), v = new Float32Array(8); let size = 0;
    for (let p = 0; p < n; p++) {
      x[0] = (cx - p % GRID * CELL) / (step * 8); x[1] = (cy - Math.floor(p / GRID) * CELL) / (step * 8);
      for (let c = 0; c < 8; c++) x[c + 2] = feat[c * n + p];
      for (let r = 0; r < 8; r++) { let t = q[152 + r]; for (let c = 0; c < 10; c++) t += q[r * 10 + c] * x[c]; u[r] = t > 0 ? t : 0; }
      for (let r = 0; r < 8; r++) { let t = q[160 + r]; for (let c = 0; c < 8; c++) t += q[80 + r * 8 + c] * u[c]; v[r] = t > 0 ? t : 0; }
      let t = q[168]; for (let c = 0; c < 8; c++) t += q[144 + c] * v[c];
      m[p] = 1 / (1 + Math.exp(-t)); if (m[p] > .5) size++;
    }
    people.push({ m, size });
  }
  const most = Math.max(0, ...people.map(p => p.size)); if (!most) return null;
  const all = new Float32Array(n);
  // Someone much smaller than the main person is a passer-by, or not a person at all
  for (const { m, size } of people) if (size >= most * .1) for (let p = 0; p < n; p++) if (m[p] > all[p]) all[p] = m[p];
  return { all, W, H };
}
function overlap(a, b) {
  const i = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
}

// W and H may be a part of the source, whose rows are "row" long
function enlarge(a, W, H, w, h, row = Math.ceil(W)) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const last = Math.ceil(H) - 1, fy = Math.min(last, Math.max(0, (y + .5) * H / h - .5)), y0 = fy | 0, y1 = Math.min(last, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const end = Math.ceil(W) - 1, fx = Math.min(end, Math.max(0, (x + .5) * W / w - .5)), x0 = fx | 0, x1 = Math.min(end, x0 + 1), tx = fx - x0;
      out[y * w + x] = (a[y0 * row + x0] * (1 - tx) + a[y0 * row + x1] * tx) * (1 - ty) + (a[y1 * row + x0] * (1 - tx) + a[y1 * row + x1] * tx) * ty;
    }
  }
  return out;
}

// Average over a (2r+1) square, at a cost that does not depend on r
function box(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0, c = 0; const o = y * w;
    for (let x = 0; x < Math.min(r, w); x++) { s += src[o + x]; c++; }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { s += src[o + x + r]; c++; }
      if (x - r - 1 >= 0) { s -= src[o + x - r - 1]; c--; }
      tmp[o + x] = s / c;
    }
  }
  const s = new Float64Array(w); let c = 0;
  for (let y = 0; y < Math.min(r, h); y++) { for (let x = 0; x < w; x++) s[x] += tmp[y * w + x]; c++; }
  for (let y = 0; y < h; y++) {
    if (y + r < h) { for (let x = 0; x < w; x++) s[x] += tmp[(y + r) * w + x]; c++; }
    if (y - r - 1 >= 0) { for (let x = 0; x < w; x++) s[x] -= tmp[(y - r - 1) * w + x]; c--; }
    for (let x = 0; x < w; x++) out[y * w + x] = s[x] / c;
  }
  return out;
}

// Guided filter: pull a model's soft outline onto the real edges in the photo
function refine(px, p, w, h, r, eps) {
  const n = w * h, I = new Float32Array(n), t = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11) / 255;
  const mI = box(I, w, h, r), mp = box(p, w, h, r);
  for (let i = 0; i < n; i++) t[i] = I[i] * p[i];
  const mIp = box(t, w, h, r);
  for (let i = 0; i < n; i++) t[i] = I[i] * I[i];
  const mII = box(t, w, h, r), a = mIp, b = mII;
  for (let i = 0; i < n; i++) {
    const k = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps);
    a[i] = k; b[i] = mp[i] - k * mI[i];
  }
  const ma = box(a, w, h, r), mb = box(b, w, h, r), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Leave places the model is sure about, away from any outline, alone
    const sure = mp[i] < .01 || mp[i] > .99;
    const v = sure ? p[i] : ma[i] * I[i] + mb[i];
    out[i] = Math.max(0, Math.min(1, v));
  }
  return out;
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
async function find(s, px, w, h) {
  const long = Math.max(w, h), snap = Math.max(2, Math.round(long / 200)), rough = s.whole && await whole(s.whole, px, w, h);
  if (!rough) return refine(px, await outline(s.fine, px, w, h, [0, 0, w, h]), w, h, snap, 1e-2);
  const k = CELL * long / SIDE; // photo pixels in one grid cell
  // MODNet does best when people fill the picture, so show it only the part they are in
  let x0 = GRID, y0 = GRID, x1 = 0, y1 = 0;
  for (let p = 0; p < rough.all.length; p++) if (rough.all[p] > .5) { const x = p % GRID, y = Math.floor(p / GRID); x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  const room = .12 * Math.max(x1 - x0, y1 - y0), cx = Math.max(0, Math.floor((x0 - room) * k)), cy = Math.max(0, Math.floor((y0 - room) * k));
  const crop = [cx, cy, Math.min(w, Math.ceil((x1 + room) * k)) - cx, Math.min(h, Math.ceil((y1 + room) * k)) - cy];
  const fine = refine(px, await outline(s.fine, px, w, h, crop), w, h, snap, 1e-2);
  const big = refine(px, enlarge(rough.all, w / k, h / k, w, h, GRID), w, h, Math.max(2, Math.round(long / 110)), 3e-3);
  // Compare the two on a small copy
  const S = Math.min(1, 512 / long), W = Math.max(1, Math.round(w * S)), H = Math.max(1, Math.round(h * S)), n = W * H, r = Math.max(3, Math.round(512 / 60));
  const R = enlarge(rough.all, w / k, h / k, W, H, GRID), inside = new Float32Array(n), differ = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; inside[i] = R[i] > .5 ? 1 : 0;
    differ[i] = (fine[Math.min(h - 1, (y + .5) / S | 0) * w + Math.min(w - 1, (x + .5) / S | 0)] > .5 ? 1 : 0) === inside[i] ? 0 : 1;
  }
  const near = box(inside, W, H, r), far = box(inside, W, H, 2 * r), maybe = box(R, W, H, Math.round(r / 3)), bad = box(differ, W, H, r);
  for (let i = 0; i < n; i++) { bad[i] = 1 - smooth(.12, .3, bad[i]); maybe[i] = smooth(.22, .4, maybe[i]); near[i] = smooth(.96, .99, near[i]); far[i] = smooth(0, .03, far[i]); }
  const up = a => enlarge(a, W, H, w, h), trust = up(box(bad, W, H, r)), half = up(maybe), deep = up(near), reach = up(far), out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    // Where they agree, the fine outline wins. Where they don't, the finder of whole people does
    let v = smooth(.25, .75, big[i]) * (1 - trust[i]) + fine[i] * trust[i];
    v = Math.max(v, fine[i] * half[i], deep[i]); // half-sure places the fine one is sure of, such as dark hair, and the middle of people
    out[i] = v * reach[i];
  }
  return out;
}

onmessage = async ({ data: { id, px, w, h } }) => {
  try {
    const a = await find(await session, px, w, h), mask = new Uint8Array(a.length);
    let sum = 0; for (let i = 0; i < a.length; i++) { mask[i] = a[i] * 255 + .5; sum += mask[i]; }
    postMessage({ type: 'mask', id, mask, cover: sum / 255 / mask.length }, [mask.buffer]);
  } catch (e) { postMessage({ type: 'error', id, message: String(e && e.message || e) }); }
};
