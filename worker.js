// Finds the people in a photo. Runs on the viewer's own device: the photo never leaves it.
// Model: MODNet (Apache-2.0), run by ONNX Runtime Web (MIT).
import * as ort from './ort.mjs';

const FILES = [['ort.wasm', 14848852], ['portrait.onnx', 12984781]];
const TOTAL = FILES.reduce((s, f) => s + f[1], 0);

async function load() {
  const got = [0, 0];
  const bufs = await Promise.all(FILES.map(async ([name], i) => {
    const res = await fetch(new URL(name, import.meta.url));
    if (!res.ok) throw new Error(name + ' ' + res.status);
    const parts = [], reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got[i] += value.length;
      postMessage({ type: 'progress', value: Math.min(1, (got[0] + got[1]) / TOTAL) });
    }
    return new Blob(parts);
  }));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await bufs[0].arrayBuffer();
  const s = await ort.InferenceSession.create(new Uint8Array(await bufs[1].arrayBuffer()), { executionProviders: ['wasm'] });
  postMessage({ type: 'ready' });
  return s;
}
const session = load();
session.catch(e => postMessage({ type: 'failed', message: String(e && e.message || e) }));

// Shrink by averaging, straight into the -1..1 planar layout the model wants
function toInput(px, w, h, W, H) {
  const out = new Float32Array(3 * W * H), n = W * H;
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W));
      let r = 0, g = 0, b = 0, c = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
        const k = (j * w + i) * 4; r += px[k]; g += px[k + 1]; b += px[k + 2]; c++;
      }
      const o = y * W + x;
      out[o] = r / c / 127.5 - 1; out[o + n] = g / c / 127.5 - 1; out[o + 2 * n] = b / c / 127.5 - 1;
    }
  }
  return out;
}

function enlarge(a, W, H, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(H - 1, Math.max(0, (y + .5) * H / h - .5)), y0 = fy | 0, y1 = Math.min(H - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(W - 1, Math.max(0, (x + .5) * W / w - .5)), x0 = fx | 0, x1 = Math.min(W - 1, x0 + 1), tx = fx - x0;
      out[y * w + x] = (a[y0 * W + x0] * (1 - tx) + a[y0 * W + x1] * tx) * (1 - ty) + (a[y1 * W + x0] * (1 - tx) + a[y1 * W + x1] * tx) * ty;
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

// Guided filter: pull the model's soft outline onto the real edges in the photo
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
  const ma = box(a, w, h, r), mb = box(b, w, h, r), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    // Leave places the model is sure about, away from any outline, alone
    const sure = mp[i] < .01 || mp[i] > .99;
    const v = sure ? p[i] : ma[i] * I[i] + mb[i];
    out[i] = Math.max(0, Math.min(1, v)) * 255 + .5;
  }
  return out;
}

onmessage = async ({ data: { id, px, w, h } }) => {
  try {
    const s = await session;
    const k = Math.min(512 / Math.min(w, h), 1024 / Math.max(w, h));
    const W = Math.max(32, Math.round(w * k / 32) * 32), H = Math.max(32, Math.round(h * k / 32) * 32);
    const feeds = { [s.inputNames[0]]: new ort.Tensor('float32', toInput(px, w, h, W, H), [1, 3, H, W]) };
    const t = (await s.run(feeds))[s.outputNames[0]];
    const mask = refine(px, enlarge(t.data, W, H, w, h), w, h, Math.max(2, Math.round(Math.max(w, h) / 200)), 1e-2);
    let sum = 0; for (let i = 0; i < mask.length; i += 7) sum += mask[i];
    postMessage({ type: 'mask', id, mask, cover: sum * 7 / 255 / mask.length }, [mask.buffer]);
  } catch (e) { postMessage({ type: 'error', id, message: String(e && e.message || e) }); }
};
