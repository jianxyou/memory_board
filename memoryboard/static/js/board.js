// The whiteboard. Everything the robot remembers is a line of marker on it; the tools in the tray act on the lines.
//   hand     drag a to-do up or down = change its time; tap a line = "still true"; drag a magnet on the sketch = where it is
//   markers  click = write; swipe across a line = cross it out; circle a room on the sketch = "go and look there"
//   eraser   rub out a line = the robot forgets it (a faint smudge stays, as on a real board)
//   magnets  a magnet on a line keeps it from fading
//   sticky notes are the robot's questions; their buttons are made for the question
import { T0, fmt, SPOTS, ROOMS, ROOM_IDS, OBJECTS, roomAt, route } from './world.js';
import { conf, lineText, live, locOf } from './memory.js';

const NS = 'http://www.w3.org/2000/svg';
const T_TOP = T0, T_BOT = 11 * 60;           // the time ruler of the to-do column
const WHERE_ORDER = ['keys', 'mug', 'glasses', 'laptop', 'remote', 'laundry', 'trash'];
const HINTS = {
  hand: 'Drag a to-do up or down to change its time. Tap a line to tell the robot it still holds. Drag a magnet on the sketch to show where a thing is.',
  blue: 'Click to write a task, or where something is. Swipe across a line to cross it out. Circle a room on the sketch to send the robot to look.',
  red: 'Red marker: the same as blue, for something urgent. Red lines do not fade.',
  eraser: 'Rub out a line and the robot forgets it.',
  pin: 'Put a magnet on a line: it stays fresh and the robot will not doubt it. Click again to take it off.',
  word: 'Word magnet: write a few words on it (ask me first, wait for me, keep fresh) and stick it on any line; the robot follows them for that line. Click a line again to take it off; click the tool again for a new magnet.',
};

let B, ink, inkDyn, hintEl, api, tool = 'hand', W = 0, H = 0;
const lineEls = {}, magEls = {}, stickyEls = {}, pinEls = {};
let smudges = [], strokes = [], nowEl, robotMag, unknownZone, planG, hoverId = null, hoverObj = null, dwell = null;
let currentWord = null;                       // the words on the word magnet in hand (reused on every line it is put on)
const wordEls = {};
let drag = null, stroke = null, erasing = false, erased = new Set(), writeEl = null, pendingWrites = [];
const layout = {};                            // entry id -> {x, y, w, h} in board px (for strokes and stickies)

export function getTool() { return tool; }
export function setTool(t) {
  if (t === 'word' && tool === 'word') currentWord = null;      // the tool again: a blank magnet
  tool = t;
  document.querySelectorAll('#tray .tool').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  hintEl.textContent = HINTS[t] + (t === 'word' && currentWord ? ' In hand: "' + currentWord + '".' : '');
  B.style.cursor = t === 'hand' ? 'default' : t === 'eraser' ? 'cell' : (t === 'pin' || t === 'word') ? 'copy' : 'crosshair';
  api.log('tool', { tool: t });
}

export function initBoard(el, tray, hint, a) {
  B = el; hintEl = hint; api = a;
  B.innerHTML = '';
  for (const [txt, x, y] of [['TO DO', 0.035, 0.022], ['WHERE THINGS ARE', 0.47, 0.022], ['THE HOUSE', 0.47, 0.475]]) {
    const h = document.createElement('div'); h.className = 'heading'; h.innerHTML = '<u>' + txt + '</u>';
    h.style.left = (x * 100) + '%'; h.style.top = (y * 100) + '%'; B.appendChild(h);
  }
  ink = document.createElementNS(NS, 'svg'); ink.classList.add('ink'); B.appendChild(ink);
  inkDyn = document.createElementNS(NS, 'g'); ink.appendChild(inkDyn);
  planG = document.createElementNS(NS, 'g'); ink.appendChild(planG);     // feedforward: where the robot is about to go
  nowEl = document.createElement('div'); nowEl.className = 'nowmark'; nowEl.innerHTML = '<span>now</span>'; B.appendChild(nowEl);
  unknownZone = document.createElement('div'); unknownZone.className = 'heading';
  unknownZone.style.fontSize = '16px'; unknownZone.style.fontWeight = '400'; unknownZone.textContent = 'not sure where:'; B.appendChild(unknownZone);
  const legend = document.createElement('div'); legend.className = 'legend';
  legend.innerHTML = '<span style="color:var(--ink-user)">blue: you</span> \u00b7 <span style="color:var(--ink-robot)">black: the robot saw it</span> \u00b7 '
    + '<span style="color:var(--ink-other)">green: someone told the robot</span><br>faded: not sure any more \u00b7 <span style="filter:blur(1px)">blurry</span>: not seen clearly \u00b7 magnet: stays fresh';
  B.appendChild(legend);
  robotMag = document.createElement('div'); robotMag.className = 'magnet robotmag'; robotMag.textContent = 'robot'; B.appendChild(robotMag);
  for (const obj of WHERE_ORDER) {
    const m = document.createElement('div'); m.className = 'magnet'; m.dataset.obj = obj; m.textContent = OBJECTS[obj].label;
    m.style.background = OBJECTS[obj].color; B.appendChild(m); magEls[obj] = m;
  }
  tray.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  addEventListener('keydown', ev => {                       // h b r e m: pick a tool without going to the tray
    if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA' || ev.metaKey || ev.ctrlKey) return;
    const t = { h: 'hand', b: 'blue', r: 'red', e: 'eraser', m: 'pin', w: 'word' }[ev.key.toLowerCase()];
    if (t && B.offsetParent) setTool(t);
  });
  B.addEventListener('pointerdown', down);
  B.addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  B.addEventListener('pointerleave', () => { inspect(null); if (!drag && !stroke) clearHover(); });
  new ResizeObserver(() => { W = B.clientWidth; H = B.clientHeight; drawStatic(); if (api.redraw) api.redraw(); }).observe(B);
  W = B.clientWidth; H = B.clientHeight; drawStatic();
  setTool('hand');
}

// a new session: a clean board (no lines, smudges, notes or ink left from the last one)
export function reset() {
  if (!B) return;
  for (const d of [lineEls, pinEls, stickyEls, wordEls]) for (const k of Object.keys(d)) { d[k].remove(); delete d[k]; }
  for (const k of Object.keys(layout)) delete layout[k];
  smudges.forEach(x => x.remove()); smudges = [];
  strokes = []; inkDyn.innerHTML = ''; planG.innerHTML = '';
  closeWrite(); drag = null; stroke = null; erasing = false; dwell = null; hoverId = null; hoverObj = null;
  B.dataset.ready = '';
}

// ------------------------------------------------------------------ geometry
const timeY = t => H * (0.135 + 0.80 * (t - T_TOP) / (T_BOT - T_TOP));
const yTime = y => T_TOP + (y / H - 0.135) / 0.80 * (T_BOT - T_TOP);
function plan() {                             // the sketch fills the lower right of the board
  let PW = 0.5 * W, PH = PW * 0.7;
  if (PH > 0.4 * H) { PH = 0.4 * H; PW = PH / 0.7; }
  return { X0: 0.47 * W + (0.5 * W - PW) / 2, Y0: 0.555 * H, PW, PH };
}
const toBoard = (x, y) => { const p = plan(); return [p.X0 + x / 100 * p.PW, p.Y0 + y / 70 * p.PH]; };
const toPlan = (bx, by) => { const p = plan(); return [(bx - p.X0) / p.PW * 100, (by - p.Y0) / p.PH * 70]; };
function capture(ev) { try { B.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic events in the self-test */ } }
function local(ev) { const r = B.getBoundingClientRect(); return [ev.clientX - r.left - B.clientLeft, ev.clientY - r.top - B.clientTop]; }

function rough(x, y, w, h, seed) {             // a hand-drawn rectangle
  let s = seed;
  const j = () => { s = (s * 9301 + 49297) % 233280; return (s / 233280 - 0.5) * 2.4; };
  return `M${x + j()},${y + j()} L${x + w + j()},${y + j()} L${x + w + j()},${y + h + j()} L${x + j()},${y + h + j()} Z`;
}
function redrawInk() {                       // hand-drawn ink follows the board when it is resized
  for (const st of strokes) if (st.f) st.el.setAttribute('d', 'M' + st.f.map(p => (p[0] * W).toFixed(1) + ',' + (p[1] * H).toFixed(1)).join(' L'));
}
function drawStatic() {
  if (!W) return;
  redrawInk();
  let s = '';
  // time ruler
  s += `<line x1="${W * 0.032}" y1="${timeY(T_TOP) - 8}" x2="${W * 0.032}" y2="${timeY(T_BOT) + 4}" stroke="#c7cbd0" stroke-width="1.5" stroke-linecap="round"/>`;
  for (let t = T_TOP; t <= T_BOT; t += 15) {
    s += `<line x1="${W * 0.026}" y1="${timeY(t)}" x2="${W * 0.038}" y2="${timeY(t)}" stroke="#c7cbd0" stroke-width="1.5"/>`;
    s += `<text x="${W * 0.004}" y="${timeY(t) + 4}" font-family="Kalam, cursive" font-size="12" fill="#9aa0a6">${fmt(t)}</text>`;
  }
  // the house, sketched
  const p = plan();
  ROOM_IDS.forEach((id, k) => {
    const r = ROOMS[id], [x, y] = toBoard(r.x, r.y);
    s += `<path d="${rough(x, y, r.w / 100 * p.PW, r.h / 70 * p.PH, 17 + k * 31)}" fill="none" stroke="#3a3f45" stroke-width="1.6" stroke-linejoin="round" opacity=".75"/>`;
    s += `<text x="${x + 4}" y="${y + 14}" font-family="Kalam, cursive" font-size="12.5" fill="#55595f">${r.label.toLowerCase()}</text>`;
  });
  ink.querySelectorAll(':scope > .static').forEach(n => n.remove());
  const g = document.createElementNS(NS, 'g'); g.classList.add('static'); g.innerHTML = s;
  ink.insertBefore(g, inkDyn);
  unknownZone.style.left = (0.70 * W) + 'px'; unknownZone.style.top = (0.483 * H) + 'px';
}

// ------------------------------------------------------------------ rendering
function lineEl(e) {
  let el = lineEls[e.id];
  if (!el) {
    el = document.createElement('div'); el.className = 'line'; el.dataset.id = e.id;
    el.innerHTML = '<span class="when"></span><span class="txt"></span><span class="meta"></span><span class="tick"></span>';
    B.appendChild(el); lineEls[e.id] = el;
    if (e.kind === 'loc' || e.toldAt > 9 * 60 + 45) el.dataset.fresh = '1';
    if (B.dataset.ready === '1' && !document.body.classList.contains('noanim')) el.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 500, easing: 'ease-out' });
  }
  return el;
}

export function render(mem, t, w, agent, stickies) {
  if (!W) return;
  const seen = new Set();
  // to-do column
  const ords = live(mem).filter(e => e.kind === 'order').sort((a, b) => (a.due ?? t) - (b.due ?? t));
  let prev = -1e9;
  for (const e of ords) {
    const el = lineEl(e); seen.add(e.id);
    const l = lineText(e);
    const due = drag && drag.id === e.id ? drag.due : e.due;
    el.querySelector('.when').textContent = fmt(due ?? t);
    el.querySelector('.txt').textContent = l.txt;
    el.querySelector('.meta').textContent = e.failed ? '✗ ' + e.failed :
      ((e.words || []).some(w => w.effect === 'hold') && !e.released && !e.done && !e.cancelled && (e.due ?? t) - t < 3 ? 'waiting for you: tap to go ahead' : '');
    el.querySelector('.tick').textContent = e.done ? '✓ ' + fmt(e.doneAt) : '';
    let y = drag && drag.id === e.id ? drag.y : timeY(due ?? t);
    if (!(drag && drag.id === e.id)) { y = Math.max(y, prev + 25); prev = y; }
    place(el, e, W * 0.045, y, t);
  }
  // where column
  WHERE_ORDER.forEach((obj, k) => {
    const e = live(mem).find(x => x.kind === 'loc' && x.obj === obj);
    if (!e) return;
    const el = lineEl(e); seen.add(e.id);
    const l = lineText(e);
    el.querySelector('.when').style.display = 'none';
    if (el.dataset.txt && el.dataset.txt !== l.txt && !document.body.classList.contains('noanim')) el.animate([{ backgroundColor: 'rgba(255,214,0,.45)' }, { backgroundColor: 'rgba(255,214,0,0)' }], { duration: 1400 });
    el.dataset.txt = l.txt;
    el.querySelector('.txt').textContent = l.txt;
    el.querySelector('.meta').textContent = l.meta;
    el.classList.toggle('unknown', !e.spot);
    place(el, e, W * 0.47, H * (0.135 + k * 0.045), t);
  });
  B.dataset.ready = '1';
  for (const id of Object.keys(lineEls)) if (!seen.has(id)) {
    const el = lineEls[id];
    if (el.dataset.smudged !== '1') {        // erased: leave a smudge where it was
      el.dataset.smudged = '1';
      const sm = document.createElement('div'); sm.className = 'smudge';
      sm.textContent = el.querySelector('.txt').textContent;
      const L0 = layout[id] || { x: parseFloat(el.style.left), y: parseFloat(el.style.top) };
      sm.dataset.fx = L0.x / W; sm.dataset.fy = L0.y / H;           // stays put on the board when the window is resized
      B.appendChild(sm); smudges.push(sm);
    }
    el.remove(); delete lineEls[id]; delete layout[id];
    if (pinEls[id]) { pinEls[id].remove(); delete pinEls[id]; }
    if (wordEls[id]) { wordEls[id].remove(); delete wordEls[id]; }
  }
  for (const sm of smudges) { sm.style.left = (+sm.dataset.fx * W) + 'px'; sm.style.top = (+sm.dataset.fy * H) + 'px'; }
  // now
  nowEl.style.left = (W * 0.04) + 'px'; nowEl.style.width = (W * 0.40) + 'px'; nowEl.style.top = timeY(Math.min(t, T_BOT)) + 'px';
  // the sketch: magnets where the robot thinks things are
  const p = plan(), bySpot = {}, unknown = [];
  for (const obj of WHERE_ORDER) {
    const e = live(mem).find(x => x.kind === 'loc' && x.obj === obj), m = magEls[obj];
    if (drag && drag.obj === obj) continue;
    if (!e) { m.style.display = 'none'; continue; }
    m.style.display = '';
    if (e.spot === 'robot') { const [x, y] = toBoard(w.robot.x, w.robot.y); setMag(m, x + 30, y - 14, 1, false); continue; }
    if (!e.spot) { unknown.push(obj); continue; }
    (bySpot[e.spot] = bySpot[e.spot] || []).push([obj, e]);
  }
  for (const [spot, list] of Object.entries(bySpot)) {
    const [bx, by] = toBoard(SPOTS[spot].x, SPOTS[spot].y);
    list.forEach(([obj, e], k) => { const c = conf(e, t); setMag(magEls[obj], bx, by + (k - (list.length - 1) / 2) * 17, 0.35 + 0.65 * c, c < 0.5); });
  }
  unknown.forEach((obj, k) => setMag(magEls[obj], 0.70 * W + 150 + k * 70, 0.483 * H + 14, 0.9, true));
  const [rx, ry] = toBoard(w.robot.x, w.robot.y); setMag(robotMag, rx, ry, 1, false);
  drawPlan(mem, t, w, agent);
  for (const [obj, m] of Object.entries(magEls)) m.classList.toggle('hl', hoverObj === obj);
  for (const [id, el] of Object.entries(lineEls)) { const e = mem.entries.find(x => x.id === id); el.classList.toggle('hl', !!(e && hoverObj && e.obj === hoverObj && id !== hoverId)); }
  renderStickies(stickies);
}

// the robot's next errand, drawn as a dotted marker line over the sketch: from where it is, to where its memory says
// the thing is, to where it has to go. A plan built on a faded line is drawn faded.
function drawPlan(mem, t, w, agent) {
  let e = agent.task ? mem.entries.find(x => x.id === agent.task) : null;
  if (!e) e = live(mem).filter(x => x.kind === 'order' && !x.done && !x.cancelled && !x.failed && x.due != null && x.due - t < 12)
                       .sort((a, b) => a.due - b.due)[0];
  if (!e) { planG.innerHTML = ''; return; }
  const legs = [], here = [w.robot.x, w.robot.y];
  let doubt = 1;
  if (e.verb === 'bring') {
    const l = locOf(mem, e.obj);
    if (w.robot.carrying === e.obj) legs.push(e.to);
    else if (l && l.spot && l.spot !== 'robot') { legs.push(l.spot, e.to); doubt = conf(l, t); }
    else legs.push(null);
  } else legs.push(e.to);
  let pts = [here], p = here;
  for (const sp of legs) {
    if (!sp) break;
    const q = [SPOTS[sp].x, SPOTS[sp].y];
    pts = pts.concat(route(p, q)); p = q;
  }
  const bp = pts.map(q => toBoard(...q).map(v => v.toFixed(1)).join(','));
  const end = bp[bp.length - 1].split(',');
  const col = '#c62828', op = (0.25 + 0.6 * doubt).toFixed(2);
  let s = bp.length > 1 ? `<polyline points="${bp.join(' ')}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round" opacity="${op}"/>` +
          `<circle cx="${end[0]}" cy="${end[1]}" r="4.5" fill="none" stroke="${col}" stroke-width="2" opacity="${op}"/>` : '';
  const P = plan();
  s += `<text x="${(P.X0 + P.PW).toFixed(1)}" y="${(P.Y0 - 7).toFixed(1)}" text-anchor="end" font-family="Kalam, cursive" font-size="13" fill="${col}" opacity="0.9">next: ${e.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}${legs[0] === null ? ' (looking)' : ''}</text>`;
  planG.innerHTML = s;
}

function place(el, e, x, y, t) {
  const c = conf(e, t), src = e.red ? 'red' : e.source;
  el.className = 'line ' + src + (e.cancelled ? ' cancelled' : '') + (e.done ? ' done' : '') + (el.classList.contains('hover-hint') ? ' hover-hint' : '') +
    (api.activeTask() === e.id ? ' active-task' : '') + (e.kind === 'loc' && !e.spot ? ' unknown' : '');
  el.style.left = x + 'px'; el.style.top = (y - 12) + 'px';
  el.style.opacity = e.done || e.cancelled ? 0.55 : (0.16 + 0.84 * c).toFixed(3);
  const blur = e.kind === 'loc' && e.spot && e.spot !== 'robot' ? (1 - e.clarity) * 1.5 : 0;
  el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none';
  layout[e.id] = { x, y: y - 12, w: el.offsetWidth, h: el.offsetHeight || 24 };
  const words = (e.words || []).map(w => w.text);
  if (words.length && !wordEls[e.id]) { const wd = document.createElement('div'); wd.className = 'wordmags'; B.appendChild(wd); wordEls[e.id] = wd; }
  if (!words.length && wordEls[e.id]) { wordEls[e.id].remove(); delete wordEls[e.id]; }
  if (wordEls[e.id]) {
    const wd = wordEls[e.id], key = words.join('|');
    if (wd.dataset.key !== key) { wd.dataset.key = key; wd.innerHTML = ''; for (const t0 of words) { const m = document.createElement('span'); m.className = 'wordmag'; m.textContent = t0; wd.appendChild(m); } }
    wd.style.left = (x + el.offsetWidth + 6) + 'px'; wd.style.top = (y - 13) + 'px';
    layout[e.id].w += 6 + wd.offsetWidth;
  }
  if (e.pinned && !pinEls[e.id]) { const pn = document.createElement('div'); pn.className = 'pin'; B.appendChild(pn); pinEls[e.id] = pn; }
  if (!e.pinned && pinEls[e.id]) { pinEls[e.id].remove(); delete pinEls[e.id]; }
  if (pinEls[e.id]) { pinEls[e.id].style.left = (x - 20) + 'px'; pinEls[e.id].style.top = (y - 9) + 'px'; }
}
function setMag(m, x, y, op, loose) { m.style.left = x + 'px'; m.style.top = y + 'px'; m.style.opacity = op.toFixed(3); m.classList.toggle('loose', loose); }

function renderStickies(list) {
  const keep = new Set();
  for (const s of list) {
    keep.add(s.id);
    let el = stickyEls[s.id];
    if (!el) {
      el = document.createElement('div'); el.className = 'sticky'; el.style.setProperty('--rot', s.rot + 'deg'); el.style.transform = `rotate(${s.rot}deg)`;
      el.innerHTML = `<div class="from">from the robot, ${fmt(s.t)}</div><div class="q"></div><div class="opts"></div>`;
      el.querySelector('.from').addEventListener('pointerdown', ev => {
        ev.stopPropagation(); const [x0, y0] = local(ev), l0 = parseFloat(el.style.left), t0 = parseFloat(el.style.top);
        const mv = e2 => { const [x, y] = local(e2); el.dataset.moved = '1'; el.style.left = (l0 + x - x0) + 'px'; el.style.top = (t0 + y - y0) + 'px'; };
        const upf = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); api.log('sticky_moved', { id: s.id }); };
        addEventListener('pointermove', mv); addEventListener('pointerup', upf);
      });
      el.querySelector('.q').textContent = s.question;
      const opts = el.querySelector('.opts');
      for (const o of s.options) {
        const b = document.createElement('button');
        b.textContent = typeof o === 'object' ? o.label : (s.control === 'room' && ROOMS[o] ? ROOMS[o].label.toLowerCase() : o);
        b.addEventListener('pointerdown', ev => ev.stopPropagation());
        b.addEventListener('click', ev => { ev.stopPropagation(); api.answer(s.id, o); });
        opts.appendChild(b);
      }
      B.appendChild(el); stickyEls[s.id] = el;
    }
    if (el.dataset.moved === '1') continue;          // put somewhere by hand: leave it there
    const L = layout[s.anchor];
    let x = L ? L.x + L.w + 16 : W * 0.42, y = L ? L.y - 6 : H * 0.6;
    if (s.anchor && s.anchor.startsWith('ord:')) x = Math.max(x, W * 0.24);
    x = Math.min(x, W - 205); y = Math.min(Math.max(y, 8), H - 120);
    el.style.left = x + 'px'; el.style.top = y + 'px';
  }
  for (const id of Object.keys(stickyEls)) if (!keep.has(id)) {
    const el = stickyEls[id]; delete stickyEls[id];
    el.classList.add('peel'); setTimeout(() => el.remove(), 420);
  }
}

// ------------------------------------------------------------------ input
function hitLine(x, y, pad = 4) {
  for (const [id, L] of Object.entries(layout))
    if (x >= L.x - pad && x <= L.x + L.w + pad && y >= L.y - pad && y <= L.y + L.h + pad) return id;
  return null;
}
function hoverText(id) {
  const e = api.entry(id); if (!e) return '';
  if (tool === 'hand') return e.kind === 'order' ? (e.done ? 'done' : 'drag up or down: change the time · tap: still on') : 'tap: it is still there';
  if (tool === 'blue' || tool === 'red') return e.kind === 'order' ? 'swipe across: cross it out (cancel)' : 'swipe across: it is not there any more';
  if (tool === 'eraser') return 'rub: the robot forgets this line';
  if (tool === 'pin') return e.pinned ? 'click: take the magnet off' : 'click: put a magnet on it, it stays fresh';
  if (tool === 'word') { if (!currentWord) return 'click: write on a blank magnet and stick it here'; return (e.words || []).some(w => w.text === currentWord) ? 'click: take "' + currentWord + '" off' : 'click: stick "' + currentWord + '" here'; }
  return '';
}
// what a person looks at: a line (or magnet) under the pointer for 300 ms or more is logged with how faded and how
// blurred it was then (H3: do people check faded lines more than fresh ones?)
function inspect(target) {
  const now = performance.now();
  if (dwell && dwell.target === target) return;
  if (dwell && now - dwell.t0 >= 300) {
    const id = dwell.target.startsWith('mag:') ? 'loc:' + dwell.target.slice(4) : dwell.target, e = api.entry(id);
    if (e) api.log('inspect', { id, via: dwell.target.startsWith('mag:') ? 'magnet' : 'line', tool, ms: Math.round(now - dwell.t0),
                                conf: Math.round(dwell.conf * 100) / 100, clarity: e.clarity ?? null });
  }
  dwell = target ? { target, t0: now, conf: (() => { const id = target.startsWith('mag:') ? 'loc:' + target.slice(4) : target, e = api.entry(id); return e ? conf(e, api.now()) : 1; })() } : null;
}
function clearHover() { Object.values(lineEls).forEach(el => el.classList.remove('hover-hint')); hintEl.textContent = HINTS[tool]; hoverId = null; hoverObj = null; }

function down(ev) {
  if (ev.target.closest('.sticky') || ev.target.closest('.writebox')) return;
  if (tool !== 'blue' && tool !== 'red') closeWrite();
  const [x, y] = local(ev);
  const mag = ev.target.closest('.magnet');
  if (mag && mag.dataset.obj && tool !== 'eraser') {
    drag = { obj: mag.dataset.obj, el: mag, x0: x, y0: y, moved: false };
    mag.classList.add('dragging'); capture(ev); return;
  }
  const id = hitLine(x, y);
  if (tool === 'hand' && id) {
    const e = api.entry(id);
    drag = { id, x0: x, y0: y, moved: false, y: layout[id].y + 12, due: e.due, kind: e.kind };
    capture(ev); return;
  }
  if (tool === 'pin' && id) { api.pin(id); return; }
  if (tool === 'word' && id) {
    if (currentWord) { api.word(id, currentWord); return; }
    openWord(id); return;
  }
  if (tool === 'eraser') { erasing = true; erased = new Set(); eraseAt(x, y); capture(ev); return; }
  if (tool === 'blue' || tool === 'red') {
    closeWrite();
    stroke = { pts: [[x, y]], color: tool === 'red' ? '#c62828' : '#1f4fb4' };
    stroke.el = document.createElementNS(NS, 'path');
    stroke.el.setAttribute('fill', 'none'); stroke.el.setAttribute('stroke', stroke.color); stroke.el.setAttribute('stroke-width', '2.6');
    stroke.el.setAttribute('stroke-linecap', 'round'); stroke.el.setAttribute('stroke-linejoin', 'round');
    inkDyn.appendChild(stroke.el);
    capture(ev);
  }
}
function move(ev) {
  const [x, y] = local(ev);
  if (drag) {
    if (Math.hypot(x - drag.x0, y - drag.y0) > 4) drag.moved = true;
    if (drag.obj) { drag.el.style.left = x + 'px'; drag.el.style.top = y + 'px'; return; }
    if (drag.kind === 'order' && drag.moved && !api.entry(drag.id).done) {
      const tt = Math.max(T0, Math.min(T_BOT - 5, Math.round(yTime(y) / 5) * 5));
      drag.due = tt; drag.y = timeY(tt);
      hintEl.textContent = 'drop to move it to ' + fmt(tt);
    }
    return;
  }
  if (erasing) { eraseAt(x, y); return; }
  if (stroke) {
    stroke.pts.push([x, y]);
    stroke.el.setAttribute('d', 'M' + stroke.pts.map(p => p.join(',')).join(' L'));
    return;
  }
  clearHover();
  const id = hitLine(x, y);
  const magHit = ev.target.closest('.magnet');
  hoverId = id; hoverObj = id ? (api.entry(id) || {}).obj || null : (magHit && magHit.dataset.obj) || null;
  inspect(id || (magHit && magHit.dataset.obj ? 'mag:' + magHit.dataset.obj : null));
  if (id && lineEls[id]) { lineEls[id].classList.add('hover-hint'); hintEl.textContent = hoverText(id); }
  else if (ev.target.closest('.magnet') && ev.target.closest('.magnet').dataset.obj) hintEl.textContent = 'drag the magnet to where the ' + OBJECTS[ev.target.closest('.magnet').dataset.obj].label + ' really are';
}
function up(ev) {
  if (drag) {
    const d = drag; drag = null;
    if (d.obj) {
      d.el.classList.remove('dragging');
      if (d.moved) {
        const [x, y] = local(ev), [px, py] = toPlan(x, y), room = roomAt(px, py);
        if (px >= 0 && px <= 100 && py >= 0 && py <= 70 && room !== 'hall') {
          let best = null, bd = 1e9;
          for (const [k, s] of Object.entries(SPOTS)) if (s.room === room && k !== 'living.plants') {
            const dd = Math.hypot(s.x - px, s.y - py); if (dd < bd) { bd = dd; best = k; }
          }
          api.moveObject(d.obj, best);
        }
      }
      return;
    }
    if (!d.moved) api.confirm(d.id);
    else if (d.kind === 'order' && d.due !== api.entry(d.id).due) api.reschedule(d.id, d.due);
    clearHover();
    return;
  }
  if (erasing) { erasing = false; return; }
  if (stroke) {
    const s = stroke; stroke = null;
    classify(s);
  }
}

function eraseAt(x, y) {
  const id = hitLine(x, y, 6);
  if (id && !erased.has(id)) { erased.add(id); api.erase(id); }
  for (const st of strokes.slice()) {
    if (st.pts.some(p => Math.hypot(p[0] - x, p[1] - y) < 14)) { st.el.remove(); strokes = strokes.filter(z => z !== st); api.log('erase_ink', {}); }
  }
}

function classify(s) {
  s.f = s.pts.map(p => [p[0] / W, p[1] / H]);
  const P = s.pts, xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  let len = 0; for (let k = 1; k < P.length; k++) len += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
  if (len < 6) { s.el.remove(); openWrite(P[0][0], P[0][1], s.color); return; }
  const dx = maxx - minx, dy = maxy - miny;
  // a swipe across a line: cross it out
  if (dx > 30 && dy < Math.max(16, 0.45 * dx)) {
    const cy = (miny + maxy) / 2;
    for (const [id, L] of Object.entries(layout)) {
      const overlap = Math.min(maxx, L.x + L.w) - Math.max(minx, L.x);
      if (cy >= L.y - 4 && cy <= L.y + L.h + 4 && overlap > 0.4 * Math.min(L.w, dx)) { s.el.remove(); api.strike(id); return; }
    }
  }
  // a loop around a room of the sketch: go and look there
  const closed = Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.35 * Math.max(dx, dy);
  const [px, py] = toPlan((minx + maxx) / 2, (miny + maxy) / 2);
  if (closed && dx > 20 && dy > 14 && px > 0 && px < 100 && py > 0 && py < 70) {
    const room = roomAt(px, py);
    if (room !== 'hall') {
      strokes.push(s); s.room = room;
      setTimeout(() => { s.el.style.transition = 'opacity 1.5s'; s.el.style.opacity = '0.25'; }, 2500);
      api.circle(room); return;
    }
  }
  strokes.push(s); api.log('doodle', { len: Math.round(len) });
}

function openWrite(x, y, color) {
  closeWrite();
  writeEl = document.createElement('div'); writeEl.className = 'writebox' + (color === '#c62828' ? ' red' : '');
  writeEl.innerHTML = '<input placeholder="e.g. keys to the front door by 10:20">';
  writeEl.style.left = Math.min(x, W - 340) + 'px'; writeEl.style.top = Math.min(y - 14, H - 40) + 'px';
  B.appendChild(writeEl);
  const inp = writeEl.querySelector('input');
  inp.focus();
  // written in the to-do column without a time: the height on the ruler gives it (input visualisation)
  const atTime = x < W * 0.44 ? Math.max(T0, Math.min(T_BOT - 5, Math.round(yTime(y) / 5) * 5)) : null;
  if (atTime != null) inp.placeholder = 'e.g. keys to the front door (at ' + fmt(atTime) + ')';
  inp.addEventListener('keydown', async ev => {
    ev.stopPropagation();
    if (ev.key === 'Escape') closeWrite();
    if (ev.key === 'Enter' && inp.value.trim()) {
      const text = inp.value.trim(), red = color === '#c62828';
      const ghost = document.createElement('div'); ghost.className = 'line ' + (red ? 'red' : 'user');
      ghost.style.left = writeEl.style.left; ghost.style.top = writeEl.style.top; ghost.textContent = text + ' …';
      closeWrite(); B.appendChild(ghost);
      const ok = await api.write(text, red, atTime);
      ghost.remove();
      if (!ok) {
        const sm = document.createElement('div'); sm.className = 'sticky'; sm.style.setProperty('--rot', '-2deg');
        sm.style.left = ghost.style.left; sm.style.top = ghost.style.top;
        sm.innerHTML = '<div class="from">from the robot</div><div class="q"></div>'; sm.querySelector('.q').textContent = 'I could not read "' + text + '" as a task or a place.';
        B.appendChild(sm); setTimeout(() => { sm.classList.add('peel'); setTimeout(() => sm.remove(), 420); }, 3500);
      }
    }
  });
}
function closeWrite() { if (writeEl) { writeEl.remove(); writeEl = null; } }
// writing on a blank magnet: a few words, then it goes on the line, and stays in hand for the next one
function openWord(id) {
  closeWrite();
  const L = layout[id];
  writeEl = document.createElement('div'); writeEl.className = 'writebox wordbox';
  writeEl.innerHTML = '<input placeholder="ask me first / wait for me / keep fresh">';
  writeEl.style.left = Math.min(L.x + L.w + 10, W - 300) + 'px'; writeEl.style.top = (L.y - 2) + 'px';
  B.appendChild(writeEl);
  const inp = writeEl.querySelector('input');
  inp.focus();
  inp.addEventListener('keydown', async ev => {
    ev.stopPropagation();
    if (ev.key === 'Escape') closeWrite();
    if (ev.key === 'Enter' && inp.value.trim()) {
      currentWord = inp.value.trim().slice(0, 24);
      closeWrite();
      hintEl.textContent = HINTS.word + ' In hand: "' + currentWord + '".';
      await api.word(id, currentWord);
    }
  });
}
export function wordInHand() { return currentWord; }

// for the autopilot: where a line or magnet is on the board, in board px
export function where(id) { return layout[id] ? Object.assign({}, layout[id]) : null; }
export function planPoint(spot) { return toBoard(SPOTS[spot].x, SPOTS[spot].y); }
export function stickyEl(id) { return stickyEls[id]; }
export function boardTimeY(t) { return timeY(t); }
