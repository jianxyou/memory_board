// Handwriting on the board (12/02). The person writes with the marker; the strokes stay as their own ink, the model
// reads them (one call: what is written, and what it means for the robot), and the robot's reading is shown small
// beside the ink, where one tap corrects it. These helpers turn strokes into the picture the model reads, into the
// ink a line carries, and say the reading in the robot's short form ("10:20 · keys → front door").
import { getStroke } from '../vendor/perfect-freehand.js';
import { fmt, OBJECTS, SPOTS, ROOMS } from './world.js';

// strokes: [{pts: [[x, y, pressure], ...], pen}] in board px
export function inkBox(strokes) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const st of strokes) for (const [x, y] of st.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}

// what the model is shown: black strokes on white, letters about 100 px tall, as plain round lines (no marker texture)
export function inkPNG(strokes, box = inkBox(strokes)) {
  const pad = 16, w = Math.max(8, box.x1 - box.x0), h = Math.max(8, box.y1 - box.y0);
  let s = Math.max(1, Math.min(5, 100 / Math.max(h, 12)));     // 12/03: tiny writing is enlarged up to 5x (was 3x: 8 px letters came out 24 px tall)
  if (w * s + 2 * pad > 1400) s = (1400 - 2 * pad) / w;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * s + 2 * pad); c.height = Math.ceil(h * s + 2 * pad);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#111'; g.fillStyle = '#111'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(2.5, 3.2 * Math.sqrt(Math.min(s, 3)));
  const X = x => pad + (x - box.x0) * s, Y = y => pad + (y - box.y0) * s;
  for (const st of strokes) {
    const P = st.pts;
    if (P.length < 2 || Math.hypot(P[P.length - 1][0] - P[0][0], P[P.length - 1][1] - P[0][1]) < 1.5 && P.length < 4) {
      g.beginPath(); g.arc(X(P[0][0]), Y(P[0][1]), g.lineWidth * 0.7, 0, 2 * Math.PI); g.fill(); continue;   // a dot
    }
    g.beginPath(); g.moveTo(X(P[0][0]), Y(P[0][1]));
    for (const p of P.slice(1)) g.lineTo(X(p[0]), Y(p[1]));
    g.stroke();
  }
  return c.toDataURL('image/png');
}

// a marker stroke as a filled outline (perfect-freehand); with a pen the real pressure sets the width
export function outline(pts, size = 4.2, pen = false) {
  const P = pts.length === 1 ? [pts[0], [pts[0][0] + 0.6, pts[0][1] + 0.4, pts[0][2]]] : pts;
  let len = 0; for (let k = 1; k < P.length; k++) len += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
  // the ends taper like a felt tip, but never more than a fifth of the stroke each (a short crossbar stays visible)
  const o = getStroke(P, { size, thinning: pen ? 0.6 : 0.5, smoothing: 0.6, streamline: 0.45, simulatePressure: !pen,
                           start: { taper: Math.min(size * 1.4, len * 0.2), cap: true }, end: { taper: Math.min(3, len * 0.2), cap: true } });
  if (o.length < 3) return '';
  let d = 'M' + o[0][0].toFixed(1) + ',' + o[0][1].toFixed(1) + ' Q';
  for (let k = 0; k < o.length; k++) { const a = o[k], b = o[(k + 1) % o.length]; d += a[0].toFixed(1) + ',' + a[1].toFixed(1) + ' ' + ((a[0] + b[0]) / 2).toFixed(1) + ',' + ((a[1] + b[1]) / 2).toFixed(1) + ' '; }
  return d + 'Z';
}

// the ink a line carries: the strokes moved to their own box (the line scales it to its row)
let inkN = 0;
export function inkFromStrokes(strokes, box = inkBox(strokes)) {
  const pad = 3, d = strokes.map(st => outline(st.pts.map(p => [p[0] - box.x0 + pad, p[1] - box.y0 + pad, p[2] ?? 0.5]), 4.2, st.pen)).join(' ');
  return { id: 'ink' + (++inkN) + '-' + Math.round(box.x0) + '-' + Math.round(box.y0), d, w: Math.round(box.x1 - box.x0 + 2 * pad), h: Math.round(box.y1 - box.y0 + 2 * pad),
           n: strokes.length };
}
export function inkSVG(ink, width, height) {
  return `<svg class="inksvg" viewBox="0 0 ${ink.w} ${ink.h}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" aria-hidden="true"><path d="${ink.d}" fill="currentColor"/></svg>`;
}

// the robot's reading, in its own short form: what it will do, not what you wrote
//   x: a parsed note {type, verb, obj, to, due, spot} or a memory entry {kind, ...}
export function readingOf(x) {
  if (!x) return '';
  if (x.type === 'none') return 'not a task or a place';
  if (x.type === 'location' || x.kind === 'loc') return x.spot && SPOTS[x.spot] ? OBJECTS[x.obj].label + ' on the ' + SPOTS[x.spot].label : OBJECTS[x.obj].label + ': ?';
  // "by 10:20" (the robot may do it early) and "at 10:20" (not before) change what the robot does, so the reading says which
  const by = x.kind === 'order' ? !!x.by : !!x.byTime;
  const due = x.asap ? 'now · ' : x.due != null ? (by ? 'by ' : 'at ') + fmt(x.due) + ' · ' : '';
  if (x.verb === 'water') return due + 'water the plants';
  if (x.verb === 'look') return 'look in the ' + ROOMS[SPOTS[x.to].room].label.toLowerCase();
  return due + (x.obj ? OBJECTS[x.obj].label : 'something') + ' → ' + (SPOTS[x.to] ? SPOTS[x.to].label : '?');
}
