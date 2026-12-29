// The Erase tab: brush over an object in red, and eraser-worker.js fills in what was probably behind it.
// Each filled piece is a patch { x, y, img } laid over the opened photo, so undo only has to take patches off again.
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const TIPS = { paint: 'Brush over the whole object and a little past its edges, including its shadow. Then tap Erase. Background blur is hidden on this tab.', rub: 'Rub out any red that covers something you want to keep.', move: 'Drag to move the photo. Pinch or scroll to zoom in for small things.' };

// app: { $, view, size, fill, note, waiting, gone, done, changed }
export function setupEraser(app) {
  const { $ } = app, stage = $('stage'), mark = $('mark'), ink = mark.getContext('2d', { willReadFrequently: true });
  let open = false, tool = 'paint', painted = false, busy = false, stroke = null, run = 0;
  let photo = null, full = null, laid = []; // the opened photo, a full-size copy with patches on it, and which patches those are

  /* The worker. It takes a lot of memory, so it goes away when it has not been used for a while */
  let worker = null, ready = false, idle, last = 0; const jobs = new Map();
  function begin() {
    clearTimeout(idle); if (worker) return; ready = false;
    const mine = worker = new Worker(new URL('eraser-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: m }) => {
      if (mine !== worker) return;
      if (m.type === 'progress') { if (busy && !ready) app.note('Getting the eraser ready. This is slower the first time.', { stay: true, bar: m.value }); }
      else if (m.type === 'ready') { ready = true; $('eraseFirst').hidden = true; if (busy) say(); }
      else if (m.type === 'filled') { jobs.get(m.id)?.ok(m.px); jobs.delete(m.id); }
      else if (jobs.has(m.id)) { jobs.get(m.id).no(new Error(m.message)); jobs.delete(m.id); }
      else stop(new Error(m.message)); // it could not load
    };
    worker.onerror = e => { if (mine === worker) stop(new Error(e.message || 'stopped')); };
    worker.postMessage({ type: 'load' });
  }
  function stop(why) { clearTimeout(idle); worker?.terminate(); worker = null; ready = false; for (const j of jobs.values()) j.no(why); jobs.clear(); }
  const rest = () => { clearTimeout(idle); idle = setTimeout(() => { if (!busy) stop(new Error('idle')); }, 60000); };
  const fill = d => new Promise((ok, no) => { begin(); const id = ++last; jobs.set(id, { ok, no }); worker.postMessage({ ...d, id }, [d.px.buffer, d.hole.buffer]); });
  const say = (n = 0, all = 1) => app.note(all > 1 ? `Erasing ${n + 1} of ${all}…` : 'Erasing… this can take up to half a minute.', { stay: true, bar: null });
  caches?.open('eraser-trial-1').then(c => c.keys()).then(k => { if (k.length) $('eraseFirst').hidden = true; }).catch(() => {});

  /* The full-size photo with its patches */
  function base() {
    if (full) return full;
    const k = Math.min(1, Math.sqrt(16.7e6 / (photo.width * photo.height)), 8192 / Math.max(photo.width, photo.height)); // iPads refuse bigger canvases
    full = canvas(Math.floor(photo.width * k), Math.floor(photo.height * k)); const g = full.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(photo, 0, 0, full.width, full.height); laid = []; return full;
  }
  const lay = p => { full.getContext('2d').drawImage(p.img, p.x, p.y); laid = [...laid, p]; };
  function sync(gone) { // true when the picture has changed
    const off = laid.filter(p => !gone.includes(p)), on = gone.filter(p => !laid.includes(p)); if (!off.length && !on.length) return false;
    const g = base().getContext('2d');
    for (const { x, y, img } of [...off, ...on]) {
      g.save(); g.beginPath(); g.rect(x, y, img.width, img.height); g.clip();
      g.drawImage(photo, 0, 0, full.width, full.height); for (const p of gone) g.drawImage(p.img, p.x, p.y); g.restore();
    }
    laid = [...gone]; return true;
  }

  /* Brushing */
  const radius = () => { const { w, h } = app.size(), v = app.view(), k = $('eraseSize').value / 100; return k * k * Math.max(w, h) * .12 * Math.min(1, v.min / v.s * 2) + 2; };
  const onPhoto = p => { const v = app.view(); return [(p.sx - v.x) / v.s, (p.sy - v.y) / v.s]; };
  function dab(a, b) {
    ink.globalCompositeOperation = tool === 'rub' ? 'destination-out' : 'source-over'; ink.strokeStyle = '#ff3b2a'; ink.lineCap = ink.lineJoin = 'round'; ink.lineWidth = radius() * 2;
    ink.beginPath(); ink.moveTo(...onPhoto(a)); const [x, y] = onPhoto(b); ink.lineTo(x + .01, y); ink.stroke();
  }
  function look() { const d = ink.getImageData(0, 0, mark.width, mark.height).data; painted = false; for (let i = 3; i < d.length; i += 4) if (d[i] > 127) { painted = true; break; } buttons(); }
  function buttons() { $('erase').disabled = $('eraseClear').disabled = busy || !painted; }
  function wipe() { ink.clearRect(0, 0, mark.width, mark.height); painted = false; buttons(); }
  function choose(t) {
    tool = t; for (const b of $('eraseTools').children) b.setAttribute('aria-pressed', b.dataset.e === t);
    $('eraseTip').textContent = TIPS[t]; if (open) { stage.classList.toggle('brush', t !== 'move'); $('ring').hidden = true; }
  }
  for (const b of $('eraseTools').children) b.onclick = () => choose(b.dataset.e);
  const sized = () => { const el = $('eraseSize'); el.previousElementSibling.querySelector('output').textContent = el.value; app.fill(el); };
  $('eraseSize').addEventListener('input', sized); $('eraseClear').onclick = wipe;

  /* Erasing. Separate marks are filled one at a time, each as close up as possible */
  function islands() {
    const w = mark.width, h = mark.height, d = ink.getImageData(0, 0, w, h).data, on = new Uint8Array(w * h), seen = new Uint8Array(w * h), out = [], stack = [];
    for (let i = 0; i < on.length; i++) on[i] = d[i * 4 + 3] > 100 ? 1 : 0;
    const near = Math.max(3, Math.round(Math.max(w, h) * .008));
    for (let s = 0; s < on.length; s++) {
      if (!on[s] || seen[s]) continue; const b = { x0: w, y0: h, x1: 0, y1: 0 }; stack.push(s); seen[s] = 1; let n = 0;
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = i / w | 0; n++;
        if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, y < h - 1 ? i + w : -1]) if (j >= 0 && on[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
      if (n > 3) out.push(b);
    }
    const over = (a, b) => a.x0 - near <= b.x1 && b.x0 - near <= a.x1 && a.y0 - near <= b.y1 && b.y0 - near <= a.y1;
    for (let go = true; go;) {
      go = false;
      for (let i = 0; i < out.length && !go; i++) for (let j = i + 1; j < out.length; j++) if (over(out[i], out[j]) || out.length > 6) {
        const a = out[i], b = out[j]; out[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }; out.splice(j, 1); go = true; break;
      }
    }
    return out;
  }
  async function patch(b) {
    const W = full.width, H = full.height, k = W / mark.width, grow = Math.max(3, Math.round(Math.max(W, H) * .0015));
    const x0 = Math.max(0, Math.floor(b.x0 * k) - grow * 3), y0 = Math.max(0, Math.floor(b.y0 * k) - grow * 3), x1 = Math.min(W, Math.ceil((b.x1 + 1) * k) + grow * 3), y1 = Math.min(H, Math.ceil((b.y1 + 1) * k) + grow * 3);
    const side = Math.max(512, Math.ceil(Math.max(x1 - x0, y1 - y0) * 1.9)), w = Math.min(W, side), h = Math.min(H, side);
    const X = Math.max(0, Math.min(W - w, Math.round((x0 + x1 - w) / 2))), Y = Math.max(0, Math.min(H - h, Math.round((y0 + y1 - h) / 2)));
    // The brushed shape at full size, a touch bigger, with a soft edge
    const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }), put = (dx, dy) => g.drawImage(mark, X / k, Y / k, w / k, h / k, dx, dy, w, h);
    for (let a = 0; a < 12; a++) put(Math.cos(a * Math.PI / 6) * grow, Math.sin(a * Math.PI / 6) * grow); put(0, 0);
    const shape = g.getImageData(0, 0, w, h).data, hole = new Uint8Array(w * h); for (let i = 0; i < hole.length; i++) hole[i] = shape[i * 4 + 3] > 8 ? 1 : 0;
    g.clearRect(0, 0, w, h); g.drawImage(full, X, Y, w, h, 0, 0, w, h);
    const px = await fill({ px: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer), hole, w, h });
    for (let i = 3; i < px.length; i += 4) px[i] = shape[i];
    const img = canvas(x1 - x0, y1 - y0); img.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), X - x0, Y - y0);
    return { x: x0, y: y0, img };
  }
  $('erase').onclick = async () => {
    if (app.waiting()) return app.note('Still finding the person. Try again in a moment.');
    if (busy || !painted) return;
    const mine = ++run, made = []; busy = true; $('ring').hidden = true; buttons(); app.changed(); say();
    await new Promise(r => setTimeout(r, 30));
    try {
      base(); const all = islands();
      for (let n = 0; n < all.length; n++) { if (n) say(n, all.length); const p = await patch(all[n]); if (mine !== run) return; made.push(p); lay(p); }
      await app.done(made, touched(), () => mine === run); if (mine !== run) return;
      wipe(); app.note('');
    } catch (e) {
      if (mine !== run) return; console.error(e); sync(app.gone()); stop(e);
      app.note('The eraser could not finish. Check the internet connection, close other tabs and try again.', { stay: true });
    }
    busy = false; buttons(); app.changed(); rest();
  };
  // Which pixels of the preview were filled, with a small margin
  function touched() {
    const c = canvas(mark.width, mark.height), g = c.getContext('2d'), r = Math.max(3, Math.max(c.width, c.height) * .004);
    for (let a = 0; a < 12; a++) g.drawImage(mark, Math.cos(a * Math.PI / 6) * r, Math.sin(a * Math.PI / 6) * r); g.drawImage(mark, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, out = new Uint8Array(c.width * c.height); for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 8 ? 1 : 0; return out;
  }
  sized(); choose('paint'); buttons();

  return {
    sync,
    get full() { return full; }, get open() { return open; }, get busy() { return busy; },
    get brush() { return open && !busy && tool !== 'move' ? radius() : 0; },
    reset(bitmap, w, h) { run++; busy = false; stroke = null; photo = bitmap; if (full) full.width = full.height = 1; full = null; laid = []; mark.width = w; mark.height = h; wipe(); choose('paint'); },
    show(on) { open = on; mark.hidden = !on; if (on) choose(tool); },
    hide(on) { mark.style.visibility = on ? 'hidden' : ''; },
    place(transform) { mark.style.transform = transform; },
    // These answer true when the eraser has used the touch, so the photo should not move
    down(p, e) { if (!open || busy || tool === 'move' || app.waiting() || e.button) return false; begin(); rest(); stroke = { last: p, before: ink.getImageData(0, 0, mark.width, mark.height) }; dab(p, p); return true; },
    move(p) { if (!stroke) return false; dab(stroke.last, p); stroke.last = p; return true; },
    up() { if (stroke) { stroke = null; look(); } },
    cancel() { if (stroke) { ink.putImageData(stroke.before, 0, 0); stroke = null; look(); } }, // a second finger means zoom
  };
}
