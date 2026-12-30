// Curves: a graph from dark (left) to bright (right). Where the line is lifted that part of the photo gets brighter, or gets more of the colour.
export const straight = () => ({ all: [[0, 0], [1, 1]], red: [[0, 0], [1, 1]], green: [[0, 0], [1, 1]], blue: [[0, 0], [1, 1]], rich: 100 });
const LINES = { all: 'Light', red: 'Red', green: 'Green', blue: 'Blue' }, MOST = 12;
const isStraight = l => l.length === 2 && !l[0][0] && !l[0][1] && l[1][0] === 1 && l[1][1] === 1;
export const curved = c => Object.keys(LINES).some(k => !isStraight(c[k]));

// A smooth line through the points that never swings past them (monotone cubic, after Fritsch and Carlson)
export function smooth(points) {
  const n = points.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) {
    if (!d[i]) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = Math.hypot(a, b); if (s > 3) { m[i] = 3 * a / s * d[i]; m[i + 1] = 3 * b / s * d[i]; }
  }
  return x => {
    if (x <= points[0][0]) return points[0][1]; if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0; while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0], t = (x - points[i][0]) / h, u = t * t, v = u * t;
    return Math.max(0, Math.min(1, (2 * v - 3 * u + 1) * points[i][1] + (v - 2 * u + t) * h * m[i] + (3 * u - 2 * v) * points[i + 1][1] + (v - u) * h * m[i + 1]));
  };
}
// All four lines as 256 steps, for the graphics chip
export function table(c) {
  const f = ['red', 'green', 'blue', 'all'].map(k => smooth(c[k])), out = new Float32Array(1024);
  for (let i = 0; i < 256; i++) for (let k = 0; k < 4; k++) out[i * 4 + k] = f[k](i / 255);
  return out;
}

// app: { $, state, start, end, remember, changed, fill }
export function setupCurves(app) {
  const { $ } = app, graph = $('graph'), svg = graph.querySelector('svg');
  let line = 'all', chosen = null, held = null;
  $('lines').innerHTML = Object.entries(LINES).map(([k, n]) => `<button data-c="${k}" aria-label="${n}" title="${n}"><i></i></button>`).join('');
  const points = () => app.state().curves[line];
  const put = p => { app.state().curves = { ...app.state().curves, [line]: p }; app.changed(); };
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  // Points keep their order, with a small gap between them
  const moved = (i, x, y) => { const p = points(); return p.map((q, j) => j === i ? [clamp(x, i ? p[i - 1][0] + .02 : 0, i < p.length - 1 ? p[i + 1][0] - .02 : 1), clamp(y)] : q); };
  const middle = i => i > 0 && i < points().length - 1;
  const remove = i => { if (!middle(i)) return; app.remember(); chosen = null; put(points().filter((_, j) => j !== i)); };

  let tapped = { t: 0, i: -1 };
  graph.addEventListener('pointerdown', e => {
    if (e.button || held) return; e.preventDefault(); graph.focus({ preventScroll: true });
    const b = svg.getBoundingClientRect(), x = clamp((e.clientX - b.left) / b.width), y = 1 - (e.clientY - b.top) / b.height, near = e.pointerType === 'mouse' ? 14 : 24, p = points();
    let i = -1, best = near; p.forEach((q, j) => { const d = Math.hypot((q[0] - x) * b.width, (q[1] - y) * b.height); if (d < best) { best = d; i = j; } });
    if (i >= 0 && tapped.i === i && e.timeStamp - tapped.t < 400 && middle(i)) { tapped = { t: 0, i: -1 }; return remove(i); }
    tapped = { t: e.timeStamp, i };
    if (i < 0) { // a new point, on the line where it was touched
      const after = p.findIndex(q => q[0] > x); if (p.length >= MOST || after < 1 || x - p[after - 1][0] < .02 || p[after][0] - x < .02) return;
      app.start(); i = after; put([...p.slice(0, i), [x, smooth(p)(x)], ...p.slice(i)]);
    }
    chosen = i; held = { id: e.pointerId, i, x, y, from: points()[i] }; graph.setPointerCapture(e.pointerId); paint();
  });
  graph.addEventListener('pointermove', e => {
    if (held?.id !== e.pointerId) return; const b = svg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = 1 - (e.clientY - b.top) / b.height;
    if (!held.going) { if (Math.hypot((x - held.x) * b.width, (y - held.y) * b.height) < 3) return; held.going = true; tapped.i = -1; app.start(); }
    put(moved(held.i, held.from[0] + x - held.x, held.from[1] + y - held.y));
  });
  for (const t of ['pointerup', 'pointercancel']) graph.addEventListener(t, e => { if (held?.id === e.pointerId) { held = null; app.end(); } });
  graph.addEventListener('keydown', e => {
    if (chosen === null) return; const go = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, .01], ArrowDown: [0, -.01] }[e.key], p = points()[chosen];
    if (go) { e.preventDefault(); app.remember(); put(moved(chosen, p[0] + go[0], p[1] + go[1])); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(chosen); }
  });
  for (const b of $('lines').children) b.onclick = () => { line = b.dataset.c; chosen = null; paint(); };
  $('pointGone').onclick = () => remove(chosen);
  $('lineGone').onclick = () => { app.remember(); chosen = null; put(straight()[line]); };
  $('rich').addEventListener('input', e => { app.start(); app.state().curves = { ...app.state().curves, rich: +e.target.value }; app.changed(); }); $('rich').addEventListener('change', app.end);

  function paint() {
    const c = app.state().curves, p = c[line], f = smooth(p); if (chosen !== null && !p[chosen]) chosen = null;
    let d = ''; for (let i = 0; i <= 100; i++) d += (i ? 'L' : 'M') + i + ' ' + (100 - f(i / 100) * 100).toFixed(2);
    svg.innerHTML = '<path class="grid" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100M0 100L100 0"/><path class="under" d="' + d + '"/><path class="line" d="' + d + '"/>' + p.map((q, i) => `<circle cx="${q[0] * 100}" cy="${100 - q[1] * 100}" r="2.7"${i === chosen ? ' class="on"' : ''}/>`).join('');
    graph.dataset.c = line; graph.setAttribute('aria-label', LINES[line] + ' curve. Tap to add a point, or use the arrow keys to move the chosen point.');
    for (const b of $('lines').children) { b.setAttribute('aria-pressed', b.dataset.c === line); b.classList.toggle('on', !isStraight(c[b.dataset.c])); }
    $('pointGone').disabled = chosen === null || !middle(chosen); $('lineGone').disabled = isStraight(p);
    $('richRow').hidden = line !== 'all'; const r = $('rich'); r.value = c.rich; r.previousElementSibling.querySelector('output').textContent = c.rich; app.fill(r);
  }
  return { paint, get hint() { return { all: 'Lift the line to brighten, lower it to darken. The left is the shadows and the right is the highlights.', red: 'Lift the line for more red, lower it for blue-green.', green: 'Lift the line for more green, lower it for pink.', blue: 'Lift the line for more blue, lower it for yellow.' }[line] + ' Tap the graph to add a point. Double-tap a point to remove it.'; } };
}
