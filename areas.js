// Areas: a circle, a line, a painted shape, the people or the background, each with light and colour settings of its own.
// Places are measured from 0 to 1 across and down the photo. Sizes are measured against its longer side.
export const MOST = 8;
export const TYPES = {
  circle: { name: 'Circle', icon: '<circle cx="12" cy="12" r="8"/>', tip: 'Drag the circle to move it. Pull its edge to resize it, or a dot on the edge to stretch it.' },
  line: { name: 'Line', icon: '<path d="M4 12h16M4 6h16M4 18h16" stroke-dasharray="1 4"/><path d="M4 12h16"/>', tip: 'Drag the middle line to move it, the round handle to tilt it, or an outer line to change how softly it fades.' },
  brush: { name: 'Brush', icon: '<path d="M20 4L10 14M10 14c-3-1-5 1-5 3s-1 3-2 3c3 1 9 1 9-3 0-1-1-2-2-3z"/>', tip: 'Paint over the part you want to change.' },
  people: { name: 'People', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-7 8-7s8 2 8 7"/>', tip: 'Everyone the app found. If it missed a part, paint it with Keep sharp in the Blur tab.' },
  background: { name: 'Background', icon: '<path d="M3 3h18v18H3z"/><circle cx="12" cy="10" r="3"/><path d="M6 21c0-4 2-6 6-6s6 2 6 6"/>', tip: 'Everything behind the people.' },
};
export const SLIDERS = [
  { id: 'exposure', name: 'Brightness' }, { id: 'contrast', name: 'Contrast' }, { id: 'highlights', name: 'Highlights' }, { id: 'shadows', name: 'Shadows' },
  { id: 'warmth', name: 'Warmth' }, { id: 'tint', name: 'Tint' }, { id: 'saturation', name: 'Saturation' }, { id: 'definition', name: 'Definition' },
  { id: 'sharpness', name: 'Sharpness', low: 0 }, { id: 'mist', name: 'Mist', low: 0 },
];
// Each quick effect is only a set of slider positions
export const EFFECTS = [
  { name: 'Brighter', set: { exposure: 45, shadows: 12 } },
  { name: 'Darker', set: { exposure: -60 } },
  { name: 'Warm glow', set: { exposure: 32, warmth: 75, mist: 26 } },
  { name: 'Misty', set: { mist: 55, definition: -25, saturation: -10 } },
  { name: 'Stand out', set: { exposure: 8, contrast: 26, saturation: 24, definition: 35, sharpness: 25 } },
];

let count = 0;
const make = type => ({ id: ++count, type, set: {}, flip: false, x: .5, y: .5, fade: type === 'line' ? .12 : .5, rx: .22, ry: .22, angle: Math.PI / 2, paint: null });
export const copy = a => ({ ...a, set: { ...a.set } });

// app: { $, state, view, size, start, remember, undoLast, draw, fill, waiting, peopleFound }
export function setupAreas(app) {
  const { $ } = app, svg = $('shape'), stage = $('stage');
  let open = false, chosen = null, red = false, brush = 'paint', drag = null;
  const list = () => app.state().areas, area = () => list().find(a => a.id === chosen);
  const scale = () => { const { w, h } = app.size(), v = app.view(), long = Math.max(w, h) * v.s; return { w: w * v.s, h: h * v.s, long, x: v.x, y: v.y }; };
  const centre = a => { const k = scale(); return { x: k.x + a.x * k.w, y: k.y + a.y * k.h }; };
  const grid = () => { const { w, h } = app.size(), k = Math.min(1, 1024 / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
  const painting = () => open && area()?.type === 'brush' && brush !== 'move';
  const radius = () => { const { w, h } = app.size(), v = app.view(), k = $('paintSize').value / 100; return k * k * Math.max(w, h) * .16 * Math.min(1, v.min / v.s * 2) + 3; };

  $('newArea').innerHTML = Object.entries(TYPES).map(([k, t]) => `<button data-t="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${t.icon}</svg>${t.name}</button>`).join('');
  $('effects').innerHTML = EFFECTS.map(e => `<button>${e.name}</button>`).join('');
  $('areaSliders').innerHTML = SLIDERS.map(s => `<div class="row"><div class="top"><label for="a-${s.id}">${s.name}</label><button class="val" data-a="${s.id}" aria-label="Put ${s.name} back"></button></div><input type="range" id="a-${s.id}" min="${s.low ?? -100}" max="100" value="0"></div>`).join('');

  for (const b of $('newArea').children) b.onclick = () => {
    const type = b.dataset.t, same = list().find(a => a.type === type);
    if (app.waiting()) return app.note('Still finding the person. Try again in a moment.');
    if (type === 'people' || type === 'background') {
      if (same) { pick(same.id); return; }
      if (!app.peopleFound()) return app.note('No people were found in this photo. Paint them in with Keep sharp in the Blur tab, or use a brush here.');
    }
    if (list().length >= MOST) return app.note(`A photo can have up to ${MOST} areas. Delete one to add another.`);
    app.remember();
    const a = make(type), [W, H] = grid(); if (type === 'brush') { a.paint = { data: new Uint8Array(W * H), n: 0 }; brush = 'paint'; }
    app.state().areas.push(a); pick(a.id);
  };
  function pick(id) { chosen = id; red = true; paint(); app.draw(); }
  $('areaRed').onclick = () => { red = !red; paint(); app.draw(); };
  $('areaFlip').onclick = () => { app.remember(); area().flip = !area().flip; red = true; paint(); app.draw(); };
  $('areaDelete').onclick = () => { app.remember(); const s = app.state(); s.areas = s.areas.filter(a => a.id !== chosen); chosen = s.areas.at(-1)?.id ?? null; red = false; paint(); app.draw(); };
  [...$('effects').children].forEach((b, i) => { b.onclick = () => { app.remember(); area().set = { ...EFFECTS[i].set }; red = false; paint(); app.draw(); }; });
  for (const s of SLIDERS) {
    const el = $('a-' + s.id);
    el.addEventListener('input', () => { app.start(); area().set[s.id] = +el.value; red = false; paint(); app.draw(); });
    el.addEventListener('change', app.end);
    document.querySelector(`[data-a="${s.id}"]`).onclick = () => { app.remember(); delete area().set[s.id]; paint(); app.draw(); };
  }
  $('areaFade').addEventListener('input', e => { app.start(); area().fade = +e.target.value / 100; red = true; paint(); app.draw(); });
  $('areaFade').addEventListener('change', app.end);
  $('paintSize').addEventListener('input', () => sizes());
  for (const b of $('paintTools').children) b.onclick = () => { brush = b.dataset.b; if (brush !== 'move') red = true; paint(); app.draw(); };
  function sizes() { const el = $('paintSize'); el.previousElementSibling.querySelector('output').textContent = el.value; app.fill(el); }

  // Bring the panel and the handles up to date
  function paint() {
    if (!area()) chosen = list().at(-1)?.id ?? null;
    const a = area(), all = list(), type = a && TYPES[a.type];
    $('areaList').innerHTML = ''; $('areaList').hidden = !all.length;
    all.forEach(q => {
      const b = document.createElement('button'), alike = all.filter(o => o.type === q.type);
      b.textContent = TYPES[q.type].name + (alike.length > 1 ? ' ' + (alike.indexOf(q) + 1) : '');
      b.setAttribute('aria-pressed', q === a); b.onclick = () => pick(q.id); $('areaList').append(b);
    });
    $('areaTip').textContent = a ? type.tip : 'Choose a shape to change just one part of the photo.';
    $('areaEdit').hidden = !a; stage.classList.toggle('brush', !!painting()); if (!painting() && open) $('ring').hidden = true;
    if (a) {
      const drawn = a.type === 'brush', shape = a.type === 'circle' || a.type === 'line';
      $('paintTools').hidden = $('paintSizeRow').hidden = !drawn; $('areaFadeRow').hidden = a.type !== 'circle'; $('areaFlip').hidden = !shape && !drawn;
      for (const b of $('paintTools').children) b.setAttribute('aria-pressed', b.dataset.b === brush);
      $('areaRed').setAttribute('aria-pressed', red); $('areaFlip').setAttribute('aria-pressed', a.flip);
      const f = $('areaFade'); f.value = Math.round(a.fade * 100); f.previousElementSibling.querySelector('output').textContent = f.value; app.fill(f);
      for (const s of SLIDERS) { const v = a.set[s.id] || 0, el = $('a-' + s.id), b = document.querySelector(`[data-a="${s.id}"]`); el.value = v; app.fill(el); b.textContent = v; b.disabled = !v; }
      [...$('effects').children].forEach((b, i) => { const e = EFFECTS[i].set; b.setAttribute('aria-pressed', SLIDERS.every(s => (a.set[s.id] || 0) === (e[s.id] || 0))); });
      sizes();
    }
    handles();
  }

  // The outline and dots drawn over the photo
  function ends(a) { // where a line's handles are, on the screen
    const k = scale(), c = centre(a), nx = Math.cos(a.angle), ny = Math.sin(a.angle), far = Math.hypot(k.w, k.h) * 1.5, turn = Math.min(90, Math.min(k.w, k.h) * .3);
    return { c, nx, ny, far, off: a.fade * k.long, knob: { x: c.x - ny * turn, y: c.y + nx * turn } };
  }
  function handles() {
    svg.innerHTML = ''; if (!open || !app.view()) return;
    const add = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); svg.append(e); };
    const outline = (tag, at) => { add(tag, { ...at, class: 'under' }); add(tag, { ...at, class: 'over' }); };
    const k = scale();
    for (const a of list()) {
      if (a.type !== 'circle' && a.type !== 'line') continue;
      const c = centre(a);
      if (a.id !== chosen) { add('circle', { cx: c.x, cy: c.y, r: 7, class: 'pin' }); continue; }
      if (a.type === 'circle') {
        const rx = a.rx * k.long, ry = a.ry * k.long; outline('ellipse', { cx: c.x, cy: c.y, rx, ry });
        for (const [x, y] of [[rx, 0], [-rx, 0], [0, ry], [0, -ry]]) add('circle', { cx: c.x + x, cy: c.y + y, r: 7, class: 'dot' });
      } else {
        const e = ends(a);
        for (const t of [-1, 0, 1]) { const x = c.x + e.nx * e.off * t, y = c.y + e.ny * e.off * t; outline('line', { x1: x - e.ny * e.far, y1: y + e.nx * e.far, x2: x + e.ny * e.far, y2: y - e.nx * e.far, 'stroke-dasharray': t ? '6 6' : 'none' }); }
        add('circle', { cx: e.knob.x, cy: e.knob.y, r: 9, class: 'dot' });
      }
      add('circle', { cx: c.x, cy: c.y, r: 9, class: 'middle' });
    }
  }

  // What a finger or the mouse has taken hold of, as a function that follows it
  function hold(p, touch) {
    const near = touch ? 26 : 14, k = scale(), a = area(), away = q => Math.hypot(p.sx - q.x, p.sy - q.y), bound = v => Math.max(0, Math.min(1, v));
    const move = (a, from = { x: a.x, y: a.y }) => q => { a.x = bound(from.x + (q.sx - p.sx) / k.w); a.y = bound(from.y + (q.sy - p.sy) / k.h); };
    if (a?.type === 'circle') {
      const c = centre(a), dx = p.sx - c.x, dy = p.sy - c.y, rx = a.rx * k.long, ry = a.ry * k.long, d = Math.hypot(dx / rx, dy / ry), least = 14 / k.long;
      const gap = Math.abs(d - 1) * Math.hypot(dx, dy) / Math.max(d, .01);
      if (gap < near && Math.hypot(dx, dy) > Math.min(rx, ry) * .5) {
        const old = { rx: a.rx, ry: a.ry }, size = v => Math.max(least, Math.min(2, v));
        if (away({ x: c.x + Math.sign(dx) * rx, y: c.y }) < near) return q => { a.rx = size(old.rx + (Math.abs(q.sx - c.x) - Math.abs(dx)) / k.long); };
        if (away({ x: c.x, y: c.y + Math.sign(dy) * ry }) < near) return q => { a.ry = size(old.ry + (Math.abs(q.sy - c.y) - Math.abs(dy)) / k.long); };
        return q => { const f = Math.hypot((q.sx - c.x) / rx, (q.sy - c.y) / ry) / d; a.rx = size(old.rx * f); a.ry = size(old.ry * f); };
      }
      if (d < 1) return move(a);
    }
    if (a?.type === 'line') {
      const e = ends(a), t = (p.sx - e.c.x) * e.nx + (p.sy - e.c.y) * e.ny;
      if (away(e.knob) < near) return q => { a.angle = Math.atan2(q.sy - e.c.y, q.sx - e.c.x) - Math.PI / 2; };
      if (Math.abs(t) < near && Math.abs(t) <= Math.abs(Math.abs(t) - e.off) + 4 || away(e.c) < near) return move(a);
      if (Math.abs(Math.abs(t) - e.off) < near) return q => { a.fade = Math.max(.005, Math.min(1, Math.abs((q.sx - e.c.x) * e.nx + (q.sy - e.c.y) * e.ny) / k.long)); };
    }
    for (const o of list()) if (o !== a && (o.type === 'circle' || o.type === 'line') && away(centre(o)) < near) { pick(o.id); return move(o); }
    return null;
  }

  function dab(a, x, y) {
    const [W, H] = grid(), { w } = app.size(), k = W / w, r = Math.max(1.5, radius() * k), up = brush === 'paint', m = a.paint.data; x *= k; y *= k;
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(W, Math.ceil(x + r) + 1), y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(H, Math.ceil(y + r) + 1);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const d = Math.hypot(i + .5 - x, j + .5 - y) / r; if (d >= 1) continue;
      const t = d < .35 ? 1 : (1 - d) / .65, v = t * t * (3 - 2 * t) * 255, o = j * W + i;
      m[o] = up ? Math.max(m[o], v) : Math.min(m[o], 255 - v);
    }
    a.paint.n++;
  }
  const onPhoto = p => { const v = app.view(); return { x: (p.sx - v.x) / v.s, y: (p.sy - v.y) / v.s }; };

  return {
    paint, handles,
    show(on) { open = on; if (on) { red = false; paint(); } else { handles(); stage.classList.remove('brush'); $('ring').hidden = true; } },
    reset() { chosen = null; red = false; drag = null; paint(); },
    get brush() { return painting() ? radius() : 0; },
    get busy() { return !!drag; },
    get red() { return open && red ? list().findIndex(a => a.id === chosen) : -1; },
    get grid() { return grid(); },
    // These answer true when the areas have used the touch, so the photo should not move
    down(p, e) {
      if (!open || app.waiting() || e.button) return false;
      if (painting()) {
        app.remember(); const a = area(); a.paint = { data: a.paint.data.slice(), n: 0 }; red = true;
        let last = onPhoto(p); dab(a, last.x, last.y);
        drag = { begun: true, go(q) { const to = onPhoto(q), n = Math.ceil(Math.hypot(to.x - last.x, to.y - last.y) / (radius() * .25)) || 1; for (let i = 1; i <= n; i++) dab(a, last.x + (to.x - last.x) * i / n, last.y + (to.y - last.y) * i / n); last = to; } };
        paint(); app.draw(); return true;
      }
      const go = hold(p, e.pointerType !== 'mouse'); if (!go) return false;
      drag = { from: p, go }; return true;
    },
    move(p) {
      if (!drag) return false;
      if (!drag.begun) { if (Math.hypot(p.sx - drag.from.sx, p.sy - drag.from.sy) < 3) return true; app.remember(); drag.begun = true; red = true; paint(); }
      drag.go(p); handles(); app.draw(); return true;
    },
    up() { if (drag?.begun) paint(); drag = null; },
    // A second finger means zoom, so take back what the first one did
    cancel() { if (drag?.begun) app.undoLast(); drag = null; },
  };
}
