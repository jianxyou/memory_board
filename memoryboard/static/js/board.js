// The whiteboard. Everything the robot remembers is a line of marker on it; the tools in the tray act on the lines.
//   hand     drag a to-do's strip up or down = change its time; tap a line = "still true"; drag a magnet on the sketch = where it is
//   markers  click = write; swipe across a line = cross it out; circle a room on the sketch = "go and look there";
//            12/06: tick a where line (or its magnet) = "still there", tick a to-do = "done already"; loop a where line = "go and check";
//            go over a smudge = write the line back
//   eraser   rub out a line = the robot forgets it (a faint smudge stays, as on a real board)
//   magnets  a magnet on a line keeps it from fading
//   sticky notes are the robot's questions; their answers are boxes made for the question (tap or tick one)
import { T0, fmt, SPOTS, ROOMS, ROOM_IDS, OBJECTS, roomAt, route, roomCenter } from './world.js';
// ASK_BELOW is the robot's own doubt threshold (memory.js; ?ask= changes it): the "?" on a line, the crooked magnet and the
// spoken label all use it, so the board never disagrees with the robot about which lines it doubts
import { conf, lineText, live, locOf, TRACE_MIN, ASK_BELOW, roomOnly, roomSpot } from './memory.js';
import { knownSpot, AGENT } from './agent.js';
import { getStroke } from '../vendor/perfect-freehand.js';
import { inkBox, inkPNG, inkFromStrokes, inkSVG, readingOf, outline } from './ink.js';
import { NEGATION_RE, slipModel } from './llm.js';
import { PEOPLE, faceOf, faceParts, VERB_KINDS, VERB_WHERE, VERB_SIGN, sentenceFromWords, EXAMPLE_SENTENCES, sayGeneric, validSentence, lineName } from './magnets.js';   // 12/06 (Part B); 12/07 (Part M): the sentence magnet; (stage 3) the paper slip

// the look (index.html): 'classic' is the 11/29 board; the others draw marker ink with perfect-freehand and SVG filters
const LOOK = document.documentElement.dataset.look || 'studio', CLASSIC = LOOK === 'classic';
// 12/02: handwriting with the marker (read by the model), pen and finger roles on a tablet, and showing the robot an errand
// by dragging a magnet with the marker. ink=0 (and look=classic) give the board of 11/30: click with the marker and type.
const QS = new URLSearchParams(location.search);
const INK = !CLASSIC && QS.get('ink') !== '0';
// ms after the last stroke before the robot reads the writing: longer with a mouse, where people pause between letters
const INK_IDLE = QS.get('inkidle') ? +QS.get('inkidle') : null;
const idleFor = g => INK_IDLE ?? (g.mouse ? 2000 : 1400);
// columns of the board, as fractions of its width: the time ruler, its labels (right-aligned), the to-do text
const G = CLASSIC ? { rule: 0.032, lab: 0.004, todo: 0.045, now0: 0.04 } : { rule: 0.064, lab: 0.054, todo: 0.08, now0: 0.064 };
const RULE_SPAN = CLASSIC ? 0.80 : 0.72;           // the ruler runs from 13.5% of the height down by this much (room for the key below)
// marker ink: a stroke through the points, wide in the middle and thin at the ends (a felt tip, not a vector line)
function rng(seed) { let s = seed % 233280; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
function inkPath(pts, size, opt = {}) {
  const o = getStroke(pts, Object.assign({ size, thinning: 0.45, smoothing: 0.6, streamline: 0.35, simulatePressure: true, start: { taper: size * 1.6, cap: true }, end: { taper: size * 1.2, cap: true } }, opt));
  if (o.length < 3) return '';
  let d = 'M' + o[0][0].toFixed(1) + ',' + o[0][1].toFixed(1) + ' Q';
  for (let k = 0; k < o.length; k++) { const a = o[k], b = o[(k + 1) % o.length]; d += a[0].toFixed(1) + ',' + a[1].toFixed(1) + ' ' + ((a[0] + b[0]) / 2).toFixed(1) + ',' + ((a[1] + b[1]) / 2).toFixed(1) + ' '; }
  return d + 'Z';
}
// a hand-drawn straight line from a to b: a few points with a little wobble, sometimes running past the corner
function wobble(a, b, r, amp = 0.9, over = 4) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, n = Math.max(3, Math.round(L / 28));
  const o0 = (r() - 0.3) * over, o1 = (r() - 0.3) * over, bow = (r() - 0.5) * amp * 2.2, pts = [];
  for (let k = 0; k <= n; k++) {
    const f = k / n, along = -o0 + f * (L + o0 + o1), off = Math.sin(f * Math.PI) * bow + (r() - 0.5) * amp;
    pts.push([a[0] + ux * along - uy * off, a[1] + uy * along + ux * off, 0.5 + 0.25 * Math.sin(f * Math.PI)]);
  }
  return pts;
}

const NS = 'http://www.w3.org/2000/svg';
const T_TOP = T0, T_BOT = 11 * 60;           // the time ruler of the to-do column
const WHERE_ORDER = ['keys', 'mug', 'glasses', 'laptop', 'remote', 'laundry', 'trash'];
const HINTS = {
  hand: 'Drag a to-do strip up or down to change its time. Tap a line to tell the robot it still holds. Drag a magnet on the sketch to show where a thing is.',
  blue: 'Click to write a task, or where something is. Tick a line: still there, or done. Swipe across a line to cross it out. Loop a room, or a where line, to send the robot to look.',
  // 12/06 (Part A): the tick and the loop round a where line are marker marks too (kept to two lines in the hint strip)
  inkblue: 'Write a to-do or where a thing is; the robot reads it when you pause. Tick a line: still there, or done. Swipe across: cross it out. Loop a room or a where line: go and look. Drag a magnet: bring it there. Tap to type.',
  // what the code does: pick() in agent.js takes red to-dos before the others that are due (not before their own time)
  red: 'Red marker: for an urgent to-do. When several to-dos are due, the robot does the red ones first.',
  eraser: 'Rub out a line and the robot forgets it (rub out a where line and the robot no longer knows where that thing is).',
  // 12/07 (Part M): a magnet is a short sentence. "keep" in hand (key M); the "write a rule…" label (key W)
  // (Stage D, 12/07 night: the hint strip already starts with the tool's name, 'Magnet "keep" ·' or 'Write a rule ·', so these
  // sentences no longer say it again; the old look has no such name and gets it back in hintFor)
  pin: 'Point at a line to see what the robot would do; click to stick it there: the robot will not doubt that line. Esc puts it down.',
  // (stage 3, T1: the label opens a paper slip)
  word: 'Type a few words on the paper slip, then Enter. Or touch a name, a room or a time with a dotted line under it. Esc puts the slip away.',
};

let B, ink, inkDyn, inkTop, hintEl, api, tool = 'hand', W = 0, H = 0;
const lineEls = {}, magEls = {}, stickyEls = {}, pinEls = {};
// 12/06 (Part A): each to-do sits on a magnetic strip (its own element under the line, so the ink can fade and the strip not)
const stripEls = {};
const TICK_WAIT = 400;                        // ms: a tick-shaped stroke in a line's row waits this long; more ink close by = handwriting
const TODO_GAP = 25;                           // the least distance between two to-dos on the ruler (a strip is as tall as its line)
let smudges = [], strokes = [], nowEl, robotMag, unknownZone, planG, hoverId = null, hoverObj = null, dwell = null;
let currentWord = null;                       // the words on the word magnet in hand (reused on every line it is put on)
const wordEls = {};
// 12/06 (Part B interface; the code is at the end of this file)
let inHand = null;                            // 12/07 (Part M): the sentence magnet in hand {verb, value, from?} (tool 'word'); null: the "write a rule…" label
let handEl = null, magDrag = null, litC = null, lastSaid = '';
let made = [], usedSeq = 0, trayDrag = null, magPv = null, magPoint = null, pickEl = null, pick0 = null;   // 12/07 (Part M): see the end of this file
const loadEls = {}, rowExtra = {}, whereY = {};   // what a magnet can pick up (overlays); the height of each line's row of magnets; where rows pushed down by them
let drag = null, stroke = null, erasing = false, erased = new Set(), writeEl = null, pendingWrites = [];
let eraseGroup = null, eraseSeq = 0;           // one rub of the eraser: its lines are undone together
let preview = null;                           // while a magnet is dragged: {obj, spot} where it would land (feedforward)
let scrub = null, connG = null;                             // while the "now" mark is dragged ahead: the time the board is previewed at
let futureEl = null;
let sayUntil = 0;                             // feedback in the hint strip stays a few seconds
let penSeen = false, lastMarker = 'blue';      // a pen writes and a finger acts as the hand once a pen has been used
let wg = null;                                 // the handwriting being written: {strokes, box, color, red, state, timer, tag}
let groups = [];                               // handwriting not (yet) turned into a line: being written, being read, or unread
let fixEl = null, shownG = null, dragG = null, ghostEl = null, pushG = null;
const layout = {};                            // entry id -> {x, y, w, h} in board px (for strokes and stickies)

export function getTool() { return tool; }
// brushing between the board and the house: the thing whose line or magnet is pointed at (or pointed at in the house)
let tapTodo = null;                           // 12/06 (D1a): no hover on a touch screen: a to-do shows its errand while a finger is on it
export function hoverObject() { return hoverObj; }
export function setHoverObj(o) { if (drag || stroke) return; hoverRobot = o === 'robot'; hoverObj = o && o !== 'robot' ? o : null; hoverId = null; tapTodo = null; }
// 12/07 (U2): the robot pointed at (its magnet on the sketch, or the robot in the house panel): the to-do it is on and the
// where line it relies on light up (render, from api.robotNow). Nothing lights when the "Robot now" line is off (study=1, A).
let hoverRobot = false;
export function robotPointed() { return hoverRobot; }
// feedback after an edit: what happened, and how to take it back
export function say(text) { if (!hintEl) return; hintEl.textContent = text; hintEl.dataset.tool = ''; sayUntil = performance.now() + 4000; lastSaid = text; }
// the instrument in hand is the pointer: a marker (its tip is the hot spot), the eraser, a magnet, a word magnet
const svgCur = (svg, x, y, fb) => `url("data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">' + svg + '</svg>')}") ${x} ${y}, ${fb}`;
const markerCur = col => svgCur(`<g transform="rotate(45 16 16)"><rect x="12" y="-2" width="8" height="22" rx="2" fill="${col}" stroke="#1d1f23" stroke-width="1"/><rect x="12" y="13" width="8" height="3" fill="#fff" opacity=".8"/><path d="M13 20h6l-2 7h-2z" fill="#3a3d42"/><path d="M15 27h2l-.5 3h-1z" fill="${col}"/></g>`, 6, 26, 'crosshair');
const CURSOR = {
  hand: 'default',
  blue: markerCur('#1f4fb4'), red: markerCur('#c62828'),
  eraser: svgCur('<g transform="rotate(-20 16 16)"><rect x="4" y="9" width="24" height="9" rx="2" fill="#3c4148" stroke="#1d1f23" stroke-width="1"/><rect x="4" y="17" width="24" height="5" rx="1" fill="#e6dfcb" stroke="#1d1f23" stroke-width="1"/></g>', 16, 18, 'cell'),
  pin: svgCur('<circle cx="16" cy="16" r="8" fill="#2b2f36" stroke="#121417" stroke-width="1"/><circle cx="13.5" cy="13" r="2.5" fill="#a9b0b9"/>', 16, 16, 'copy'),
  word: svgCur('<rect x="3" y="10" width="26" height="11" rx="2" fill="#fbf9f2" stroke="#3b3e44" stroke-width="1"/><rect x="3" y="19" width="26" height="2.5" fill="#3b3e44"/><path d="M7 15.5h14" stroke="#2b2f36" stroke-width="1.2" stroke-linecap="round"/>', 4, 15, 'copy'),
};
const TOOL_NAME = { hand: 'Hand', blue: 'Marker, blue end', red: 'Marker, red end', eraser: 'Eraser', pin: 'Magnet', word: 'Write a rule' };
const hintFor = t => (INK && (t === 'blue' || t === 'red') ? (t === 'red' ? 'Red: for an urgent to-do (when several are due, the robot does the red ones first). ' : '') + HINTS.inkblue
  : t === 'word' && inHand ? (CLASSIC ? 'Magnet "' + faceOf(inHand) + '" in hand. ' : '') + 'Point at a line to see what the robot would do; click to stick it there. Esc puts it down.'
  : CLASSIC && (t === 'pin' || t === 'word') ? (t === 'pin' ? 'Magnet "keep" in hand. ' : 'Write a rule: ') + HINTS[t].replace(/ Or touch a name.*?\./, '') : HINTS[t]);      // the old look has no dotted lines to touch (and no tool name before the hint)
export function setTool(t) {
  if (t !== 'blue' && t !== 'red' && wg) finishGroup(wg);       // putting the marker down: read what was written
  tool = t;
  inHand = null; currentWord = null;             // a tool taken from the tray is a fresh one; a sentence magnet is picked up from its tile (pickUp)
  magPv = null; closePick(); closeSlip();        // (stage 3: another tool puts the paper slip away; the label opens it again: openSlip)
  if (t === 'blue' || t === 'red') lastMarker = t;
  document.querySelectorAll('#tray .tool').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  showHand();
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
  // the person's strokes are drawn on a layer above the lines, strips and magnets (ink put on last is on top), under the notes
  inkTop = document.createElementNS(NS, 'svg'); inkTop.classList.add('ink', 'top'); B.appendChild(inkTop);
  inkDyn = document.createElementNS(NS, 'g'); inkTop.appendChild(inkDyn);
  planG = document.createElementNS(NS, 'g'); ink.appendChild(planG);     // feedforward: where the robot is about to go
  connG = document.createElementNS(NS, 'g'); ink.appendChild(connG);     // a pencil line from each note to the line it is about
  shownG = document.createElementNS(NS, 'g'); shownG.classList.add('shown'); ink.appendChild(shownG);   // arrows of errands shown on the sketch (demonstration)
  dragG = document.createElementNS(NS, 'g'); ink.appendChild(dragG);     // the arrow being drawn while a magnet is dragged with a marker
  pushG = document.createElementNS(NS, 'g'); pushG.classList.add('pushticks'); ink.appendChild(pushG);     // a pencil tick from a pushed-down to-do to its real time
  // the "now" mark is a dark round magnet on the ruler, with "now" written beside it (planner boards use a "today" magnet);
  // the span (word and magnet) is the handle
  nowEl = document.createElement('div'); nowEl.className = 'nowmark'; nowEl.innerHTML = '<span title="drag the now magnet down to see how the board will fade, and what the robot plans to have done by then"><b>now</b><i class="nowmag" aria-hidden="true"></i></span>'; B.appendChild(nowEl);
  futureEl = document.createElement('div'); futureEl.className = 'nowmark future'; futureEl.innerHTML = '<span class="flabel"></span>'; futureEl.style.display = 'none'; B.appendChild(futureEl);
  // the "now" mark is an instrument on the time ruler: drag it ahead and the ink fades as it will by then, if nobody fixes
  // anything and the robot sees nothing new (feedforward for the fading itself); let go and it springs back
  nowEl.querySelector('span').addEventListener('pointerdown', ev => {
    ev.stopPropagation(); ev.preventDefault();
    const t0 = api.now();
    const mv = e2 => { const [, y] = local(e2); scrub = Math.max(t0, Math.min(T_BOT, Math.round(yTime(y)))); showScrub(); };
    const upf = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); if (scrub != null) api.log('scrub', { to: scrub }); scrub = null; futureEl.style.display = 'none'; clearHover(); if (api.redraw) api.redraw(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', upf);
  });
  unknownZone = document.createElement('div'); unknownZone.className = 'heading';
  unknownZone.style.fontSize = '16px'; unknownZone.style.fontWeight = '400'; unknownZone.textContent = 'not sure where:'; B.appendChild(unknownZone);
  const stamp = document.createElement('div'); stamp.className = 'datestamp'; stamp.textContent = 'Saturday';     // as people date a shared board
  B.appendChild(stamp);
  const legend = document.createElement('div'); legend.className = 'legend';
  // the key: one meaning per ink colour (red is only for urgent), then the marks: faded, "?", blurry, magnet
  legend.innerHTML = CLASSIC ? '<span style="color:var(--ink-user)">blue: you</span> \u00b7 <span style="color:var(--ink-robot)">black: the robot saw it</span> \u00b7 '
    + '<span style="color:var(--ink-other)">green: someone told the robot</span> \u00b7 <span style="color:var(--ink-red)">red: you marked it urgent</span><br>faded: not sure any more \u00b7 ?: the robot doubts it now \u00b7 <span style="filter:blur(1px)">blurry</span>: not seen clearly \u00b7 magnet: stays fresh'
    : '<div class="k"><span style="color:var(--ink-user)"><b style="color:inherit">blue</b> you wrote it</span><span style="color:var(--ink-robot)"><b>black</b> the robot saw it</span><span style="color:var(--ink-other)"><b style="color:inherit">teal</b> someone told it</span>'
    + '<span style="color:var(--ink-red)"><b style="color:inherit">red</b> you marked it urgent</span>'
    + '<span><span class="faded">faded</span> it is not sure now</span><span><b class="dqk">?</b> the robot doubts it now</span><span><span class="blurry">blurry</span> only glimpsed</span><span><i class="mag lmag"></i>magnet: a rule you gave it</span></div>';      // 12/07 (stage 3): the magnets are sentences now
  B.appendChild(legend);
  if (QS.get('legend') === '0') legend.style.display = 'none';     // 12/08: ?legend=0 puts the key away (on a small window it covers the 11:00 end of the ruler and the sketch's edge)
  robotMag = document.createElement('div'); robotMag.className = 'magnet robotmag'; robotMag.textContent = 'robot'; B.appendChild(robotMag);
  for (const obj of WHERE_ORDER) {
    const m = document.createElement('div'); m.className = 'magnet'; m.dataset.obj = obj; m.textContent = OBJECTS[obj].label;
    if (CLASSIC) m.style.background = OBJECTS[obj].color; else m.style.setProperty('--dot', OBJECTS[obj].color);
    B.appendChild(m); magEls[obj] = m;
  }
  tray.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  addEventListener('keydown', ev => {                       // h b r e m: pick a tool without going to the tray
    if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA' || ev.metaKey || ev.ctrlKey) return;
    if (ev.key === 'Escape' && B.offsetParent) {   // 12/07: Esc closes a magnet's picker, then puts the magnet in hand down
      if (pickEl) { const back = pick0 && pick0.back; closePick(); if (back && back.isConnected) back.focus(); return; }
      if (tool === 'pin' || tool === 'word') { setTool('hand'); return; }
    }
    if (pickEl && pickEl.contains(ev.target)) return;
    const t = { h: 'hand', b: 'blue', r: 'red', e: 'eraser', m: 'pin', w: 'word' }[ev.key.toLowerCase()];
    if (t === 'word' && B.offsetParent) { openSlip(null); return; }      // (stage 3, T1) W: the "write a rule…" label, and its paper slip
    if (t && B.offsetParent) setTool(t);
  });
  B.addEventListener('pointerdown', down);
  B.addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  B.addEventListener('pointerleave', () => { inspect(null); if (!drag && !stroke) clearHover(); });
  new ResizeObserver(() => { W = B.clientWidth; H = B.clientHeight; drawStatic(); if (api.redraw) api.redraw(); }).observe(B);
  W = B.clientWidth; H = B.clientHeight; drawStatic();
  initMagnetUI();                               // 12/06 (Part B): magnets in hand and on lines (its listeners run next to down, move and up)
  setTool('hand');
}

// a new session: a clean board (no lines, smudges, notes or ink left from the last one)
export function reset() {
  if (!B) return;
  for (const d of [lineEls, pinEls, stickyEls, wordEls, stripEls]) for (const k of Object.keys(d)) { d[k].remove(); delete d[k]; }
  for (const k of Object.keys(layout)) delete layout[k];
  smudges.forEach(x => x.remove()); smudges = [];
  strokes = []; inkDyn.innerHTML = ''; setG(planG, ''); if (connG) setG(connG, '');
  if (shownG) shownG.innerHTML = ''; if (dragG) dragG.innerHTML = ''; if (pushG) { pushG.innerHTML = ''; pushG.dataset.k = ''; }
  for (const g of groups) { clearTimeout(g.timer); g.state = 'gone'; if (g.tag) g.tag.remove(); }
  groups = []; wg = null; closeFix(); if (ghostEl) { ghostEl.remove(); ghostEl = null; }
  if (magDrag && magDrag.ghost) magDrag.ghost.remove(); magDrag = null;      // 12/06 (Part B)
  magPv = null; magPoint = null; closePick();      // 12/07 (Part M); the tray keeps the magnets you made
  closeSlip(); if (offerEl) { offerEl.remove(); offerEl = null; }      // (stage 3) the paper slip and the robot's offer
  for (const d of [whereY, rowExtra]) for (const k of Object.keys(d)) delete d[k];
  closeWrite(); drag = null; stroke = null; erasing = false; dwell = null; hoverId = null; hoverObj = null; tapTodo = null; preview = null; hoverRobot = false;
  B.dataset.ready = '';
}

// ------------------------------------------------------------------ geometry
const timeY = t => H * (0.135 + RULE_SPAN * (t - T_TOP) / (T_BOT - T_TOP));
const yTime = y => T_TOP + (y / H - 0.135) / RULE_SPAN * (T_BOT - T_TOP);
function plan() {                             // the sketch fills the lower right of the board
  if (!CLASSIC) {                              // kept clear of long to-do lines on the left
    let PW = 0.455 * W, PH = PW * 0.7;
    if (PH > 0.4 * H) { PH = 0.4 * H; PW = PH / 0.7; }
    return { X0: 0.515 * W + (0.455 * W - PW) / 2, Y0: 0.555 * H, PW, PH };
  }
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
  for (const st of strokes) if (st.f) { st.pts = st.f.map(p => [p[0] * W, p[1] * H, p[2] ?? 0.5]); st.el.setAttribute('d', strokeD(st.pts, st.pen)); }
  for (const g of groups) { g.box = inkBox(g.strokes); placeTag(g); }
}
// a marker stroke: with a pen, its real pressure sets the width; with a mouse or a finger, its speed does
const strokeD = (pts, pen) => CLASSIC ? 'M' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L') : outline(pts, 4.2, !!pen);
function drawStatic() {
  if (!W) return;
  redrawInk();
  let s = '';
  if (!CLASSIC) {                              // marker ink: the ruler and the robot's sketch of the house
    s = sketchStatic();
    ink.querySelectorAll(':scope > .static').forEach(n => n.remove());
    const g0 = document.createElementNS(NS, 'g'); g0.classList.add('static'); g0.innerHTML = s;
    ink.insertBefore(g0, ink.firstChild);      // under the robot's route and the arrows (your strokes are on inkTop)
    unknownZone.style.left = (0.70 * W) + 'px'; unknownZone.style.top = (0.483 * H) + 'px';
    return;
  }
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
  ink.insertBefore(g, ink.firstChild);
  unknownZone.style.left = (0.70 * W) + 'px'; unknownZone.style.top = (0.483 * H) + 'px';
}

// the ruler and the sketch in marker: the robot drew the house from memory, a box per room (it is a belief, not a plan)
function sketchStatic() {
  const r = rng(4711);
  let s = '<g filter="url(#mb-ink)">';
  const x0 = W * G.rule;
  s += `<path d="${inkPath(wobble([x0, timeY(T_TOP) - 10], [x0, timeY(T_BOT) + 6], r, 0.6, 2), 2.4, { thinning: 0.25 })}" fill="#a3a9b0"/>`;
  for (let t = T_TOP; t <= T_BOT; t += 5) {
    const y = timeY(t), big = t % 15 === 0, len = big ? 9 : 4;
    if (t % 60 === 0 || big) s += `<path d="${inkPath(wobble([x0 - len / 2, y], [x0 + len, y], r, 0.3, 0.5), big ? 2.1 : 1.6, { thinning: 0.2 })}" fill="#a3a9b0"/>`;
    else s += `<circle cx="${(x0 + 3).toFixed(1)}" cy="${y.toFixed(1)}" r="1" fill="#b9bec4"/>`;
    if (big) s += `<text class="tick" data-t="${t}" x="${(W * G.lab).toFixed(1)}" y="${(y + 4.5).toFixed(1)}" text-anchor="end" font-family="Kalam, cursive" font-size="${t % 60 === 0 ? 14 : 13}" font-weight="${t % 60 === 0 ? 700 : 400}" fill="#7b8189">${fmt(t)}</text>`;
  }
  const p = plan();
  ROOM_IDS.forEach(id => {
    const R = ROOMS[id], [x, y] = toBoard(R.x, R.y), w = R.w / 100 * p.PW, h = R.h / 70 * p.PH;
    // a box per room, with a gap where its door is (the route goes through it); the entrance also has the front door
    const [dx, dy] = R.door, gap = 3 / 100 * p.PW, gx = toBoard(dx, dy)[0];
    const top = dy === R.y ? [[[x, y], [gx - gap, y]], [[gx + gap, y], [x + w, y]]] : [[[x, y], [x + w, y]]];
    const bot = dy === R.y + R.h ? [[[x + w, y + h], [gx + gap, y + h]], [[gx - gap, y + h], [x, y + h]]] : [[[x + w, y + h], [x, y + h]]];
    const fy0 = toBoard(100, 54)[1], fy1 = toBoard(100, 62)[1];
    const right = id === 'entrance' ? [[[x + w, y], [x + w, fy0]], [[x + w, fy1], [x + w, y + h]]] : [[[x + w, y], [x + w, y + h]]];
    for (const [a, b] of [...top, ...right, ...bot, [[x, y + h], [x, y]]])
      s += `<path d="${inkPath(wobble(a, b, r, 1.1, Math.hypot(b[0] - a[0], b[1] - a[1]) > 40 ? 6 : 2), 2.6)}" fill="#3a3f45" opacity=".82"/>`;
    s += `<text class="roomname" data-room="${id}" x="${(x + 6).toFixed(1)}" y="${(y + 17).toFixed(1)}" font-family="Kalam, cursive" font-size="13.5" fill="#4d5258">${R.label.toLowerCase()}</text>`;
  });
  return s + '</g>';
}
// a crossed-out line: one marker stroke through it, a little uphill
function strikeOver(el, e) {
  let sv = el.querySelector('svg.strike');
  if (!e.cancelled) { if (sv) sv.remove(); return; }
  const w = el.offsetWidth, h = el.offsetHeight || 24;
  if (sv && +sv.dataset.w === w) return;
  if (!sv) { sv = document.createElementNS(NS, 'svg'); sv.classList.add('strike'); el.appendChild(sv); }
  sv.dataset.w = w;
  let hsh = 0; for (const ch of e.id) hsh = (hsh * 31 + ch.charCodeAt(0)) % 9973;
  const r = rng(hsh + 7);
  sv.innerHTML = `<path d="${inkPath(wobble([2, h * 0.58], [w - 4, h * 0.44], r, 1.2, 5), 3)}" fill="currentColor"/>`;
}

// ------------------------------------------------------------------ rendering
function lineEl(e) {
  let el = lineEls[e.id];
  if (!el) {
    el = document.createElement('div'); el.className = 'line'; el.dataset.id = e.id;
    // .dq: a hand-written "?" after the words while the robot doubts the line (below its doubt threshold)
    // .wdot: on a where line, a dot in the thing's colour, the same as on its magnet on the sketch (CSS shows it on where lines only)
    el.innerHTML = '<i class="wdot" aria-hidden="true"></i><span class="when"></span><span class="txt"></span><span class="dq" aria-hidden="true"></span><span class="meta"></span><span class="tick"></span>';
    if (e.kind === 'loc' && OBJECTS[e.obj]) el.style.setProperty('--dot', OBJECTS[e.obj].color);
    // the keyboard can do what the instruments do, on the focused line (Tab to move between lines): X cross out,
    // Delete rub out, Enter still true, P magnet, arrow up/down move a to-do by 5 minutes
    el.tabIndex = 0; el.setAttribute('role', 'listitem');
    el.addEventListener('keydown', ev => keyOnLine(ev, e.id));
    // 12/07 (M4): with a magnet in hand, the focused line shows its preview, as the pointer does
    el.addEventListener('focus', () => { if (heldM() && el.matches(':focus-visible')) setPreview(e.id, heldM(), 'key'); });
    el.addEventListener('blur', () => { if (magPv && magPv.id === e.id && magPv.via === 'key') setPreview(null); });
    B.appendChild(el); lineEls[e.id] = el;
    if (e.kind === 'loc' || e.toldAt > 9 * 60 + 45) el.dataset.fresh = '1';
    // a to-do sits on a magnetic strip (under its ink); a new one is put on its strip at its time with a short slide-in
    if (e.kind === 'order' && !CLASSIC) {
      const st = document.createElement('div'); st.className = 'strip'; st.dataset.id = e.id; st.setAttribute('aria-hidden', 'true'); B.insertBefore(st, el); stripEls[e.id] = st;
      if (B.dataset.ready === '1' && !document.body.classList.contains('noanim')) el.dataset.slide = '1';
    }
    if (B.dataset.ready === '1' && !document.body.classList.contains('noanim') && !e.ink) writeOn(el, (e.text || '').length + 8);
  }
  return el;
}

// a new line appears as it is written: left to right, at the pace of a hand (classic: a quick wipe-in)
function writeOn(el, chars) {
  if (CLASSIC) { el.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 500, easing: 'ease-out' }); return; }
  el.animate([{ clipPath: 'inset(-4px 100% -4px 0)' }, { clipPath: 'inset(-4px 0 -4px 0)' }], { duration: Math.max(450, Math.min(1600, chars * 34)), easing: 'cubic-bezier(.3,.1,.6,1)' });
}
// 12/06 (Part D, D4): the now magnet dragged ahead shows the to-dos at that time too, as the robot plans them from what it
// remembers: each open to-do gets its planned time in pencil, with a pencil tick if the plan has it done by then. The hint
// counts them. (The list and the sketch show how faded each line will be then; the plan does not rewrite them.)
const AHEAD_MIN = 80;                          // the plan is run this far ahead while the now magnet is dragged (it stops at 11:00)
function showScrub() {
  const doubted = api.doubtedAt ? api.doubtedAt(scrub) : [];
  let plan = '';
  if (api.forecast && scrub > api.now()) {
    const fc = api.forecast(null, AHEAD_MIN);
    const open = Object.keys(layout).map(id => api.entry(id)).filter(e => e && e.kind === 'order' && !e.done && !e.cancelled && !e.failed && !e.erased);
    const n = open.filter(e => { const f = fc && fc.tasks[e.id]; return f && f.done != null && f.done <= scrub; }).length;
    if (open.length) plan = ' By then it plans to have done ' + n + ' of ' + open.length + (open.length > 1 ? ' to-dos.' : ' to-do.');
  }
  hintEl.textContent = 'At ' + fmt(scrub) + ', if nobody fixes anything and the robot sees nothing new, it will doubt: ' + (doubted.length ? doubted.join(', ') : 'nothing') + '.' + plan;
  sayUntil = performance.now() + 600;
  if (api.redraw) api.redraw();
}
export function scrubTo(t) { scrub = t; if (t == null) { futureEl.style.display = 'none'; } else showScrub(); }   // for the tests
let renderNow = 0;                           // the real time of the frame being drawn (t may be ahead while the now magnet is dragged)
export function render(mem, t, w, agent, stickies) {
  if (!W) return;
  const tNow = t; renderNow = t;
  if (magPv && api.previewSentence) { if (api.entry(magPv.id)) magPv.res = api.previewSentence(magPv.id, magPv.m); else magPv = null; }   // 12/07 (M4): as the clock runs
  if (scrub != null && scrub > t) t = scrub;           // previewing the board ahead: ink as it will be then
  const seen = new Set();
  // to-do column
  const ords = live(mem).filter(e => e.kind === 'order').sort((a, b) => (a.due ?? t) - (b.due ?? t));
  // the robot's plan from its memory (with the edit being dragged, if any): when it expects to finish each to-do
  const edit = preview && preview.spot ? { kind: 'move', obj: preview.obj, spot: preview.spot }
             : drag && drag.id && drag.moved && drag.kind === 'order' ? { kind: 'due', id: drag.id, due: drag.due } : null;
  const ahead = scrub != null && scrub > tNow;         // 12/06 (D4): the now magnet is dragged ahead
  const fc = api.forecast ? api.forecast(edit, ahead ? AHEAD_MIN : 30) : null;
  let prev = -1e9;
  const pushed = [];                            // to-dos pushed down by the one above: a short tick to their real time
  for (const e of ords) {
    const el = lineEl(e); seen.add(e.id);
    const l = lineText(e);
    const due = drag && drag.id === e.id ? drag.due : e.due;
    // a to-do after the end of the ruler waits at its bottom, with an arrow and its time (every to-do stays on the board)
    const beyond = (due ?? t) > T_BOT && !(drag && drag.id === e.id);
    el.classList.toggle('beyond', beyond);
    el.querySelector('.when').textContent = (beyond ? '\u2193 ' : '') + fmt(due ?? t);
    if (e.ink) setInk(el.querySelector('.txt'), e, l.txt, W * 0.468 - W * G.todo - 74, 30);
    else setTxt(el.querySelector('.txt'), l.txt);
    const meta = el.querySelector('.meta');
    if (drag && drag.id === e.id && drag.moved) {                     // feedforward while dragging: when the robot would set off
      const inf = api.info(e.id, due), d = inf && inf.departAt;
      meta.textContent = d == null ? '' : (e.by ? 'robot gets it there by ' + fmt(due) : 'robot sets off ~' + fmt(Math.max(t, d)));
    } else {
      meta.textContent = e.failed ? '✗ ' + e.failed :
        ((e.words || []).some(w => w.effect === 'hold') && !e.released && !e.done && !e.cancelled && (e.due ?? t) - t < 3 ? 'waiting for you: tap to go ahead' : '');
      if (!meta.textContent && e.prev && e.prev.due != null && e.prev.due !== e.due && t - e.prev.t < TRACE_MIN && !e.done) {
        const w0 = document.createElement('span'); w0.className = 'was'; w0.textContent = fmt(e.prev.due); meta.appendChild(w0);
      }
      const f = fc && fc.tasks[e.id];
      if (f && f.done != null && !e.done && !e.cancelled && !e.failed && e.due != null) {
        const late = !e.asap && f.done > e.due + (e.by ? 0.5 : 2), about = edit && edit.kind === 'move' && e.obj === edit.obj;
        if (late || e.by || about || ahead) {
          const bythen = ahead && f.done <= scrub;    // D4: the plan has it done by the time the now magnet is dragged to: a pencil tick
          const pl = document.createElement('span'); pl.className = 'plan' + (late ? ' late' : '') + (bythen ? ' bythen' : '');
          pl.textContent = (bythen ? '\u2713 ' : '') + (late ? 'late, plan ~' : 'plan ~') + fmt(f.done); pl.title = 'when the robot plans to finish this, from what it remembers'; meta.appendChild(pl);
        }
      }
      // 12/07 (M4): a magnet in hand over a line: the to-dos whose planned time it would change say so, in blue pencil
      const ch = magPv && magPv.res && magPv.res.ok ? (magPv.res.changes || []).find(c => c.id === e.id) : null;
      if (ch) {
        const pl = document.createElement('span'); pl.className = 'plan pvplan';
        pl.textContent = ch.to == null ? 'with it: not done by the robot' : 'with it: plan ~' + fmt(ch.to) + (ch.from != null ? ' (not ' + fmt(ch.from) + ')' : '');
        meta.querySelectorAll('.plan:not(.pvplan)').forEach(x => x.remove()); meta.appendChild(pl);
      }
    }
    if (e.reading && !(drag && drag.id === e.id && drag.moved)) meta.prepend(readingTag(e, el));
    // done by the robot: its printed tick and time; ticked done by you: your own tick (drawn in place) and "you, 10:05"
    el.querySelector('.tick').textContent = e.done ? (e.doneBy === 'user' ? 'you, ' + fmt(e.doneAt) : '✓ ' + fmt(e.doneAt)) : '';
    let y = drag && drag.id === e.id ? drag.y : timeY(Math.min(due ?? t, T_BOT));
    if (!(drag && drag.id === e.id)) { const y0 = y; y = Math.max(y, prev + TODO_GAP); prev = y; if (y - y0 > 6 && !beyond) pushed.push([y, timeY(due ?? t)]); }
    place(el, e, W * G.todo, y, t);
    if (!(drag && drag.id === e.id)) prev += (el.dataset.row2 === '1' ? 18 : el.classList.contains('wrapmeta') ? 13 : 0) + (rowExtra[e.id] || 0);   // 12/06: the row of magnets under the words pushes the next to-do down
    if (e.ink && !(drag && drag.id === e.id)) prev = Math.max(prev, y - 12 + el.offsetHeight - 12);     // handwriting is taller than a typed line
  }
  // a to-do pushed down by the one above it keeps a short pencil tick to its real time on the ruler
  if (pushG) {
    const x0 = W * G.rule + 3, x1 = W * G.todo - 2, key = pushed.map(p => p.map(Math.round).join(',')).join('|') + '|' + W;
    if (pushG.dataset.k !== key) {
      pushG.dataset.k = key;
      pushG.innerHTML = pushed.map(([y, ty]) => `<path d="M${x0.toFixed(1)},${ty.toFixed(1)} L${x1.toFixed(1)},${y.toFixed(1)}" stroke="#8b9097" stroke-width="1.4" stroke-linecap="round" fill="none"/>` +
                                         `<circle cx="${x0.toFixed(1)}" cy="${ty.toFixed(1)}" r="2" fill="#8b9097"/>`).join('');
    }
  }
  // where column (12/06: a row of magnets under a where line pushes the lines below it down a little: whereRows)
  whereRows(mem);
  WHERE_ORDER.forEach((obj, k) => {
    const e = live(mem).find(x => x.kind === 'loc' && x.obj === obj);
    if (!e) return;
    const el = lineEl(e); seen.add(e.id);
    const l = lineText(e);
    el.querySelector('.when').style.display = 'none';
    if (el.dataset.txt && el.dataset.txt !== l.txt && !document.body.classList.contains('noanim')) {      // the robot rewrote it
      if (CLASSIC) el.animate([{ backgroundColor: 'rgba(255,214,0,.45)' }, { backgroundColor: 'rgba(255,214,0,0)' }], { duration: 1400 });
      else writeOn(el, l.txt.length + 10);
    }
    else if (scrub == null) {                    // the robot saw the thing again where the line says: it goes over the worn words
      const lv = wearLevel(e, conf(e, t)), seenAgain = e.source === 'robot' && el.dataset.seen && e.seenAt > +el.dataset.seen + 0.01;
      if (+el.dataset.lvl >= 2 && lv === 0 && seenAgain && el.dataset.txt === l.txt && !document.body.classList.contains('noanim')) {
        writeOn(el, l.txt.length + 10); api.log('robot_goes_over', { id: e.id });
      }
      el.dataset.lvl = lv; el.dataset.seen = e.seenAt;
    }
    el.dataset.txt = l.txt;
    const txt = el.querySelector('.txt');
    const handwritten = e.ink && e.source === 'user' && e.ink.spot === e.spot;
    if (handwritten) setInk(txt, e, l.txt, W * 0.985 - W * 0.47 - 100, 25);
    else if (e.prev && e.prev.spot && e.spot && e.spot !== 'robot' && e.prev.spot !== e.spot && t - e.prev.t < TRACE_MIN) {
      delete txt.dataset.ink;
      // the old place stays, struck through, before the new one: a correction you can read
      const head = OBJECTS[e.obj].label + ' — ';
      txt.textContent = head;
      const w0 = document.createElement('span'); w0.className = 'was'; w0.textContent = SPOTS[e.prev.spot].label; txt.appendChild(w0);
      txt.appendChild(document.createTextNode(' ' + l.txt.slice(head.length)));      // the new place (or "somewhere in the bedroom")
    } else setTxt(txt, l.txt);
    el.querySelector('.meta').textContent = l.meta;
    if (handwritten && e.reading) el.querySelector('.meta').prepend(readingTag(e, el));
    el.classList.toggle('unknown', !e.spot);
    place(el, e, W * 0.47, whereY[obj] ?? H * (0.135 + k * 0.045), t);
  });
  B.dataset.ready = '1';
  for (const id of Object.keys(lineEls)) if (!seen.has(id)) {
    const el = lineEls[id], gone = mem.entries.find(x => x.id === id);
    if (el.dataset.smudged !== '1' && gone && gone.erased && !gone.undone) {        // erased: leave a smudge where it was
      el.dataset.smudged = '1';
      const sm = document.createElement('div'); sm.className = 'smudge'; sm.dataset.id = id;
      sm.textContent = el.querySelector('.txt').textContent;
      const L0 = layout[id] || { x: parseFloat(el.style.left), y: parseFloat(el.style.top) };
      sm.dataset.fx = L0.x / W; sm.dataset.fy = L0.y / H;           // stays put on the board when the window is resized
      B.appendChild(sm); smudges.push(sm);
    }
    el.remove(); delete lineEls[id]; delete layout[id];
    if (stripEls[id]) { stripEls[id].remove(); delete stripEls[id]; }
    if (pinEls[id]) { pinEls[id].remove(); delete pinEls[id]; }
    if (wordEls[id]) { wordEls[id].remove(); delete wordEls[id]; }
  }
  smudges = smudges.filter(sm => { if (seen.has(sm.dataset.id)) { sm.remove(); return false; } return true; });   // written back
  for (const sm of smudges) { sm.style.left = (+sm.dataset.fx * W) + 'px'; sm.style.top = (+sm.dataset.fy * H) + 'px'; }
  // now
  nowEl.style.left = (W * G.now0) + 'px'; nowEl.style.width = (W * (0.44 - G.now0)) + 'px'; nowEl.style.top = timeY(Math.min(tNow, T_BOT)) + 'px';
  if (!CLASSIC) {
    const ny = timeY(Math.min(tNow, T_BOT)), n0 = W * G.now0; let g0 = 0, g1 = 0;
    for (const e of ords) { const L0 = layout[e.id]; if (L0 && ny > L0.y - 2 && ny < L0.y + L0.h + 2) { g0 = L0.x - n0 - 4; g1 = L0.x + L0.w - n0 + 4; } }
    nowEl.style.setProperty('--g0', g0 + 'px'); nowEl.style.setProperty('--g1', g1 + 'px');
    for (const tk of ink.querySelectorAll('text.tick')) { const hide = Math.abs(timeY(+tk.dataset.t) - ny) < 13; if ((tk.style.visibility === 'hidden') !== hide) tk.style.visibility = hide ? 'hidden' : ''; }
  }
  if (scrub != null && scrub > tNow) {
    futureEl.style.display = ''; futureEl.style.left = (W * G.now0) + 'px'; futureEl.style.width = (W * (0.44 - G.now0)) + 'px'; futureEl.style.top = timeY(scrub) + 'px';
    futureEl.querySelector('span').textContent = 'the board at ' + fmt(scrub);
  } else futureEl.style.display = 'none';
  // the sketch: magnets where the robot thinks things are
  armGlides(mem);
  const p = plan(), bySpot = {}, unknown = [];
  for (const obj of WHERE_ORDER) {
    const e = live(mem).find(x => x.kind === 'loc' && x.obj === obj), m = magEls[obj];
    if (drag && drag.obj === obj && !drag.demo) { if (drag.plan) { const [bx, by] = toBoard(...drag.plan); m.style.left = bx + 'px'; m.style.top = by + 'px'; } continue; }
    if (!e) { m.style.display = 'none'; continue; }
    m.style.display = '';
    if (e.spot === 'robot') { const [x, y] = toBoard(w.robot.x, w.robot.y); setMag(m, x + 30, y - 14, 1, false); continue; }
    if (!e.spot) { unknown.push(obj); continue; }
    const key = roomOnly(e) ? '@' + roomOnly(e) : e.spot;      // only a room was given: the magnet sits in the middle of the room
    (bySpot[key] = bySpot[key] || []).push([obj, e]);
  }
  for (const [spot, list] of Object.entries(bySpot)) {
    const room = spot[0] === '@' ? spot.slice(1) : SPOTS[spot].room;
    const [bx, by] = spot[0] === '@' ? toBoard(...roomCenter(room)) : toBoard(SPOTS[spot].x, SPOTS[spot].y);
    if (CLASSIC) { list.forEach(([obj, e], k) => { const c = conf(e, t); setMag(magEls[obj], bx, by + (k - (list.length - 1) / 2) * 17, 0.35 + 0.65 * c, c < ASK_BELOW); }); continue; }
    const R = ROOMS[room], [rx, ry] = toBoard(R.x, R.y), rw = R.w / 100 * p.PW, rh = R.h / 70 * p.PH;
    // a stack of magnets on one place, kept whole and inside the room (below the room's name)
    const mh = magEls[list[0][0]].offsetHeight || 22, step = mh + 3, n = list.length;
    const y0 = Math.max(ry + 24 + mh / 2, Math.min(ry + rh - mh / 2 - 5 - (n - 1) * step, by - (n - 1) / 2 * step));
    list.forEach(([obj, e], k) => {
      const m = magEls[obj], c = conf(e, t), mw = m.offsetWidth || 60;
      const x = Math.max(rx + mw / 2 + 5, Math.min(rx + rw - mw / 2 - 5, bx));
      setMag(m, x, y0 + k * step, 0.45 + 0.55 * c, c < ASK_BELOW);
    });
  }
  unknown.forEach((obj, k) => setMag(magEls[obj], 0.70 * W + 150 + k * 70, 0.483 * H + 14, 0.9, true));
  for (const obj of WHERE_ORDER) {             // a tick you drew on a thing's magnet stays on the magnet, as long as its line holds
    const e = live(mem).find(x => x.kind === 'loc' && x.obj === obj), tk = tickShown(e, t);
    tickSvg(magEls[obj], tk && tk.via === 'magnet' ? tk : null);
  }
  let [rx, ry] = toBoard(w.robot.x, w.robot.y);
  if (!CLASSIC) {                              // the robot's own magnet steps aside rather than covering a thing's magnet
    const hit = () => Object.values(magEls).some(m => m.style.display !== 'none' && Math.abs(parseFloat(m.style.left) - rx) < (m.offsetWidth + robotMag.offsetWidth) / 2 + 2 && Math.abs(parseFloat(m.style.top) - ry) < 22);
    const ry0 = ry;
    for (const dy of [-24, 24, -48, 48]) { if (!hit()) break; ry = ry0 + dy; }
  }
  setMag(robotMag, rx, ry, 1, false);
  drawPlan(mem, tNow, w, agent);
  drawShown(mem);
  // 12/07 (U2): the robot pointed at: its to-do and the where line it relies on (and that thing's magnet) light up instead
  const rn = hoverRobot && api.robotNow ? api.robotNow() : null, rnObj = rn && rn.line ? rn.line.replace(/^loc:/, '') : null;
  // 12/07 (M5): a stuck magnet pointed at lights its line, the to-dos it bears on and the thing's magnet on the sketch
  const pe = !rn && magPoint && api.magnetEffects ? pointEffects() : null;
  robotMag.classList.toggle('hl', !!rn);
  for (const [obj, m] of Object.entries(magEls)) m.classList.toggle('hl', rn ? rnObj === obj : pe ? pe.obj === obj : hoverObj === obj);
  for (const [id, el] of Object.entries(lineEls)) { const e = mem.entries.find(x => x.id === id); el.classList.toggle('hl', rn ? id === rn.task || id === rn.line : pe ? pe.lines.includes(id) : !!(e && hoverObj && e.obj === hoverObj && id !== hoverId)); }
  drawMarks(pe);                                 // 12/07: the preview's marks on the ruler (M4), or the pointed magnet's (M5)
  drawBadges(mem);                               // 12/06 (Part B): what is stuck on a where line shows on the thing's magnet too
  renderStickies(stickies.concat(magNotes()));   // the robot's questions, and (Part B) the note with a magnet's other readings and its notes to Sam
  drawLoadables();
  drawOffer();                                   // 12/07 (stage 3, T2): the robot's offer, at the end of its line
  placeFix();
  placePick();                                   // 12/07: an open picker stays at its magnet when the lines move
  if (slipEl && slipEl._id) placeSlip();         // (stage 3, T1) a line's paper slip stays beside its line
}

// the robot's next errand, drawn as a dotted marker line over the sketch: from where it is, to where its memory says
// the thing is, to where it has to go. A plan built on a faded line is drawn faded.
function drawPlan(mem, t, w, agent) {
  let e = agent.task ? mem.entries.find(x => x.id === agent.task) : null;
  if (!e) e = live(mem).filter(x => x.kind === 'order' && !x.done && !x.cancelled && !x.failed && x.due != null && x.due - t < 12)
                       .sort((a, b) => a.due - b.due)[0];
  let pv = null;                               // a magnet in hand: show the errand that uses that thing, as it would go if dropped here
  if (preview && preview.spot && preview.demo) {  // dragged with a marker: the errand being shown, from where the board says the thing is
    const l = locOf(mem, preview.obj), legs = [], col = '#1f4fb4';
    if (w.robot.carrying !== preview.obj && knownSpot(l)) legs.push(l.spot);
    legs.push(preview.spot);
    let pts = [[w.robot.x, w.robot.y]], p0 = pts[0];
    for (const sp of legs) { const q = [SPOTS[sp].x, SPOTS[sp].y]; pts = pts.concat(route(p0, q)); p0 = q; }
    const bp = pts.map(q => toBoard(...q).map(v => v.toFixed(1)).join(',')), P = plan();
    setG(planG, `<polyline points="${bp.join(' ')}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round" opacity=".8"/>` +
      `<text x="${(P.X0 + P.PW).toFixed(1)}" y="${(P.Y0 - 7).toFixed(1)}" text-anchor="end" font-family="Kalam, cursive" font-size="13" fill="${col}">if you let go: bring the ${OBJECTS[preview.obj].label} to the ${SPOTS[preview.spot].label}${l && w.robot.carrying !== preview.obj && !knownSpot(l) ? ' (after looking)' : ''}</text>` + dropMark(preview.spot, null));
    return;
  }
  if (preview && preview.spot) {
    const pe = live(mem).filter(x => x.kind === 'order' && x.verb === 'bring' && x.obj === preview.obj && !x.done && !x.cancelled && !x.failed)
                        .sort((a, b) => (a.due ?? 0) - (b.due ?? 0))[0];
    if (pe && w.robot.carrying !== pe.obj) { e = pe; pv = preview.spot; }
  }
  // 12/07 (M4): a magnet in hand over a line that changes where the robot would go first: that way, in blue pencil
  const mr = !pv && magPv && magPv.res && magPv.res.ok ? magPv.res.route : null, mre = mr ? mem.entries.find(x => x.id === mr.todo) : null;
  if (mre && SPOTS[mr.via]) { e = mre; pv = mr.via; }
  // 12/06 (Part D, D1a): a to-do pointed at shows its own errand, in place of the next one, until the pointer leaves. Not a
  // done, crossed-out or failed to-do, not one that somebody else does, and not while something is dragged. The to-do the
  // robot is on (or the next one) keeps its way from the robot. Any other is drawn from where the board says the thing is to
  // where it goes: where the robot will set off from is not known yet. A to-do with no thing: the way to its place.
  let own = null;
  const hid = hoverId || tapTodo;                // tapTodo: a finger held on a to-do (a touch screen has no hover)
  if (!preview && !mre && !stroke && !(drag && (drag.obj || drag.moved)) && hid) {
    const h = mem.entries.find(x => x.id === hid);
    if (h && h.kind === 'order' && !h.erased && !h.done && !h.cancelled && !h.failed && !(h.words || []).some(x => x.effect === 'other_does')) { own = e && e.id === h.id ? 'same' : 'other'; e = h; }
  }
  if (!e) { setG(planG, preview && preview.spot ? dropMark(preview.spot, null, preview.note ? noteTag(preview) : null) : ''); return; }
  const legs = [], here = [w.robot.x, w.robot.y];
  let doubt = 1, from = here, after = false;
  if (e.verb === 'bring') {
    const l = locOf(mem, e.obj);
    if (w.robot.carrying === e.obj) legs.push(e.to);
    else if (pv) legs.push(pv, e.to);
    else if (knownSpot(l)) { doubt = conf(l, t); if (own === 'other') { from = [SPOTS[l.spot].x, SPOTS[l.spot].y]; legs.push(e.to); } else legs.push(l.spot, e.to); }
    else if (own === 'other') { from = null; after = true; legs.push(e.to); }      // no place on the board: only where it goes, "(after looking)"
    else legs.push(null);                      // the robot does not know where it is (no place, or rubbed out): "(looking)"
  } else {
    const co = own === 'other' && (e.checkObj || (e.verb === 'look' && e.obj));       // "go and check the keys": where the board has them now
    legs.push((co && knownSpot(locOf(mem, co))) || e.to);
  }
  let pts = from ? [from] : [], p = from;
  for (const sp of legs) {
    if (!sp) break;
    const q = [SPOTS[sp].x, SPOTS[sp].y];
    pts = p ? pts.concat(route(p, q)) : [q]; p = q;
  }
  const bp = pts.map(q => toBoard(...q).map(v => v.toFixed(1)).join(','));
  const end = (bp[bp.length - 1] || '0,0').split(',');
  if (!bp.length) after = false;
  const col = pv ? '#1f4fb4' : '#2b2f36', op = (0.25 + 0.6 * doubt).toFixed(2);     // dark: red is only for urgent
  let s = (bp.length > 1 ? `<polyline points="${bp.join(' ')}" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round" opacity="${op}"/>` : '') +
          (bp.length > 1 || after ? `<circle cx="${end[0]}" cy="${end[1]}" r="4.5" fill="none" stroke="${col}" stroke-width="2" opacity="${op}"/>` : '');
  const P = plan();
  s += `<text x="${(P.X0 + P.PW).toFixed(1)}" y="${(P.Y0 - 7).toFixed(1)}" text-anchor="end" font-family="Kalam, cursive" font-size="13" fill="${col}" opacity="0.9">${mre && pv ? 'with this magnet, first to the ' + SPOTS[pv].label + ': ' : pv ? (preview.note ? 'if you answer ' + ROOMS[preview.room].label.toLowerCase() + ': ' : 'if you drop it here: ') : own ? 'this to-do: ' : 'next: '}${e.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}${after ? ' (after looking)' : legs[0] === null ? (AGENT.park ? ' (waiting for your note)' : ' (looking)') : ''}</text>`;
  if (pv) s += dropMark(pv, e, preview && preview.note ? noteTag(preview) : null);
  setG(planG, s);
}
// an SVG group rewritten only when what it shows changed (12/06: no new elements every frame)
function setG(g, s) { if (g._s !== s) { g._s = s; g.innerHTML = s; } }
// a room button on a note: the ring is on the place the robot will look first, and its tag says the room
const noteTag = pv => ROOMS[pv.room].label.toLowerCase() + ': ' + SPOTS[pv.spot].label + ' first';
// where a dragged magnet would land: a small ring on that place and its name
function dropMark(spot, e, label = null) {
  const [x, y] = toBoard(SPOTS[spot].x, SPOTS[spot].y);
  if (!CLASSIC) {                              // a soft blue target and the place's name on a tag
    const lab = label || SPOTS[spot].label, tw = lab.length * 6.6 + 14, R = ROOMS[SPOTS[spot].room], P = plan();
    const rx0 = toBoard(R.x, R.y)[0], rx1 = rx0 + R.w / 100 * P.PW, tx = Math.max(rx0 + tw / 2 + 4, Math.min(rx1 - tw / 2 - 4, x));
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="17" fill="rgba(31,79,180,.10)" stroke="#1f4fb4" stroke-width="2" stroke-dasharray="5 3.5"/>` +
           `<rect x="${(tx - tw / 2).toFixed(1)}" y="${(y + 20).toFixed(1)}" width="${tw.toFixed(1)}" height="19" rx="9.5" fill="#1f4fb4"/>` +
           `<text x="${tx.toFixed(1)}" y="${(y + 33.5).toFixed(1)}" text-anchor="middle" font-family="Kalam, cursive" font-size="13" fill="#fff">${lab}</text>`;
  }
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="15" fill="none" stroke="#1f4fb4" stroke-width="2.2" stroke-dasharray="4 3"/>` +
         `<text x="${x.toFixed(1)}" y="${(y + 22).toFixed(1)}" text-anchor="middle" font-family="Kalam, cursive" font-size="13" fill="#1f4fb4">${label || SPOTS[spot].label}</text>`;
}
// where a magnet dropped at board point (x, y) would go: the nearest place in the room under it, or null
function dropSpot(x, y) {
  const [px, py] = toPlan(x, y), room = roomAt(px, py);
  if (!(px >= 0 && px <= 100 && py >= 0 && py <= 70) || room === 'hall') return null;
  let best = null, bd = 1e9;
  for (const [k, s] of Object.entries(SPOTS)) if (s.room === room && k !== 'living.plants') {
    const dd = Math.hypot(s.x - px, s.y - py); if (dd < bd) { bd = dd; best = k; }
  }
  return best;
}

function keyOnLine(ev, id) {
  const e = api.entry(id); if (!e || ev.metaKey || ev.ctrlKey) return;
  const k = ev.key;
  if (k === 'Enter' && heldM()) {    // 12/07 (Part M): a magnet in hand goes on the focused line
    ev.preventDefault(); ev.stopPropagation(); stickHeld(id, 'key'); api.log('key_edit', { id, key: 'Enter', magnet: faceOf(heldM()) }); return;
  }
  if (k === 'x' || k === 'X') api.strike(id);
  else if (k === 'Delete' || k === 'Backspace') api.erase(id);
  else if (k === 'Enter') api.confirm(id);
  else if (k === 'p' || k === 'P') api.pin(id);
  else if ((k === 'c' || k === 'C') && e.reading) {   // the corrections of a handwritten or shown line, focus on the first
    ev.preventDefault(); ev.stopPropagation(); openFix(id, null); api.log('key_edit', { id, key: k });
    const b0 = fixEl && fixEl.querySelector('.fopts button'); if (b0) b0.focus(); return;
  }
  else if ((k === 'ArrowUp' || k === 'ArrowDown') && e.kind === 'order' && !e.done && e.due != null) {
    const due = Math.max(T0, Math.min(T_BOT - 5, e.due + (k === 'ArrowDown' ? 5 : -5)));
    if (due !== e.due) api.reschedule(id, due);
  } else return;
  ev.preventDefault(); ev.stopPropagation(); api.log('key_edit', { id, key: k });
  if (api.redraw) api.redraw();
  const el = lineEls[id]; if (el && document.activeElement !== el) el.focus();
}
// the robot doubts a line (it is below the robot's own threshold): a "?" after it. Not on done, crossed-out or pinned
// lines, nor on a where line that already says "?" (no place) or "with the robot"
const doubtedAt = (e, c) => c < ASK_BELOW && !e.done && !e.cancelled && !e.pinned && !(e.kind === 'loc' && (!e.spot || e.spot === 'robot'));
// how worn the ink is (0 fresh .. 4): the mb-wear1..4 filters in index.html
const wearLevel = (e, c) => e.done || e.cancelled ? 0 : c > 0.8 ? 0 : c > 0.62 ? 1 : c > 0.46 ? 2 : c > 0.3 ? 3 : 4;
// how the robot read the words on a word magnet (shown on the magnet as a small sign, and said on hover)
const WORD_READ = { ask: 'the robot read it as: ask me before acting on this line', hold: 'the robot read it as: wait for my tap before doing it',
                    fresh: 'the robot read it as: this line is right, do not doubt it', none: 'the robot did not understand these words: the magnet does nothing' };
// 12/06 (Part A): your tick stays as your own ink, tied to its line (or to the thing's magnet). On a where line it goes when
// the robot rewrites the line or doubts it again (its "?" takes the tick's place); on a to-do it stays while you have it done.
// While the now magnet is dragged ahead the tick is only hidden; at the real time it is gone for good.
function tickShown(e, t) {
  const k = e && e.tick; if (!k || k.gone || e.erased) return null;
  if (e.kind === 'order') return e.done && e.doneBy === 'user' ? k : null;
  const ok = e.source === 'user' && e.spot === k.spot && e.seenAt >= k.t - 0.001, doubted = conf(e, t) < ASK_BELOW;
  if (ok && !doubted) return k;
  if (!ok || t <= renderNow + 0.001) k.gone = true;
  return null;
}
// draws a tick (points relative to the host's top-left, in board px) inside a line or a magnet; removes it when k is null
function tickSvg(host, k) {
  let sv = host.querySelector(':scope > svg.utick');
  if (!k) { if (sv) sv.remove(); return; }
  const key = k.t + '|' + k.via + '|' + k.pts.length + '|' + k.pts[0].join(',');
  if (sv && sv.dataset.k === key) return;
  if (!sv) { sv = document.createElementNS(NS, 'svg'); sv.classList.add('utick'); sv.setAttribute('aria-hidden', 'true'); host.appendChild(sv); }
  sv.dataset.k = key;
  const d = strokeD(k.pts, k.pen);
  sv.innerHTML = CLASSIC ? `<path d="${d}" fill="none" stroke="${k.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="${d}" fill="${k.color}"/>`;
}
// 12/06 (agent S2b, asked by the coordinator): a to-do's strip never reaches into the where column, nor over the heading of
// the sketch. The strip ends where the to-do column ends. Words that would pass that end are written a little smaller, as on
// a real board when the room runs out; words too long even for that go onto a second row. A place for the "?" is kept free,
// so the words do not change size when the robot starts to doubt the to-do. Worked out once per text and board width.
const TODO_END = 0.464;                          // the to-do column ends here (of the board's width); the where column starts at 0.47
const stripW = (w, x) => Math.max(40, Math.min(w + 4, W * TODO_END - x + 2));
function fitWords(el, x) {
  const tx = el.querySelector('.txt'); if (!tx) return;
  const room = Math.max(90, W * TODO_END - x - 80);      // the row, less the padding, the time (54 px) and a place for the "?"
  const key = tx.textContent + '|' + tx.children.length + '|' + Math.round(room) + '|' + (document.fonts ? document.fonts.status : '');
  if (el.dataset.fit === key) return;
  el.dataset.fit = key;
  for (const p of ['fontSize', 'whiteSpace', 'maxWidth', 'verticalAlign']) if (tx.style[p]) tx.style[p] = '';
  if (tx.querySelector('.inksvg')) return;        // your own handwriting is already scaled to the row (setInk)
  const w0 = tx.offsetWidth; if (w0 <= room) return;
  tx.style.fontSize = (Math.max(0.74, room / w0) * 100).toFixed(1) + '%';
  if (room / w0 < 0.74) { tx.style.whiteSpace = 'normal'; tx.style.maxWidth = room.toFixed(0) + 'px'; tx.style.verticalAlign = 'top'; }
}
function place(el, e, x, y, t) {
  const c = conf(e, t), src = e.red ? 'red' : e.source, doubted = doubtedAt(e, c);
  const lifted = !!(drag && drag.id === e.id && drag.moved && e.kind === 'order');
  el.className = 'line ' + src + (e.cancelled ? ' cancelled' : '') + (e.done ? ' done' : '') + (el.classList.contains('hover-hint') ? ' hover-hint' : '') + (el.classList.contains('atnow') ? ' atnow' : '') +
    (api.activeTask() === e.id ? ' active-task' : '') + (e.kind === 'loc' && !e.spot ? ' unknown' : '') + (e.kind === 'loc' ? ' where' : '') + (doubted ? ' doubted' : '') +
    (el.classList.contains('beyond') ? ' beyond' : '') + (e.done && e.doneBy === 'user' ? ' udone' : '') + (lifted ? ' lifted' : '');
  const dq = el.querySelector('.dq'); if (dq && dq.textContent !== (doubted ? '?' : '')) dq.textContent = doubted ? '?' : '';
  el.style.left = x + 'px'; el.style.top = (y - 12) + 'px';
  if (!CLASSIC && e.kind === 'order') {         // a to-do whose notes (plan, was, sets off) would run into the next column: notes on a second line
    const q = c0 => { const n = el.querySelector(c0); return n && n.textContent ? n.offsetWidth : 0; };
    fitWords(el, x);                              // 12/06: its words stay inside the to-do column too
    const need = q('.when') + q('.txt') + q('.dq') + q('.meta') + q('.tick') + 24;
    el.classList.toggle('wrapmeta', (q('.meta') > 0 || q('.tick') > 0) && x + need > W * 0.468);
  }
  if (!el.dataset.tilt) {                         // handwriting is never quite level: a fixed small tilt per line
    let h = 0; for (const ch of e.id) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    el.dataset.tilt = (((h % 9) - 4) * 0.11).toFixed(2); el.style.transform = 'rotate(' + el.dataset.tilt + 'deg)';
  }
  // what a screen reader says for the line: its text, who wrote it, and whether the robot doubts it
  const who = e.red ? 'urgent, written by you' : { user: 'written by you', robot: 'seen by the robot', other: 'told by ' + (e.who || 'someone') }[e.source] || '';
  const parts = ['.when', '.txt', '.meta', '.tick'].map(q => { const n = el.querySelector(q); return n && n.style.display !== 'none' ? n.textContent : ''; }).filter(Boolean);
  // "only glimpsed" (and blur) is about how the robot saw a thing; a place you gave (even only a room) is never glimpsed
  const glimpsed = e.kind === 'loc' && e.clarity < 0.9 && e.spot && e.spot !== 'robot' && e.source !== 'user';
  el.setAttribute('aria-label', parts.join(' ').replace(/\s+/g, ' ').trim() + '. ' + who + (e.cancelled ? ', crossed out' : '') + (e.done ? ', done' : '') +
    (c < ASK_BELOW ? ', the robot doubts this' : '') + (glimpsed ? ', only glimpsed' : '') + (e.pinned ? ', magnet on it' : ''));
  const blur = glimpsed ? (1 - e.clarity) * 1.5 : 0;
  // pale ink means one thing only: the robot is less sure. A done to-do keeps its ink (the tick says done), and so does a
  // crossed-out one (the stroke says it)
  if (CLASSIC) {
    el.style.opacity = e.done || e.cancelled ? 1 : (0.16 + 0.84 * c).toFixed(3);
    el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none';
  } else {
    // fading is ink wearing off: lighter, and broken up more and more (wear1..4 in index.html) as the robot's confidence drops
    const lvl = wearLevel(e, c);
    el.style.opacity = e.done || e.cancelled ? 1 : (0.5 + 0.5 * c).toFixed(3);
    el.style.filter = 'none';
    // handwriting keeps its strokes whole until it fades (the streak texture would cut a thin crossbar away)
    const wf = (lvl ? `url(#mb-wear${lvl})` : e.ink && (e.kind === 'order' || e.ink.spot === e.spot) ? 'none' : 'url(#mb-ink)') + (blur > 0.05 ? ` blur(${(blur * 0.75).toFixed(2)}px)` : '');
    for (const sp of el.querySelectorAll('.txt, .when')) if (sp.style.filter !== wf) sp.style.filter = wf;
    strikeOver(el, e);
  }
  // your tick on this line, in your own ink, where you drew it (a tick on the thing's magnet is drawn on the magnet)
  const tk = tickShown(e, t);
  tickSvg(el, tk && tk.via !== 'magnet' ? tk : null);
  if (e.kind === 'order') {                       // "you, 10:05" goes after your tick when you drew it after the words
    const sp = el.querySelector('.tick'), m0 = parseFloat(sp.style.marginLeft) || 0;
    let m = '';
    if (tk && e.doneBy === 'user' && !el.classList.contains('wrapmeta')) {
      const left0 = sp.offsetLeft - (m0 || 6), xs = tk.pts.map(p => p[0]);
      if (Math.min(...xs) > left0 - 30) m = Math.max(6, Math.max(...xs) + 6 - left0) + 'px';
    }
    if (sp.style.marginLeft !== m) sp.style.marginLeft = m;
  }
  layout[e.id] = { x, y: y - 12, w: el.offsetWidth, h: el.offsetHeight || 24 };
  if (tk && tk.via !== 'magnet') {                 // the line's box (and its strip) take in the tick
    const bx = Math.max(...tk.pts.map(p => p[0])) + 5;
    if (bx > layout[e.id].w) layout[e.id].w = bx;
  }
  const st = stripEls[e.id];
  if (st) {                                       // the to-do's strip: under the line, the same size and tilt; lifted while dragged
    const sw = stripW(layout[e.id].w, x), sh = layout[e.id].h;
    st.style.left = (x - 2) + 'px'; st.style.top = (y - 12) + 'px'; st.style.width = sw + 'px'; st.style.height = sh + 'px';
    if (st.style.transform !== el.style.transform) st.style.transform = el.style.transform;
    st.classList.toggle('lifted', lifted);
    st.classList.toggle('beyond', el.classList.contains('beyond'));
    if (el.dataset.slide === '1') {               // a new to-do: the robot puts it on its strip at its time
      delete el.dataset.slide;
      const r0 = el.style.transform || 'rotate(0deg)', kf = [{ transform: 'translateX(-38px) ' + r0, opacity: 0 }, { transform: r0, opacity: 1 }];
      st.animate(kf, { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' });
      el.animate([{ transform: 'translateX(-38px) ' + r0 }, { transform: r0 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  }
  placeMagnets(el, e, x, y);                     // 12/06 (Part B): the magnets on this line; 12/07 (Part M): each a sentence, "keep" too
  const disc = e.pinned && CLASSIC;              // the old look keeps its round magnet at the start of the line
  if (disc && !pinEls[e.id]) { const pn = document.createElement('div'); pn.className = 'pin'; pn.dataset.id = e.id; B.appendChild(pn); pinEls[e.id] = pn; }
  if (!disc && pinEls[e.id]) { pinEls[e.id].remove(); delete pinEls[e.id]; }
  if (pinEls[e.id]) { pinEls[e.id].style.left = (x - 20) + 'px'; pinEls[e.id].style.top = (y - 9) + 'px'; }
}
// the text of a line, or the person's own handwriting scaled to the row (with the words for a screen reader)
function setTxt(el, text) { if (el.dataset.ink || el.children.length || el.textContent !== text) { delete el.dataset.ink; el.textContent = text; } }
function setInk(el, e, text, maxW, targetH) {
  const ink = e.ink, s = Math.min(targetH / ink.h, Math.max(60, maxW) / ink.w), key = ink.id + '|' + s.toFixed(3);
  if (el.dataset.ink !== key) { el.dataset.ink = key; el.innerHTML = inkSVG(ink, ink.w * s, ink.h * s) + '<span class="sr"></span>'; }
  const sr = el.querySelector('.sr'); if (sr && sr.textContent !== text) sr.textContent = text;
}
// the robot's reading of a handwritten (or shown) line, small, beside it; one tap opens the corrections
// (one element per line, kept across frames: the meta row is rewritten every frame and the tag is put back in it)
function readingTag(e, el) {
  const rd = el._rd || (el._rd = document.createElement('span'));
  const cls = 'rd' + (e.reading.by === 'you' ? ' fixed' : '') + (e.reading.by === 'shown' ? ' shown' : '');
  const txt = (e.reading.by === 'shown' ? 'shown: ' : e.reading.by === 'you' ? '' : 'read: ') + readingOf(e);
  if (rd.className !== cls) rd.className = cls;
  if (rd.textContent !== txt) { rd.textContent = txt; rd.title = (e.reading.read ? 'the robot read "' + e.reading.read + '"' : 'what the robot understood') + '; tap to correct'; }
  return rd;
}
// a marker arrow on the sketch from a to b (an errand shown by dragging a magnet with the marker)
function arrowInk(a, b, seed, col, op) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 34) return '';
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, off = Math.min(40, 30 * Math.abs(ux) + 13 * Math.abs(uy) + 4);
  const a2 = [a[0] + ux * off, a[1] + uy * off], b2 = [b[0] - ux * 7, b[1] - uy * 7];
  let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  const bow = (h % 2 ? 1 : -1) * 0.14 * L, c = [(a2[0] + b2[0]) / 2 - uy * bow, (a2[1] + b2[1]) / 2 + ux * bow], pts = [];
  for (let k = 0; k <= 16; k++) { const f = k / 16, g = 1 - f; pts.push([g * g * a2[0] + 2 * g * f * c[0] + f * f * b2[0], g * g * a2[1] + 2 * g * f * c[1] + f * f * b2[1], 0.5]); }
  const dl = Math.hypot(b2[0] - c[0], b2[1] - c[1]) || 1, dx = (b2[0] - c[0]) / dl, dy = (b2[1] - c[1]) / dl;
  const head = ang => { const cs = Math.cos(ang), sn = Math.sin(ang), hx = -(dx * cs - dy * sn), hy = -(dx * sn + dy * cs); return [[b2[0], b2[1], 0.5], [b2[0] + hx * 8, b2[1] + hy * 8, 0.5], [b2[0] + hx * 15, b2[1] + hy * 15, 0.5]]; };
  return `<g opacity="${op}" fill="${col}"><path d="${outline(pts, 4)}"/><path d="${outline(head(0.5), 3.6)}"/><path d="${outline(head(-0.5), 3.6)}"/></g>`;
}
// errands shown on the sketch stay drawn while they are open: from the thing's magnet (wherever the board now says it
// is: the robot generalised from the place to the thing) to where it should go
function drawShown(mem) {
  if (!shownG) return;
  let s = '', key = '';
  for (const e of live(mem)) {
    if (e.kind !== 'order' || !e.shown || e.done || e.cancelled || e.failed || !e.obj || !SPOTS[e.to]) continue;
    const m = magEls[e.obj]; if (!m || m.style.display === 'none') continue;
    const a = [parseFloat(m.style.left), parseFloat(m.style.top)], b = toBoard(SPOTS[e.to].x, SPOTS[e.to].y);
    key += e.id + a.map(Math.round) + b.map(Math.round);
    s += arrowInk(a, b, e.id, '#1f4fb4', 0.7);
  }
  if (shownG.dataset.k !== key) { shownG.dataset.k = key; shownG.innerHTML = s; }
}
function setMag(m, x, y, op, loose) { m.style.left = x + 'px'; m.style.top = y + 'px'; m.style.opacity = op.toFixed(3); m.classList.toggle('loose', loose); }
// 12/06 (Part D, D2a): when a where line changes place, its magnet glides to the new place (about 0.7 s, style.css .magnet.glide)
// instead of jumping, so the eye sees on the sketch what changed in the list. Not for a magnet the person holds or has just let
// go of (they put it there themselves), not while the robot carries the thing (the magnet rides on the robot), not on the first
// frame of a morning or after a resize, not under noanim.
let glideKeys = {}, glideMem = null, glideW = 0, heldAt = {};
function armGlides(mem) {
  const first = glideMem !== mem || glideW !== W, now = performance.now(), still = document.body.classList.contains('noanim');
  glideMem = mem; glideW = W;
  for (const obj of WHERE_ORDER) {
    const e = live(mem).find(x => x.kind === 'loc' && x.obj === obj), m = magEls[obj];
    const key = !e ? 'none' : e.spot === 'robot' ? 'robot' : !e.spot ? '?' : roomOnly(e) ? '@' + roomOnly(e) : e.spot, old = glideKeys[obj];
    glideKeys[obj] = key;
    if (drag && drag.obj === obj && !drag.demo) { heldAt[obj] = now; continue; }
    if (first || still || !m || old === undefined || old === key || old === 'none' || key === 'none' || old === 'robot' || key === 'robot' || now - (heldAt[obj] || -1e9) < 400) continue;
    m.classList.add('glide'); clearTimeout(m._glide); m._glide = setTimeout(() => m.classList.remove('glide'), 800);
  }
}

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const box = el => ({ x: parseFloat(el.style.left) || 0, y: parseFloat(el.style.top) || 0, w: el.offsetWidth, h: el.offsetHeight });
function renderStickies(list) {
  const keep = new Set(), placed = [];
  // while the robot asks where a thing is, that thing's magnet pulses slowly: the note's question has a place on the sketch
  const askedObj = new Set(list.filter(s => s.ctx && s.ctx.kind === 'loc' && s.ctx.obj).map(s => s.ctx.obj));
  for (const [obj, m] of Object.entries(magEls)) if (m.classList.contains('asked') !== askedObj.has(obj)) m.classList.toggle('asked', askedObj.has(obj));
  if (preview && preview.note && !list.some(s => s.id === preview.note)) preview = null;     // its note is gone
  for (const s of list) {
    keep.add(s.id);
    let el = stickyEls[s.id];
    if (!el) {
      el = document.createElement('div'); el.className = 'sticky' + (s.kind ? ' ' + s.kind : ''); el.style.setProperty('--rot', s.rot + 'deg'); el.style.transform = `rotate(${s.rot}deg)`;
      el.innerHTML = `<div class="from">from the robot, ${fmt(s.t)}</div><div class="q"></div><div class="opts"></div>`;
      if (s.from) el.querySelector('.from').textContent = s.from;      // 12/06 (Part B): a note about a magnet, or the robot's note to Sam
      el.querySelector('.from').addEventListener('pointerdown', ev => {
        ev.stopPropagation(); const [x0, y0] = local(ev), l0 = parseFloat(el.style.left), t0 = parseFloat(el.style.top);
        const mv = e2 => { const [x, y] = local(e2); el.dataset.moved = '1'; el.style.left = (l0 + x - x0) + 'px'; el.style.top = (t0 + y - y0) + 'px'; };
        const upf = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); api.log('sticky_moved', { id: s.id }); };
        addEventListener('pointermove', mv); addEventListener('pointerup', upf);
      });
      el.querySelector('.q').textContent = s.question;
      const opts = el.querySelector('.opts');
      // 12/06 (Part A): each answer is a small hand-drawn box with its words. A tap (or the keyboard) puts a tick in the box in
      // your ink, a tick drawn with the marker counts the same, and then the note comes off. Still real buttons.
      el.addEventListener('pointerdown', ev => {
        const T = toolFor(ev); if ((T !== 'blue' && T !== 'red') || el.dataset.answered || ev.target.closest('.from')) return;     // the top line drags the note aside
        ev.stopPropagation(); ev.preventDefault(); noteInk(el, s, ev, T);
      });
      for (const o of s.options) {
        const b = document.createElement('button');
        const bx = document.createElement('i'); bx.className = 'box'; bx.setAttribute('aria-hidden', 'true');
        b.append(bx, document.createTextNode(typeof o === 'object' ? o.label : (s.control === 'room' && ROOMS[o] ? ROOMS[o].label.toLowerCase() : o)));
        // 12/06 (Part B): a reading of a magnet: under its words, what the robot would then do (the engine's line); the reading
        // in use already has the robot's tick in its box
        if (o && o.cons) { const cn = document.createElement('span'); cn.className = 'cons'; cn.textContent = o.cons; b.appendChild(cn); }
        if (o && o.on) { b.classList.add('ticked', 'inuse'); bx.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${outline([[3, 10, 0.5], [6, 13, 0.5], [8, 16, 0.5], [12, 9, 0.5], [18, 1, 0.5]], 3)}" fill="#1d1d1f"/></svg>`; }
        b.addEventListener('pointerdown', ev => { const T = toolFor(ev); if (T !== 'blue' && T !== 'red') ev.stopPropagation(); });   // the marker draws on the note
        b.addEventListener('click', ev => {
          ev.stopPropagation();
          if (el.dataset.answered || performance.now() - (el._stroked || 0) < 400) return;      // a marker stroke on the note has dealt with it
          tickBox(el, b, null, tool === 'red' ? '#c62828' : '#1f4fb4');
          if (preview && preview.note) preview = null; api.log('note_box', { id: s.id, via: 'tap' }); if (s.pick) s.pick(o); else api.answer(s.id, o);
        });
        if (s.control === 'room' && ROOMS[o] && s.ctx && s.ctx.obj && OBJECTS[s.ctx.obj]) {
          // pointing at a room (or Tab to it): the ring and the robot's route, as if the magnet were dragged into that room
          const show = on => {
            if (drag) return;
            const sp = on ? roomSpot(api.entry('loc:' + s.ctx.obj), o) : null;
            preview = sp ? { obj: s.ctx.obj, spot: sp, room: o, note: s.id } : null;
            if (api.redraw) api.redraw();
          };
          b.addEventListener('pointerenter', () => show(true)); b.addEventListener('pointerleave', () => show(false));
          b.addEventListener('focus', () => show(true)); b.addEventListener('blur', () => show(false));
        }
        opts.appendChild(b);
      }
      B.appendChild(el); stickyEls[s.id] = el;
    }
    if (s.kind === 'sam') samAnswer(el, s);                                     // 12/06 (Part B): Sam's answer is written on the robot's note to Sam
    if (el.dataset.moved === '1') { placed.push(box(el)); continue; }          // put somewhere by hand: leave it there
    const L = layout[s.anchor], w0 = el.offsetWidth || 178, h0 = el.offsetHeight || 150;
    // where the note goes: next to its line, on the side that covers the least ink (other lines and notes)
    const cands = [];
    if (L && !CLASSIC) {
      // stuck next to the line it asks about, on either side: left of its first word (the note's edge touching the
      // line), right of its end, or just below its end; a to-do keeps to the right of its text. Scored below: writing
      // covered weighs most, time-rail labels a little, distance from the line a little; blank board costs nothing.
      if (!s.anchor.startsWith('ord:')) {
        cands.push([L.x - w0 - 10, L.y - 8]);                                  // left of the line, level with it (edge just before the first word)
        cands.push([L.x - w0 - 10, L.y - h0 / 2 + L.h / 2]);                   // left, centred on it
        cands.push([L.x - w0 - 10, L.y - h0 + L.h + 8]);                       // left, rising above it
      }
      cands.push([L.x + L.w + 10, L.y - 8]);                                   // right of its end
      cands.push([L.x + L.w + 10, L.y - h0 + L.h + 8]);                        // right of its end, rising
      cands.push([L.x + L.w - w0 * 0.4, L.y + L.h + 4]);                       // just below its end
      // if all of those cover writing: the same columns at other heights, the board's right edge, and the empty time gaps
      // of the to-do column; the connector then runs further (the distance cost picks the nearest clean place)
      const xs = [L.x + L.w + 10, W - w0 - 8, W * G.todo + 36];
      if (!s.anchor.startsWith('ord:')) xs.push(L.x - w0 - 10);
      for (const x of xs) for (let y = 8; y <= H - h0 - 8; y += 12) cands.push([x, y]);
    } else if (L) {
      cands.push([L.x + L.w + 14, L.y - 6]);                                   // right of its line
      cands.push([L.x - w0 - 14, L.y - 6]);                                    // left of its line
      cands.push([L.x + L.w + 14, L.y - h0 + L.h + 6]);                        // right, rising above the line
      cands.push([W - w0 - 8, L.y - 6]);                                       // the board's right edge, level with the line
      cands.push([L.x + 30, L.y + L.h + 8]);                                   // just below its line
    } else cands.push([W * 0.42, H * 0.6]);
    // other things a note should not cover: the magnets on the sketch and the headings (lighter than ink)
    const rectOf = m => { const r = m.getBoundingClientRect(), b = B.getBoundingClientRect(); return { x: r.left - b.left - B.clientLeft, y: r.top - b.top - B.clientTop, w: r.width, h: r.height }; };
    const soft = CLASSIC ? [] : [...Object.values(magEls), robotMag].filter(m => m.style.display !== 'none').map(rectOf);       // the sketch's magnets
    const texts = CLASSIC ? [] : [...B.querySelectorAll('.heading, .legend, .datestamp, .wordmags, .smudge')].filter(m => m.style.display !== 'none' && m.offsetWidth).map(rectOf);   // writing that is not a line
    let best = null, bestCost = Infinity;
    const rail = { x: 0, y: 0, w: W * G.lab + 6, h: H };                       // the time ruler's labels
    cands.forEach(([cx, cy], k) => {
      cx = Math.min(Math.max(cx, 6), W - w0 - 6); cy = Math.min(Math.max(cy, 8), H - h0 - 8);
      const r = { x: cx, y: cy, w: w0, h: h0 };
      let cost;
      if (CLASSIC) {
        cost = k * 40;                                                         // prefer the order above when it is a tie
        for (const [id, B2] of Object.entries(layout)) cost += overlap(r, B2) * (id === s.anchor ? 4 : 1);
        for (const q of placed) cost += 2 * overlap(r, q);
        if (L) cost += 0.05 * Math.hypot(cx - (L.x + L.w), cy - L.y);
      } else {
        cost = k;                                                              // ties: the order above
        const rr = { x: cx, y: cy - 6, w: w0, h: h0 + 12 };                     // a margin above and below: the note is tilted a few degrees (the side candidates keep a 10px gap)
        for (const [id, B2] of Object.entries(layout)) cost += 60 * overlap(rr, B2);   // writing: lines (its own line too)
        for (const q of texts) cost += 60 * overlap(rr, q);                        // headings, the key, word magnets, smudges
        for (const q of placed) cost += 60 * overlap(rr, q);                       // other notes
        for (const q of soft) cost += 3 * overlap(r, q);                           // the sketch's magnets
        cost += 0.3 * overlap(r, rail);                                           // time-rail labels
        if (L) { const dx = Math.max(0, L.x - (cx + w0), cx - (L.x + L.w)), dy = Math.max(0, L.y - (cy + h0), cy - (L.y + L.h)); cost += 20 * Math.hypot(dx, dy); }
      }
      if (cost < bestCost) { bestCost = cost; best = r; }
    });
    placed.push(best);
    el.style.left = best.x + 'px'; el.style.top = best.y + 'px';
  }
  // a short pencil line from each note to its line, when the note does not sit right next to it
  let cs = '';
  for (const s of list) {
    const el = stickyEls[s.id], L = layout[s.anchor]; if (!el || !L) continue;
    const n = box(el), cx = Math.max(L.x, Math.min(L.x + L.w, n.x + n.w / 2)), cy = L.y + L.h / 2;
    const px = Math.max(n.x, Math.min(n.x + n.w, cx)), py = Math.max(n.y, Math.min(n.y + n.h, cy));
    if (Math.hypot(px - cx, py - cy) < 14) continue;
    let ex = cx === px ? cx : (px < L.x ? L.x - 3 : px > L.x + L.w ? L.x + L.w + 3 : cx), ey = cy;
    if (!CLASSIC && px >= L.x && px <= L.x + L.w) ey = n.y + n.h <= L.y + 2 ? L.y + 1 : n.y >= L.y + L.h - 2 ? L.y + L.h - 1 : cy;   // above or below the line: touch its edge, not its words
    cs += `<path d="M${px.toFixed(1)},${py.toFixed(1)} Q${((px + ex) / 2 + 6).toFixed(1)},${((py + ey) / 2 - 6).toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}" fill="none" stroke="${CLASSIC ? '#b39b2e' : '#9c8420'}" stroke-width="${CLASSIC ? 1.6 : 2.2}" stroke-linecap="round" opacity=".85"/>` +
          `<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="${CLASSIC ? 2.6 : 3.4}" fill="${CLASSIC ? '#b39b2e' : '#9c8420'}" opacity=".9"/>`;
  }
  if (connG) setG(connG, cs);
  for (const id of Object.keys(stickyEls)) if (!keep.has(id)) {
    const el = stickyEls[id]; delete stickyEls[id];
    el.classList.add('peel'); setTimeout(() => el.remove(), 420);
  }
}

// a tick in a note's box: your stroke (path, already drawn on the note), or for a tap a tick drawn in the box in your ink
function tickBox(el, b, path, col) {
  el.dataset.answered = '1'; b.classList.add('ticked');
  if (!path) {
    const bx = b.querySelector('.box');
    if (bx) bx.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${outline([[3, 10, 0.5], [6, 13, 0.5], [8, 16, 0.5], [12, 9, 0.5], [18, 1, 0.5]], 3)}" fill="${col}"/></svg>`;
  }
}
// a point in the page -> the note's own coordinates (the note is turned by --rot about its top middle)
function noteLocal(el, cx, cy) {
  const r = B.getBoundingClientRect(), bx = cx - r.left - B.clientLeft, by = cy - r.top - B.clientTop;
  const w = el.offsetWidth, a = -(parseFloat(el.style.getPropertyValue('--rot')) || 0) * Math.PI / 180;
  const dx = bx - (parseFloat(el.style.left) + w / 2), dy = by - parseFloat(el.style.top);
  return [dx * Math.cos(a) - dy * Math.sin(a) + w / 2, dx * Math.sin(a) + dy * Math.cos(a)];
}
// the marker on a note: the stroke is drawn on the note; a tick (or a tap) on an answer's box answers with it
function noteInk(el, s, ev, T) {
  let sv = el.querySelector(':scope > svg.nink');
  if (!sv) { sv = document.createElementNS(NS, 'svg'); sv.classList.add('nink'); sv.setAttribute('aria-hidden', 'true'); el.appendChild(sv); }
  const col = T === 'red' ? '#c62828' : '#1f4fb4', pen = ev.pointerType === 'pen', path = inkPathEl(col); sv.appendChild(path);
  const pts = [[...noteLocal(el, ev.clientX, ev.clientY), pressureOf(ev)]];
  const mv = e2 => { pts.push([...noteLocal(el, e2.clientX, e2.clientY), pressureOf(e2)]); path.setAttribute('d', strokeD(pts, pen)); };
  const upf = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', upf);
    el._stroked = performance.now();
    let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const tk = len < 6 ? { turn: pts[0] } : tickShape(pts);
    const on = p => [...el.querySelectorAll('.opts button')].find(b => p[0] >= b.offsetLeft - 6 && p[0] <= b.offsetLeft + b.offsetWidth + 6 && p[1] >= b.offsetTop - 6 && p[1] <= b.offsetTop + b.offsetHeight + 6);
    const b = tk && on(tk.turn), k = b ? [...el.querySelectorAll('.opts button')].indexOf(b) : -1;
    if (b && k >= 0 && !el.dataset.answered && stickyEls[s.id] === el) {
      if (len < 6) { path.remove(); tickBox(el, b, null, col); } else tickBox(el, b, path, col);
      if (preview && preview.note) preview = null;
      api.log('note_box', { id: s.id, via: len < 6 ? 'marker tap' : 'marker tick' });
      if (s.pick) s.pick(s.options[k]); else api.answer(s.id, s.options[k]);
      if (api.redraw) api.redraw();
    } else if (!s.options.length) { fadeInk(path);      // the robot's note to Sam: no boxes for you
    } else {
      fadeInk(path);
      if (len >= 6) say('To answer the note, tick one of its boxes (or tap it).');
    }
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', upf);
}

// ------------------------------------------------------------------ input
const touchy = () => document.body.classList.contains('touch');
function hitLine(x, y, pad = touchy() ? 10 : 4) {
  for (const [id, L] of Object.entries(layout))
    if (x >= L.x - pad && x <= L.x + L.w + pad && y >= L.y - pad && y <= L.y + L.h + pad) return id;
  return null;
}
function when(id) {                           // feedforward about the line itself: when the robot will doubt it, when it will act on it
  const e = api.entry(id), inf = api.info(id), now = api.now(); if (!e || !inf) return '';
  let s = '';
  if (inf.doubtAt != null) s += inf.doubtAt > now ? ' · the robot starts to doubt it at ' + fmt(inf.doubtAt)      // (Stage D, 12/07 night: was "faded below the robot's doubt line at")
                                                  : ' · the robot doubts this line' + (inf.cond === 'B' ? ', but acts on it without asking you (the magnet "ask me first" makes it ask)' : ' and will ask or look before relying on it');
  if (e.kind === 'order' && inf.departAt != null && !e.done && !e.cancelled) s += inf.departAt > now ? ' · the robot sets off about ' + fmt(inf.departAt) : '';
  return s;
}
function hoverText(id, tool0) {
  const tool = tool0 || getTool();
  const e = api.entry(id); if (!e) return '';
  if (tool === 'hand') return (e.kind === 'order' ? (e.done ? 'already done' : e.cancelled ? 'crossed out · tap: put it back on · drag: back on at a new time' : 'drag the strip up or down: change the time · tap: still on')
    : e.spot === 'robot' ? 'the robot is carrying it' : !e.spot ? 'the board does not know where it is: drag its magnet on the sketch to where it is, or write where it is'
    : 'tap: it is still there') + when(id);
  if (tool === 'blue' || tool === 'red') return e.kind === 'order' ? (e.cancelled ? 'already crossed out (tap it with the hand to put it back on)' : e.done ? 'already done' : 'tick: done already · swipe across: cross it out (cancel)')
    : e.spot && e.spot !== 'robot' ? 'tick: still there · swipe across: not there any more · loop round it: go and check' : 'swipe across: it is not there any more';
  if (tool === 'eraser') return 'rub: the robot forgets this line';
  // 12/07 (M4): with a magnet in hand, the hint says what the robot would do with it on this line, or why it does not stick
  const hm = heldM();
  // (stage 3, U3: what the robot would do is written beside the preview; the hint only says what to do)
  if (hm && api.previewSentence) { const p = api.previewSentence(id, hm); return p.ok ? 'Click to stick "' + p.face + '" on this line.' : 'does not stick here: ' + p.reason; }
  if (tool === 'word') return 'click: write a rule for this line on the paper slip';
  return '';
}
// what a person looks at: a line (or magnet) under the pointer for 300 ms or more is logged with how faded and how
// blurred it was then (H2 of study/protocol.md: do people check faded lines more than fresh ones?)
function inspect(target) {
  const now = performance.now();
  if (dwell && dwell.target === target) return;
  if (dwell && now - dwell.t0 >= 300) {
    const id = dwell.target.startsWith('mag:') ? 'loc:' + dwell.target.slice(4) : dwell.target, e = api.entry(id);
    if (e) api.log('inspect', { id, via: dwell.target.startsWith('mag:') ? 'magnet' : 'line', tool, ms: Math.round(now - dwell.t0),
                                conf: Math.round(dwell.conf * 100) / 100, clarity: e.clarity ?? null, note: api.hasNote ? api.hasNote(id) : false });
  }
  dwell = target ? { target, t0: now, conf: (() => { const id = target.startsWith('mag:') ? 'loc:' + target.slice(4) : target, e = api.entry(id); return e ? conf(e, api.now()) : 1; })() } : null;
}
function clearHover() { Object.values(lineEls).forEach(el => el.classList.remove('hover-hint')); if (performance.now() > sayUntil) { hintEl.textContent = hintFor(tool); if (!CLASSIC) hintEl.dataset.tool = TOOL_NAME[tool] || ''; } hoverId = null; hoverObj = null; tapTodo = null; hoverRobot = false; }

// pen and touch (Hinckley et al. 2010: the pen writes, touch manipulates): once a pen has been used, the pen is the
// marker in hand (or the blue one if the hand is picked) and a finger is the hand; the eraser and the magnets stay what
// they are. Without a pen (a finger alone, or a mouse) the tool picked in the tray is used.
function toolFor(ev) {
  if (!INK) return tool;
  if (ev.pointerType === 'pen') { if (!penSeen) { penSeen = true; api.log('pen_seen', {}); } return tool === 'hand' ? lastMarker : tool; }
  if (ev.pointerType === 'touch' && penSeen && (tool === 'blue' || tool === 'red')) return 'hand';
  return tool;
}
const pressureOf = ev => ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5;
let lastTap = null;                            // a click with the marker opened a line to type on: {x, y, t, color}
// the click was the first dot of handwriting after all: the person goes on writing next to it within two seconds
const tapIsInk = (T, x, y) => INK && lastTap && (T === 'blue' || T === 'red') && performance.now() - lastTap.t < 2000 && Math.hypot(x - lastTap.x, y - lastTap.y) < 160 &&
                              writeEl && !writeEl.querySelector('input').value;
function groupFromTap(tp) {
  const el = document.createElementNS(NS, 'path'); el.setAttribute('fill', tp.color); inkDyn.appendChild(el);
  const s = { pts: [[tp.x, tp.y, 0.5], [tp.x + 0.8, tp.y + 0.6, 0.5]], color: tp.color, red: tp.color === '#c62828', el, pen: false };
  el.setAttribute('d', strokeD(s.pts, false)); s.f = s.pts.map(p => [p[0] / W, p[1] / H, p[2]]);
  startGroup(s); clearTimeout(wg.timer); return wg;
}
function down(ev) {
  const T = toolFor(ev);
  if (ev.target.closest('.writebox') && !tapIsInk(T, ...local(ev))) return;
  if (ev.target.closest('.sticky') || ev.target.closest('.fixcard')) return;
  const rdTag = ev.target.closest('.rd');
  if (ev.target.closest('.inktag')) return;      // the tag under a note in progress answers to a click (read it now / fix it)
  if (rdTag && rdTag.closest('.line')) {         // the robot's reading of a handwritten line: one tap opens the corrections
    ev.preventDefault(); openFix(rdTag.closest('.line').dataset.id, null); return;
  }
  closeFix();
  if (T !== 'blue' && T !== 'red') closeWrite();
  const [x, y] = local(ev);
  const wasEl = ev.target.closest('.line .was');
  if (wasEl && T === 'hand') { api.revert(wasEl.closest('.line').dataset.id); return; }     // tap the struck-through old time or place: back to it
  const sm = ev.target.closest('.smudge');
  if (sm && T === 'hand') {                     // trace over the smudge: the line comes back
    if (api.restore(sm.dataset.id)) { sm.remove(); smudges = smudges.filter(z => z !== sm); }
    return;
  }
  const mag = ev.target.closest('.magnet');
  if (ev.pointerType && ev.pointerType !== 'mouse') {   // no hover on a touch screen: say what the tool does on touch-down, and brush
    const hid = hitLine(x, y);
    tapTodo = T === 'hand' && hid && lineEls[hid] && (api.entry(hid) || {}).kind === 'order' ? hid : null;      // 12/06 (D1a): its errand on the sketch, while the finger is down
    if (hid && lineEls[hid]) { hintEl.textContent = hoverText(hid, T); sayUntil = performance.now() + 2500; hoverObj = (api.entry(hid) || {}).obj || null; }
    else if (mag && mag.dataset.obj) hoverObj = mag.dataset.obj;
    else if (mag && mag === robotMag) hoverRobot = true;     // 12/07 (U2): a finger on the robot's magnet lights what it is on
    else if (ev.target.closest('.smudge') && smudgeHint(T)) { hintEl.textContent = smudgeHint(T); sayUntil = performance.now() + 2500; }
  }
  if (T === 'pin' || T === 'word') return;       // 12/06 (Part B): the magnets are handled by magDown (the end of this file), which runs before this
  if (mag && mag.dataset.obj && T === 'eraser') {   // the magnet is its where line: the same tools work on it
    const mid = 'loc:' + mag.dataset.obj;
    erasing = true; erased = new Set([mid]); eraseGroup = 'rub' + (++eraseSeq); eraseLast = [x, y]; api.erase(mid, eraseGroup); capture(ev); return;
  }
  if (mag && mag.dataset.obj) {
    const le = api.entry('loc:' + mag.dataset.obj);
    if (le && le.spot === 'robot') { say('The robot is carrying the ' + OBJECTS[mag.dataset.obj].label + '; it knows where ' + (OBJECTS[mag.dataset.obj].plural ? 'they are' : 'it is') + '.'); return; }
    if (INK && (T === 'blue' || T === 'red')) {
      // with a marker: first it is ink on the magnet (a tick there says "still there"); once the pen goes further than a tick
      // would, it shows the robot an errand (the magnet stays; a ghost and an arrow follow)
      drag = { obj: mag.dataset.obj, el: mag, demo: true, pending: true, x0: x, y0: y, moved: false, t0: performance.now(), previewed: 0,
               pts: [[x, y, pressureOf(ev)]], color: T === 'red' ? '#c62828' : '#1f4fb4', red: T === 'red', pen: ev.pointerType === 'pen' };
      drag.ink = inkPathEl(drag.color); inkDyn.appendChild(drag.ink);
      capture(ev); return;
    }
    drag = { obj: mag.dataset.obj, el: mag, x0: x, y0: y, moved: false, t0: performance.now(), previewed: 0, hand: T === 'hand' };
    mag.classList.add('dragging'); capture(ev); return;
  }
  const id = hitLine(x, y);
  if (T === 'hand' && id) {
    const e = api.entry(id);
    drag = { id, x0: x, y0: y, moved: false, y: layout[id].y + 12, due: e.due, kind: e.kind, t0: performance.now() };
    capture(ev); return;
  }
  if (T === 'eraser') { erasing = true; erased = new Set(); eraseGroup = 'rub' + (++eraseSeq); eraseLast = [x, y]; eraseAt(x, y); capture(ev); return; }
  if (T === 'blue' || T === 'red') {
    // handwriting: a stroke that starts near the writing in progress belongs to it; one far away means the person
    // finished that note (it is read now) and starts something new
    let group = null;
    if (INK && wg && wg.state === 'writing') { if (nearGroup(wg, x, y)) { group = wg; clearTimeout(wg.timer); } else finishGroup(wg); }
    else if (tapIsInk(T, x, y)) { group = groupFromTap(lastTap); api.log('tap_was_ink', {}); }
    // writing again next to a note that is being read, or was left unread, carries on with that note (the person paused mid-note)
    if (INK && !group) { const g = groups.find(z => (z.state === 'reading' || z.state === 'unread' || z.state === 'none') && performance.now() - z.tLast < 15000 && nearGroup(z, x, y)); if (g) { reopenGroup(g); group = g; } }
    lastTap = null;
    closeWrite();
    stroke = { pts: [[x, y, pressureOf(ev)]], color: T === 'red' ? '#c62828' : '#1f4fb4', red: T === 'red', pen: ev.pointerType === 'pen', group };
    stroke.el = document.createElementNS(NS, 'path');
    if (CLASSIC) {
      stroke.el.setAttribute('fill', 'none'); stroke.el.setAttribute('stroke', stroke.color); stroke.el.setAttribute('stroke-width', '2.6');
      stroke.el.setAttribute('stroke-linecap', 'round'); stroke.el.setAttribute('stroke-linejoin', 'round');
    } else { stroke.el.setAttribute('fill', stroke.color); if (!INK) stroke.el.setAttribute('filter', 'url(#mb-ink)'); }
    inkDyn.appendChild(stroke.el);
    capture(ev);
  }
}
function move(ev) {
  const [x, y] = local(ev);
  if (drag) {
    if (Math.hypot(x - drag.x0, y - drag.y0) > 4) drag.moved = true;
    if (drag.demo && drag.pending) {             // marker ink on a magnet: a tick, unless it goes further than a tick would
      drag.pts.push([x, y, pressureOf(ev)]);
      const xs = drag.pts.map(p => p[0]), ys = drag.pts.map(p => p[1]);
      if (Math.max(...xs) - Math.min(...xs) <= 60 && Math.max(...ys) - Math.min(...ys) <= 60) {
        drag.ink.setAttribute('d', strokeD(drag.pts, drag.pen));
        if (drag.moved) { hintEl.textContent = 'a tick on the magnet: the ' + OBJECTS[drag.obj].label + ' ' + (OBJECTS[drag.obj].plural ? 'are' : 'is') + ' still there · drag it further: the robot brings ' + (OBJECTS[drag.obj].plural ? 'them' : 'it') + ' to where you let go'; sayUntil = performance.now() + 400; }
        return;
      }
      drag.pending = false; drag.ink.remove(); drag.ink = null;      // showing an errand after all
      ghostEl = drag.el.cloneNode(true); ghostEl.classList.add('ghost'); ghostEl.classList.remove('hl', 'loose'); ghostEl.style.opacity = '';
      ghostEl.querySelectorAll('svg').forEach(n => n.remove()); B.appendChild(ghostEl);
    }
    if (drag.demo) {                             // showing an errand: a ghost of the magnet and a marker arrow follow the pointer
      ghostEl.style.left = x + 'px'; ghostEl.style.top = y + 'px';
      const m = drag.el, a = [parseFloat(m.style.left), parseFloat(m.style.top)];
      dragG.innerHTML = drag.moved ? arrowInk(a, [x, y], 'drag', '#1f4fb4', 0.9) : '';
      const sp0 = drag.moved ? dropSpot(x, y) : null, name = OBJECTS[drag.obj].label, believed = (api.entry('loc:' + drag.obj) || {}).spot;
      const sp = sp0 && sp0 !== believed ? sp0 : null;          // over the place the board already gives: nothing to show
      preview = sp ? { obj: drag.obj, spot: sp, demo: true } : null;
      if (sp && drag.lastSpot !== sp) { drag.previewed++; drag.lastSpot = sp; }
      hintEl.textContent = sp ? 'let go: the robot will bring the ' + name + ' to the ' + SPOTS[sp].label + ' (a new to-do; the dotted line is its errand)'
                         : sp0 ? 'the board already says the ' + name + ' ' + (OBJECTS[drag.obj].plural ? 'are' : 'is') + ' there; drag to where ' + (OBJECTS[drag.obj].plural ? 'they' : 'it') + ' should go'
                         : 'showing an errand: drag the ' + name + ' to where ' + (OBJECTS[drag.obj].plural ? 'they' : 'it') + ' should go';
      sayUntil = performance.now() + 400;
      if (api.redraw) api.redraw();
      return;
    }
    if (drag.obj) {
      drag.el.style.left = x + 'px'; drag.el.style.top = y + 'px'; drag.plan = toPlan(x, y);   // kept in sketch units, so a re-layout keeps it under the pointer
      const sp = drag.moved ? dropSpot(x, y) : null;
      preview = sp ? { obj: drag.obj, spot: sp } : null;
      if (sp && (!drag.lastSpot || drag.lastSpot !== sp)) { drag.previewed++; drag.lastSpot = sp; }      // places previewed during this drag (logged)
      hintEl.textContent = sp ? 'drop: the ' + OBJECTS[drag.obj].label + ' are on the ' + SPOTS[sp].label + ' (the dotted line shows the robot\u2019s errand if you do)' : 'drop it in a room of the sketch';
      if (api.redraw) api.redraw();
      return;
    }
    if (drag.kind === 'order' && drag.moved && !api.entry(drag.id).done) {
      const tt = Math.max(T0, Math.min(T_BOT - 5, Math.round(yTime(y) / 5) * 5));
      drag.due = tt; drag.y = timeY(tt);
      const inf = api.info(drag.id, tt), d = inf && inf.departAt;
      hintEl.textContent = (api.entry(drag.id).cancelled ? 'drop: back on, at ' : 'drop to move it to ') + fmt(tt) + (d != null && !api.entry(drag.id).by ? '; the robot would set off about ' + fmt(Math.max(api.now(), d)) : '');
    }
    return;
  }
  if (erasing) { eraseAlong(x, y); return; }
  if (stroke) {
    stroke.pts.push([x, y, pressureOf(ev)]);
    stroke.el.setAttribute('d', strokeD(stroke.pts, stroke.pen));
    return;
  }
  clearHover();
  const id = hitLine(x, y);
  const magHit = ev.target.closest('.magnet');
  hoverId = id; hoverObj = id ? (api.entry(id) || {}).obj || null : (magHit && magHit.dataset.obj) || null;
  hoverRobot = !id && magHit === robotMag;       // 12/07 (U2)
  inspect(id || (magHit && magHit.dataset.obj ? 'mag:' + magHit.dataset.obj : null));
  const wasHint = () => { const we = api.entry(id); return we && we.prev ? 'tap: back to ' + (we.kind === 'order' ? fmt(we.prev.due) : 'the ' + SPOTS[we.prev.spot].label) + ' (Ctrl+Z takes it back)' : hoverText(id); };
  if (!id && ev.target.closest('.smudge')) { const sh = smudgeHint(tool); if (sh) hintEl.textContent = sh; return; }     // 12/06 (A7)
  if (id && lineEls[id]) { lineEls[id].classList.add('hover-hint'); hintEl.textContent = ev.target.closest('.rd') ? 'tap: see what else the robot could have read, and correct it' : ev.target.closest('.line .was') && tool === 'hand' ? wasHint() : hoverText(id); }
  else if (ev.target.closest('.magnet') && ev.target.closest('.magnet').dataset.obj) {
    const o = ev.target.closest('.magnet').dataset.obj, lab = OBJECTS[o].label, me = api.entry('loc:' + o);
    if (tool === 'eraser' || tool === 'pin' || tool === 'word') { hintEl.textContent = hoverText('loc:' + o); return; }
    if (tool === 'hand') { hintEl.textContent = (me && me.spot && me.spot !== 'robot' ? 'tap: ' + (OBJECTS[o].plural ? 'they are' : 'it is') + ' still there · drag: to where the ' + lab + ' really ' + (OBJECTS[o].plural ? 'are' : 'is') : hoverText('loc:' + o)) + when('loc:' + o); return; }
    hintEl.textContent = INK && (tool === 'blue' || tool === 'red') ? 'tick: still there · loop round it: go and check · drag with the marker to where the ' + lab + ' should go: the robot will bring ' + (OBJECTS[o].plural ? 'them' : 'it') + ' there (with the hand: where ' + (OBJECTS[o].plural ? 'they are' : 'it is') + ' now)'
                                                                    : 'drag the magnet to where the ' + lab + ' really are';
  }
}
function up(ev) {
  if (drag) {
    const d = drag; drag = null;
    if (d.demo && d.pending) {                    // the marker stayed near the magnet: a tick on it says "still there"; anything else, nothing
      const s = { pts: d.pts, color: d.color, red: d.red, pen: d.pen, el: d.ink };
      if (d.pts.length > 2 && tickShape(d.pts)) applyTick(s, { obj: d.obj });
      else { d.ink.remove(); if (d.moved) say('That mark on the ' + OBJECTS[d.obj].label + ' did nothing. A tick on a magnet: still there. To show an errand, drag the magnet to where it should go.'); }
      if (api.redraw) api.redraw();
      return;
    }
    if (d.demo) {
      preview = null; dragG.innerHTML = ''; if (ghostEl) { ghostEl.remove(); ghostEl = null; }
      if (d.moved) {
        const [x, y] = local(ev), best = dropSpot(x, y);
        api.log('show_drag', { obj: d.obj, ms: Math.round(performance.now() - d.t0), previewed: d.previewed, dropped: best });
        if (best) api.demonstrate(d.obj, best);
        else say('Not shown: let go inside a room of the sketch to show the robot where the ' + OBJECTS[d.obj].label + ' should go.');
      }
      if (api.redraw) api.redraw();
      return;
    }
    if (d.obj) {
      d.el.classList.remove('dragging'); preview = null;
      if (d.moved) {
        const [x, y] = local(ev), best = dropSpot(x, y);
        // how people use the feedforward: how long they held the magnet and how many places they previewed before dropping
        api.log('magnet_drag', { obj: d.obj, ms: Math.round(performance.now() - d.t0), previewed: d.previewed, dropped: best });
        if (best) api.moveObject(d.obj, best);
      }
      else if (d.hand) api.confirm('loc:' + d.obj);     // a hand tap on the magnet (no drag): still there, as a tap on its line
      if (api.redraw) api.redraw();
      return;
    }
    if (!d.moved) api.confirm(d.id);
    else if (d.kind === 'order') {
      api.log('todo_drag', { id: d.id, ms: Math.round(performance.now() - d.t0), from: api.entry(d.id).due, to: d.due });
      if (d.due !== api.entry(d.id).due) api.reschedule(d.id, d.due);
    }
    clearHover();
    return;
  }
  if (erasing) { erasing = false; return; }
  if (stroke) {
    const s = stroke; stroke = null;
    classify(s);
  }
}

// 12/06 (after the night): a quick rub moves the pointer many pixels between two events, and a thin stroke between them
// was missed. Rub every point on the way, 8 px apart.
let eraseLast = null;
function eraseAlong(x, y) {
  const [x0, y0] = eraseLast || [x, y], n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 8));
  for (let k = 1; k <= n; k++) eraseAt(x0 + (x - x0) * k / n, y0 + (y - y0) * k / n);
  eraseLast = [x, y];
}
// 12/06 (after the night): handwriting the robot did not turn into a line is the person's latest mark on the board, so
// Ctrl+Z must take it back first (it used to skip it and take back an older edit). Returns the newest such writing.
export function lastInk() {
  const live = groups.filter(g => g.state !== 'gone');
  if (!live.length) return null;
  const g = live.reduce((a, b) => (b.tLast > a.tLast ? b : a));
  return { t: g.tLast, drop: () => {
    if (writeEl && writeEl._g === g) closeWrite();
    api.log('ink_undone', { strokes: g.strokes.length, state: g.state });
    dropGroup(g, true);
  } };
}
function eraseAt(x, y) {
  if (offerEl && api.offerGone) {                // (stage 3, T2) the eraser over the robot's offer takes it away, and only it
    const q = bRect(offerEl);
    if (x >= q.left - 3 && x <= q.right + 3 && y >= q.top - 3 && y <= q.bottom + 3) { api.offerGone('erased'); say('The offer is gone. The robot will not offer it for this line again this morning.'); if (api.redraw) api.redraw(); return; }
  }
  const id = hitLine(x, y, 6);
  if (id && !erased.has(id)) { erased.add(id); api.erase(id, eraseGroup); }     // the lines of one rub are one undo step
  for (const sm of smudges.slice()) {            // rubbing the smudge itself wipes it clean: that line cannot be written back
    const r = sm.getBoundingClientRect(), b = B.getBoundingClientRect(), sx = r.left - b.left - B.clientLeft, sy = r.top - b.top - B.clientTop;
    if (erased.has(sm.dataset.id)) continue;       // the smudge this same stroke just left: rub again to wipe it
    if (x >= sx - 4 && x <= sx + r.width + 4 && y >= sy - 4 && y <= sy + r.height + 4) {
      sm.remove(); smudges = smudges.filter(z => z !== sm); api.wipe(sm.dataset.id);
    }
  }
  for (const st of strokes.slice()) {
    if (st.pts.some(p => Math.hypot(p[0] - x, p[1] - y) < 14)) {
      st.el.remove(); strokes = strokes.filter(z => z !== st); api.log('erase_ink', { group: !!st.group });
      const g = st.group;
      if (g) { g.strokes = g.strokes.filter(z => z !== st); if (!g.strokes.length) dropGroup(g, true); else { g.box = inkBox(g.strokes); placeTag(g); } }
    }
  }
}

function classify(s) {
  s.f = s.pts.map(p => [p[0] / W, p[1] / H, p[2] ?? 0.5]);
  const P = s.pts, xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  let len = 0; for (let k = 1; k < P.length; k++) len += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
  if (s.group && s.group.state === 'writing') {  // part of the handwriting in progress (a dot or a crossbar too)
    const g = s.group; strokes.push(s); g.strokes.push(s); g.box = inkBox(g.strokes); g.tLast = performance.now();
    if (g.tick || g.smudge) {                    // more ink right after a tick (or a stroke over a smudge): it was the start of handwriting
      api.log('ink_start', { after: g.tick ? 'tick-shaped first stroke' : 'first stroke over a smudge' });
      g.tick = null; g.smudge = null; if (g.tag) g.tag.style.visibility = '';
    }
    if (len < 1.5) s.el.setAttribute('d', strokeD([P[0], [P[0][0] + 0.8, P[0][1] + 0.6, 0.5]], s.pen));     // a dot
    placeTag(g); g.timer = setTimeout(() => finishGroup(g), idleFor(g));
    return;
  }
  if (len < 6) { s.el.remove(); openWrite(P[0][0], P[0][1], s.color); lastTap = { x: P[0][0], y: P[0][1], t: performance.now(), color: s.color }; return; }
  const dx = maxx - minx, dy = maxy - miny;
  // 12/06 (Part A) a tick: in the row of a line (a where line: still there; a to-do: done already) or on a thing's magnet
  // (still there). In a line's row it might be the first stroke of handwriting: it waits a moment (TICK_WAIT), and more ink
  // close by makes it writing. On the sketch nobody writes, so a tick on a magnet counts at once.
  if (tickShape(P)) {
    const tg = tickTarget(minx, miny, maxx, maxy);
    if (tg && (tg.obj || !INK)) { applyTick(s, tg); return; }
    if (tg) {
      startGroup(s, true); const g = wg; g.tick = tg; clearTimeout(g.timer); g.timer = setTimeout(() => finishGroup(g), TICK_WAIT);
      if (g.tag) g.tag.style.visibility = 'hidden';
      return;
    }
  }
  // 12/06 (Part A, A4) a loop round a where line, or round one thing's magnet: "go and check this thing" (before the swipe:
  // a flat loop round a line is as wide as a swipe, but it closes and it holds the whole line inside)
  const closed = Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.35 * Math.max(dx, dy);
  const lt = closed && dx > 20 && dy > 14 ? loopTarget(minx, miny, maxx, maxy) : null;
  if (lt) {
    strokes.push(s); s.check = lt;
    setTimeout(() => { s.el.style.transition = 'opacity 1.5s'; s.el.style.opacity = '0.25'; }, 2500);
    if (!api.check || !api.check(lt)) { s.el.style.transition = 'opacity .9s'; s.el.style.opacity = '0'; setTimeout(() => { s.el.remove(); strokes = strokes.filter(z => z !== s); }, 950); }
    return;
  }
  // a swipe across a line: cross it out
  if (dx > 30 && dy < Math.max(16, 0.45 * dx)) {
    const cy = (miny + maxy) / 2;
    for (const [id, L] of Object.entries(layout)) {
      const overlap = Math.min(maxx, L.x + L.w) - Math.max(minx, L.x);
      if (cy >= L.y - 4 && cy <= L.y + L.h + 4 && overlap > 0.4 * Math.min(L.w, dx)) { s.el.remove(); api.strike(id); return; }
    }
  }
  // 12/06 (Part A, A7) going over a smudge with the marker writes the line back, as the hand tap on it does: most of the
  // stroke inside the smudge, along a good part of it, any direction; not a tick, not across a live line (that was a swipe,
  // above). It might be the first stroke of handwriting over the old smudge: it waits a moment, and more ink makes it writing.
  const sm = tickShape(P) ? null : smudgeUnder(P, len);
  if (sm) {
    if (!INK) { overSmudge(s, sm); return; }
    startGroup(s, true); const g = wg; g.smudge = sm; clearTimeout(g.timer); g.timer = setTimeout(() => finishGroup(g), TICK_WAIT);
    if (g.tag) g.tag.style.visibility = 'hidden';
    return;
  }
  // a loop around a room of the sketch: go and look there
  const [px, py] = toPlan((minx + maxx) / 2, (miny + maxy) / 2);
  if (closed && dx > 20 && dy > 14 && px > 0 && px < 100 && py > 0 && py < 70) {
    const room = roomAt(px, py);
    if (room !== 'hall') {
      strokes.push(s); s.room = room;
      setTimeout(() => { s.el.style.transition = 'opacity 1.5s'; s.el.style.opacity = '0.25'; }, 2500);
      api.circle(room); return;
    }
  }
  // handwriting: a stroke off the sketch that is not a long straight line starts a note; the robot reads it after a pause
  const [qx, qy] = toPlan(P[0][0], P[0][1]), onSketch = qx > -2 && qx < 102 && qy > -2 && qy < 72;
  const straight = len > 70 && Math.hypot(P[P.length - 1][0] - P[0][0], P[P.length - 1][1] - P[0][1]) > 0.92 * len;
  if (INK && !onSketch && !straight && !(P[0][1] < 0.11 * H)) { startGroup(s); return; }
  strokes.push(s); api.log('doodle', { len: Math.round(len) });
  // a stroke that does nothing says so (found in the cognitive walkthrough: people try to handwrite, or to move a task with
  // the marker, and nothing happened)
  const onTodo = Object.entries(layout).some(([id, L]) => id.startsWith('ord:') && P[0][0] >= L.x - 6 && P[0][0] <= L.x + L.w + 6 && P[0][1] >= L.y - 6 && P[0][1] <= L.y + L.h + 6);
  say(onTodo && dy > dx ? 'That stroke did nothing. To move a task to another time, drag it with the hand (H).'
                        : 'That stroke is only a drawing; the robot ignores it. To write, ' + (INK ? 'write words by hand, or click once and type' : 'click once and type') + '. To cross out, swipe across a line.');
}

// ------------------------------------------------------------------ marks with the marker (12/06, Part A): the tick, the loop
// A tick: one small stroke (8 to 56 px a side) that goes down, turns inside the stroke, and goes up further, ending right of
// and above the turn; the second leg about as long as the first or longer; not a scribble. Returns the turn, or null.
function tickShape(P) {
  if (!P || P.length < 3) return null;
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  if (w > 56 || h > 56 || Math.max(w, h) < 8 || h < 6) return null;
  let k = 0; for (let i = 1; i < P.length; i++) if (P[i][1] > P[k][1]) k = i;      // the turn: the lowest point
  const a = P[0], b = P[k], c = P[P.length - 1];
  const leg1 = Math.hypot(b[0] - a[0], b[1] - a[1]), leg2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
  let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  if (b[1] - a[1] < 2 || leg1 < 3) return null;                  // down first: the turn is inside the stroke
  if (b[1] - c[1] < Math.max(6, 0.45 * h)) return null;          // then up, a good way
  if (c[0] < b[0] + 3 || c[0] < a[0]) return null;               // ending right of the turn (and of the start)
  if (leg2 < 0.8 * leg1 || len > 1.5 * (leg1 + leg2)) return null;
  return { turn: b, w, h };
}
// what a tick with this box is on: a thing's magnet on the sketch ({obj}), or the row of a line ({id}): on the line, up to 90 px
// after its end or 30 px before its start; the nearest row wins
function tickTarget(minx, miny, maxx, maxy) {
  const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
  for (const [obj, m] of Object.entries(magEls)) {
    if (m.style.display === 'none') continue;
    if (Math.abs(cx - parseFloat(m.style.left)) <= m.offsetWidth / 2 + 8 && Math.abs(cy - parseFloat(m.style.top)) <= m.offsetHeight / 2 + 10) return { obj };
  }
  let best = null, bd = 1e9;
  for (const [id, L] of Object.entries(layout)) {
    if (!lineEls[id] || cy < L.y - 6 || cy > L.y + L.h + 6) continue;
    const after = minx > L.x + L.w, gap = after ? minx - (L.x + L.w) : maxx < L.x ? L.x - maxx : 0;
    if (gap > (after ? 90 : 30)) continue;
    const d = gap + 2 * Math.abs(cy - (L.y + L.h / 2));
    if (d < bd) { bd = d; best = { id }; }
  }
  return best;
}
// A7: the smudge a stroke goes over (70% of its points inside the smudge, with a margin for the rubbed halo; at least 40% of
// the smudge's width long, or 60 px), or null
function smudgeUnder(P, len) {
  const bb = B.getBoundingClientRect();
  for (const sm of smudges) {
    const r = sm.getBoundingClientRect(); if (!r.width) continue;
    const x0 = r.left - bb.left - B.clientLeft - 12, y0 = r.top - bb.top - B.clientTop - 8, x1 = x0 + r.width + 24, y1 = y0 + r.height + 16;
    const inside = P.filter(p => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1).length;
    if (inside >= 0.7 * P.length && len >= Math.min(60, 0.4 * r.width)) return sm;
  }
  return null;
}
// A7: the line comes back, as the hand tap on the smudge does (one undo step); the stroke fades: the line is the ink again
function overSmudge(s, sm) {
  strokes = strokes.filter(z => z !== s); fadeInk(s.el);
  if (!smudges.includes(sm)) return false;       // wiped or written back meanwhile
  api.log('smudge_over', { id: sm.dataset.id });
  const ok = api.restore(sm.dataset.id);
  if (ok) { sm.remove(); smudges = smudges.filter(z => z !== sm); }
  if (api.redraw) api.redraw();
  return !!ok;
}
function smudgeHint(T) {
  return T === 'hand' ? 'tap: write the line back' : T === 'blue' || T === 'red' ? 'go over it: write it back' : T === 'eraser' ? 'rub: wipe it for good (it cannot come back)' : '';
}
// a marker stroke of the current look (filled felt-tip ink, or the classic look's line)
function inkPathEl(color) {
  const p = document.createElementNS(NS, 'path');
  if (CLASSIC) { p.setAttribute('fill', 'none'); p.setAttribute('stroke', color); p.setAttribute('stroke-width', '2.6'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); }
  else p.setAttribute('fill', color);
  return p;
}
function fadeInk(el) {
  if (!el) return;
  if (document.body.classList.contains('noanim')) { el.remove(); return; }
  el.style.transition = 'opacity .9s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 950);
}
// the tick counts: the robot is told (api.tick), and your stroke stays as the tick, now tied to its line or magnet (drawn there
// in the same place); refused (a place the board does not know, a to-do already done or crossed out): the stroke fades
function applyTick(s, tg) {
  strokes = strokes.filter(z => z !== s);
  const id = tg.obj ? 'loc:' + tg.obj : tg.id;
  let ox, oy;
  if (tg.obj) { const m = magEls[tg.obj]; ox = parseFloat(m.style.left) - m.offsetWidth / 2 + m.clientLeft; oy = parseFloat(m.style.top) - m.offsetHeight / 2 + m.clientTop; }
  else { const L = layout[id]; if (!L) { fadeInk(s.el); return false; } ox = L.x; oy = L.y; }
  const pts = s.pts.map(p => [+(p[0] - ox).toFixed(1), +(p[1] - oy).toFixed(1), p[2] ?? 0.5]);
  const ok = api.tick ? api.tick(id, { pts, color: s.color, pen: !!s.pen, via: tg.obj ? 'magnet' : 'line' }) : false;
  if (ok) s.el.remove(); else fadeInk(s.el);
  if (api.redraw) api.redraw();
  return !!ok;
}
// A4: a closed loop round one where line (most of its width, its middle inside, no other line's middle inside), or round one
// thing's magnet (a loop not much bigger than the magnet): that thing, to go and check; else null (a loop round a room is
// handled after this)
function loopTarget(minx, miny, maxx, maxy) {
  const inBox = (x, y) => x >= minx && x <= maxx && y >= miny && y <= maxy;
  const mags = Object.entries(magEls).filter(([, m]) => m.style.display !== 'none' && inBox(parseFloat(m.style.left), parseFloat(m.style.top)));
  if (mags.length === 1) {                       // round the magnet: not much bigger than it, and the magnet in its middle
    const [obj, m] = mags[0], mx = parseFloat(m.style.left), my = parseFloat(m.style.top);
    if (maxx - minx <= m.offsetWidth + 80 && maxy - miny <= m.offsetHeight + 60 &&
        Math.abs(mx - (minx + maxx) / 2) <= (maxx - minx) / 4 && Math.abs(my - (miny + maxy) / 2) <= (maxy - miny) / 4) return obj;
  }
  const rows = Object.entries(layout).filter(([id, L]) => lineEls[id] && inBox(L.x + L.w / 2, L.y + L.h / 2));
  if (rows.length !== 1 || !rows[0][0].startsWith('loc:')) return null;
  // round the line: most of its width, and above and below its words (a scribble over the words is not a loop round them)
  const [id, L] = rows[0], cover = Math.min(maxx, L.x + L.w) - Math.max(minx, L.x);
  if (cover < 0.6 * L.w || miny > L.y + 4 || maxy < L.y + L.h - 4) return null;
  const e = api.entry(id);
  return e && e.obj && OBJECTS[e.obj] ? e.obj : null;
}

// ------------------------------------------------------------------ handwriting (12/02)
// Strokes written close together form one note. After a pause (or when the person starts writing somewhere else, puts
// the marker down, or taps the note's tag) the robot reads it: one model call returns what is written and what it means.
// Read as a task or a place: the ink becomes that line (a to-do moves to its time on the ruler; a place replaces the
// thing's row) and the robot's reading is shown small beside it. Not readable as either: the ink stays, with the words
// the robot read and a tap to fix. No reader (offline, or the model failed): the ink stays and a line to type on opens.
function startGroup(s, maybeTick) {           // maybeTick: a tick-shaped first stroke (logged as writing only if more ink follows)
  const g = { strokes: [s], box: null, color: s.color, red: !!s.red, state: 'writing', timer: null, tag: null, t0: performance.now(), tLast: performance.now(), gen: 0, mouse: !s.pen && !touchy() };
  s.group = g; strokes.push(s); g.box = inkBox(g.strokes);
  groups.push(g); wg = g;
  g.tag = document.createElement('div'); g.tag.className = 'inktag writing'; B.appendChild(g.tag);
  g.tag.addEventListener('click', ev => { ev.stopPropagation(); if (g.state === 'writing') finishGroup(g); else if (g.state === 'unread') openFix(null, g); });
  placeTag(g); g.timer = setTimeout(() => finishGroup(g), idleFor(g));
  if (!maybeTick) api.log('ink_start', {});
}
// a tick-shaped stroke in a line's row (or a stroke over a smudge) and nothing written after it: it was a tick (or going over
// the smudge), not the start of a note
function markFromGroup(g) {
  clearTimeout(g.timer); g.state = 'gone'; if (wg === g) wg = null;
  groups = groups.filter(z => z !== g);
  if (g.tag) { g.tag.remove(); g.tag = null; }
  const s = g.strokes[0]; s.group = null;
  if (g.tick) applyTick(s, g.tick); else overSmudge(s, g.smudge);
}
function reopenGroup(g) {
  g.gen++; g.state = 'writing'; g.reading = null; clearTimeout(g.timer); wg = g;
  if (writeEl) closeWrite();                     // the line to type on that opened when it could not be read
  if (fixEl && fixEl._g === g) closeFix();
  g.tag.textContent = ''; placeTag(g);
  api.log('ink_reopen', { strokes: g.strokes.length });
}
function nearGroup(g, x, y) {
  const b = g.box, h = Math.max(24, b.y1 - b.y0);
  return x > b.x0 - 50 && x < b.x1 + Math.max(70, 1.6 * h) && y > b.y0 - 0.9 * h && y < b.y1 + 0.9 * h;
}
function setTagText(g, text, cls) { g.tag.className = 'inktag ' + cls; g.tag.textContent = text; placeTag(g); }
function placeTag(g) {
  if (!g.tag) return;
  if (g.state === 'writing' && !g.tag.textContent) { g.tag.className = 'inktag writing'; g.tag.innerHTML = '<span class="dots">writing</span> the robot reads it when you pause'; }
  // while writing or being read: under the start of the writing, where the next words will not land (people write to
  // the right); once the writing is left unread: under its end, out of the way of the line to type on
  const b = g.box, tw = g.tag.offsetWidth || 120, still = g.state === 'writing' || g.state === 'reading';
  const x = Math.max(4, Math.min(still ? b.x0 : b.x1 - tw, W - tw - 6));
  g.tag.style.left = x + 'px'; g.tag.style.top = Math.min(H - 26, b.y1 + 6) + 'px';
}
// the ink of a note leaves the board (it became a line, or it was rubbed out)
function dropGroup(g, rubbed) {
  clearTimeout(g.timer); g.state = 'gone'; if (wg === g) wg = null;
  groups = groups.filter(z => z !== g);
  if (g.tag) { g.tag.remove(); g.tag = null; }
  for (const st of g.strokes) {
    strokes = strokes.filter(z => z !== st);
    if (rubbed || document.body.classList.contains('noanim')) st.el.remove();
    else { st.el.style.transition = 'opacity .35s'; st.el.style.opacity = '0'; setTimeout(() => st.el.remove(), 380); }
  }
  if (fixEl && fixEl.dataset.g && fixEl._g === g) closeFix();
}
const clampTime = t => Math.max(T_TOP, Math.min(T_BOT - 5, Math.round(t / 5) * 5));
async function finishGroup(g) {
  if (!g || g.state !== 'writing') return;
  if ((g.tick || g.smudge) && g.strokes.length === 1) { markFromGroup(g); return; }      // a tick after all (the pause came, or the marker went elsewhere)
  clearTimeout(g.timer); if (wg === g) wg = null;
  g.state = 'reading'; g.tag.textContent = ''; setTagText(g, 'reading\u2026', 'reading');
  const gen = ++g.gen;
  const b = g.box, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  // written in the to-do column: a note without a time takes the time of its height on the ruler (as typing does)
  g.atTime = b.x0 < W * 0.44 && cx < W * 0.46 && cy > timeY(T_TOP) - 20 ? clampTime(yTime(cy)) : null;
  const png = inkPNG(g.strokes, b), t0 = performance.now();
  let r = null;
  try { r = await api.readInk(png); } catch (e) { r = null; }
  if (g.state !== 'reading' || g.gen !== gen) return;      // rubbed out, written on again, or a new morning, while it was being read
  api.log('ink_read_done', { ms: Math.round(performance.now() - t0), ok: !!r, read: r && r.read, type: r && r.parsed && r.parsed.type, strokes: g.strokes.length });
  if (!r) { g.state = 'unread'; setTagText(g, 'the robot cannot read writing now: type it', 'unread'); openTypeFor(g); return; }
  g.reading = r;
  if (r.parsed.type === 'none') { g.state = 'unread'; setTagText(g, 'read \u201c' + r.read + '\u201d: ' + (NEGATION_RE.test(r.read) ? 'to cancel a to-do, cross its line out' : 'not a task or a place') + ' \u00b7 tap to fix', 'none'); return; }
  await commitGroup(g, r.read, r.parsed, { read: r.read, alts: r.alts, by: r.parsed.by });
}
async function commitGroup(g, text, parsed, reading) {
  const ink = inkFromStrokes(g.strokes, g.box);
  const id = await api.write(text, g.red, g.atTime, { parsed, ink, reading });
  if (!id) { g.state = 'unread'; setTagText(g, 'not a task or a place \u00b7 tap to fix', 'none'); return null; }
  dropGroup(g);
  if (api.redraw) api.redraw();
  return id;
}
// no reader: the ink stays and a line to type on opens under it; what is typed becomes the line, with this ink
function openTypeFor(g) {
  const b = g.box;
  openWrite(Math.max(6, b.x0), Math.min(H - 40, b.y1 + 52), g.color, { group: g, placeholder: 'type what you wrote' });
}
// corrections: other readings of a handwritten line (or of unread ink), one tap each, or type it
function closeFix() { if (fixEl) { fixEl.remove(); fixEl = null; } }
function openFix(id, g) {
  closeFix();
  const e = id ? api.entry(id) : null;
  if (!e && !g) return;
  const alts = api.alternatives(id, g ? g.reading : null);
  fixEl = document.createElement('div'); fixEl.className = 'fixcard'; fixEl._g = g || null; if (g) fixEl.dataset.g = '1';
  const read = e ? (e.reading && e.reading.read) : (g.reading && g.reading.read);
  fixEl.innerHTML = `<div class="fhead">${e && e.reading && e.reading.by === 'shown' ? 'You showed this on the sketch. The robot understood:' : 'The robot read' + (read ? ' \u201c<i></i>\u201d' : '') + (e ? ' as:' : '.')}</div>` +
                    (e ? '<div class="fnow"></div>' : '') + '<div class="fsub">' + (alts.length ? 'Did you mean' : 'Nothing else it could read.') + '</div><div class="fopts"></div>';
  if (read) fixEl.querySelector('i').textContent = read;
  if (e) fixEl.querySelector('.fnow').textContent = readingOf(e);
  const opts = fixEl.querySelector('.fopts');
  const choose = async c => { closeFix(); api.log('fix_choice', { id, label: c.label }); if (e) await api.correct(id, c); else await commitGroup(g, c.read || c.label, c.parsed, { read: c.read || null, alts: [], by: 'you' }); if (api.redraw) api.redraw(); };
  for (const c of alts) { const bt = document.createElement('button'); bt.textContent = c.label; bt.addEventListener('click', ev => { ev.stopPropagation(); choose(c); }); opts.appendChild(bt); }
  const ty = document.createElement('button'); ty.className = 'type'; ty.textContent = 'type it\u2026';
  ty.addEventListener('click', ev => { ev.stopPropagation(); const r = fixEl.getBoundingClientRect(), bb = B.getBoundingClientRect(); const fx = r.left - bb.left - B.clientLeft, fy = r.top - bb.top - B.clientTop; closeFix();
    openWrite(fx, fy + 10, e && e.red ? '#c62828' : '#1f4fb4', { fixId: id, group: g || null, value: read || '', placeholder: 'what you meant' }); });
  opts.appendChild(ty);
  const x0 = document.createElement('button'); x0.className = 'close'; x0.textContent = '\u00d7'; x0.title = 'keep it as it is';
  x0.addEventListener('click', ev => { ev.stopPropagation(); closeFix(); }); fixEl.appendChild(x0);
  B.appendChild(fixEl); fixEl._id = id;
  placeFix();
  api.log('fix_open', { id, alts: alts.length });
}
// the card stays under its line (the line can move while the card is open: a row above it grows, the robot rewrites it)
function placeFix() {
  if (!fixEl) return;
  const id = fixEl._id, g = fixEl._g, le = id ? lineEls[id] : null;
  if (id && !le) { closeFix(); return; }
  const rb = B.getBoundingClientRect(), lr = le ? le.getBoundingClientRect() : null;
  const bx = lr ? lr.left - rb.left - B.clientLeft + 40 : g.box.x0, by = lr ? lr.bottom - rb.top - B.clientTop + 6 : g.box.y1 + 8;
  const x = Math.max(6, Math.min(W - fixEl.offsetWidth - 6, bx)) + 'px', y = Math.max(6, Math.min(H - fixEl.offsetHeight - 6, by)) + 'px';
  if (fixEl.style.left !== x) fixEl.style.left = x;
  if (fixEl.style.top !== y) fixEl.style.top = y;
}
export function inkGroups() { return groups.map(g => ({ state: g.state, strokes: g.strokes.length, tag: g.tag ? g.tag.textContent : null, box: Object.assign({}, g.box) })); }
export function finishWriting() { if (wg) finishGroup(wg); }

function openWrite(x, y, color, o = {}) {
  closeWrite();
  writeEl = document.createElement('div'); writeEl.className = 'writebox' + (color === '#c62828' ? ' red' : '');
  writeEl.innerHTML = '<input placeholder="e.g. keys to the front door by 10:20">'; writeEl._g = o.group || null;
  writeEl.style.left = Math.min(x, W - 340) + 'px'; writeEl.style.top = Math.min(y - 14, H - 40) + 'px';
  B.appendChild(writeEl);
  const inp = writeEl.querySelector('input');
  if (!CLASSIC) inp.style.width = Math.max(170, Math.min(300, (x < W * 0.44 ? W * 0.455 : W - 10) - Math.min(x, W - 340))) + 'px';
  if (o.value) inp.value = o.value;
  if (!o.group || !touchy()) inp.focus();        // on a tablet, the keyboard comes up only when the person taps the line
  // written in the to-do column without a time: the height on the ruler gives it (input visualisation)
  const atTime = o.group ? o.group.atTime : x < W * 0.44 ? Math.max(T0, Math.min(T_BOT - 5, Math.round(yTime(y) / 5) * 5)) : null;
  if (atTime != null && !o.group) inp.placeholder = 'e.g. keys to the front door (at ' + fmt(atTime) + ')';
  if (o.placeholder) inp.placeholder = o.placeholder;
  inp.addEventListener('keydown', async ev => {
    ev.stopPropagation();
    if (ev.key === 'Escape') closeWrite();
    if (ev.key === 'Enter' && inp.value.trim() && (o.fixId || o.group)) {      // typing for handwriting: a correction, or ink nobody could read
      const text = inp.value.trim(); closeWrite();
      if (o.fixId) { await api.correct(o.fixId, { read: text, parsed: null }); if (api.redraw) api.redraw(); return; }
      const g = o.group; if (g.state === 'gone') return;
      const id = await api.write(text, g.red, g.atTime, { ink: inkFromStrokes(g.strokes, g.box), reading: { read: text, alts: [], by: 'typed' } });
      if (id) { dropGroup(g); if (api.redraw) api.redraw(); } else { g.state = 'unread'; setTagText(g, 'could not read \u201c' + text + '\u201d as a task or a place', 'none'); }
      return;
    }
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
// ---------------------------------------------------------------- 12/07 (stage 3, SPEC T1 and decision 2): the paper slip
// The "write a rule…" label (a click, Enter, or key W) opens a paper slip to type on, with pale examples. While it is open, a
// tap on a name, a room or a time on the board writes the default sentence for it onto the slip ("ask Sam", "look in the
// bedroom first", "check at 10:30"), and a tap on a line makes the slip that line's: it moves beside the line. As you type,
// the slip shows the magnet the words make (its value underlined) and what the robot would do with it (on that line, or in
// general), or, for words it cannot read, the sentences a magnet can say (each a button). Enter makes the magnet: it is in
// your hand and joins the tray (on a line's slip it also goes on that line). Esc puts the slip away and changes nothing.
// The rules read the words (magnets.js sentenceFromWords); online, words the rules cannot read go to the model once, which may
// only choose one sentence of the fixed set (llm.js slipModel, magnets.js validSentence); its choice is shown first, and a
// second Enter makes it. The input keeps the class "writebox" so the old tests' way of typing on a label still works.
let slipEl = null, slipPrev = 'hand';
export function slipOpen() { return slipEl ? { id: slipEl._id, text: slipEl._inp.value, reading: slipEl._m ? Object.assign({}, slipEl._m) : null, by: slipEl._by, unread: !!slipEl._unread } : null; }
function closeSlip() { if (slipEl) { slipEl.remove(); slipEl = null; } }
function openSlip(id = null) {
  const keep = slipEl ? slipEl._inp.value : '';
  if (slipEl && slipEl._id === id) { slipEl._inp.focus(); return; }
  closeSlip(); closeWrite();
  if (tool !== 'word' || inHand) { const p = tool; setTool('word'); slipPrev = p === 'word' ? 'hand' : p; }
  const el = slipEl = document.createElement('div');
  el.className = 'slip writebox wordbox'; el._id = id && api.entry(id) ? id : null;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'paper slip: write a rule');
  el.innerHTML = '<div class="sliphead">Write a rule<span class="slipfor"></span></div><input maxlength="40" autocomplete="off" aria-label="the rule, in a few words"><div class="slipread" aria-live="polite"></div>';
  const inp = el._inp = el.querySelector('input');
  inp.placeholder = 'ask Sam · look in the bedroom first · check at 10:30';
  if (el._id) el.querySelector('.slipfor').textContent = ' for ' + lineName(api.entry(el._id));
  B.appendChild(el);
  inp.value = keep;
  inp.addEventListener('input', () => slipRead());
  inp.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Escape') { ev.preventDefault(); api.log('slip_closed', { text: inp.value.trim(), id: el._id }); closeSlip(); setTool(slipPrev); return; }
    if (ev.key === 'Enter') { ev.preventDefault(); slipEnter(); }
  });
  el.addEventListener('pointerdown', ev => ev.stopPropagation());
  el.addEventListener('click', ev => {                   // a sentence from the list of what a magnet can say: written onto the slip
    const b = ev.target.closest('button[data-face]'); if (!b) return;
    inp.value = b.dataset.face; slipRead(); inp.focus();
    api.log('slip_example', { face: b.dataset.face });
  });
  slipRead();
  api.log('slip_open', { id: el._id });
  inp.focus();
}
function placeSlip() {
  const el = slipEl; if (!el) return;
  const sw = el.offsetWidth, sh = el.offsetHeight, L = el._id ? layout[el._id] : null;
  if (L) {                                              // beside its line (right, else left), else under it, else above it: the first place that covers no other line, note, heading or value to touch
    const ln = lineEls[el._id], lw = ln ? ln.offsetWidth : L.w, right = L.x + lw + 10, xTodo = Math.round(W * G.todo) - 4;
    const others = [...B.querySelectorAll('.line, .strip, .sticky, .heading, .wordmags, .loadable, .legend, .offer')].filter(n => n !== ln && !el.contains(n) && n.offsetParent).map(bRect).filter(q => q.width && q.height);
    const setW = w => { const v = w ? Math.round(w) + 'px' : ''; if (el.style.width !== v) el.style.width = v; return [el.offsetWidth, el.offsetHeight]; };
    const cy = (y, h) => Math.max(6, Math.min(y, H - h - 6)), cx = (x, w) => Math.max(6, Math.min(x, W - w - 6));
    const fits = (x, y, w, h) => x >= 6 && x + w <= W - 6 && y >= 6 && y + h <= H - 6 && !others.some(n => n.left < x + w && x < n.right && n.top < y + h && y < n.bottom);
    // each place: [its width ('' for the slip's own), where it goes for that width and height]
    const cands = [['', (w, h) => [right, cy(L.y - 4, h)]],
                   [Math.min(344, L.x - 12 - xTodo), (w, h) => [L.x - 12 - w, cy(L.y - 4, h)]],      // on the to-do side, narrower if need be (the ruler's times stay free)
                   ['', (w, h) => [cx(L.x, w), L.y + L.h + 4]], ['', (w, h) => [cx(L.x, w), L.y - h - 4]]];
    let pos = null;
    for (const [wd, at] of cands) {
      if (wd !== '' && wd < 270) continue;
      const [w, h] = setW(wd), p = at(w, h);
      if (fits(p[0], p[1], w, h)) { pos = p; break; }
    }
    if (!pos) { const [w, h] = setW(''); pos = L.y + L.h + 4 + h <= H - 6 ? [cx(L.x, w), L.y + L.h + 4] : [cx(L.x, w), Math.max(6, L.y - h - 4)]; }
    el.style.left = pos[0] + 'px'; el.style.top = pos[1] + 'px'; el.style.bottom = '';
  } else {                                              // at the foot of the board on the to-do side: the ruler's times and the sketch's rooms stay free to tap
    const x = Math.round(W * G.todo) - 4, w = Math.round(Math.max(270, Math.min(344, plan().X0 - 10 - x)));
    if (el.style.width !== w + 'px') { el.style.width = w + 'px'; return placeSlip(); }
    el.style.left = x + 'px'; el.style.top = (H - sh - 6) + 'px'; el.style.bottom = '';
  }
}
// what the words on the slip make, shown on the slip as they are typed
function slipRead() {
  const el = slipEl; if (!el) return;
  const text = el._inp.value.trim(), rd = el.querySelector('.slipread'), e = el._id ? api.entry(el._id) : null;
  const byModel = !!el._model && el._modelText === text;      // the model's choice holds only for the words it read
  if (!byModel) { el._model = null; el._by = 'rules'; }
  const m = byModel ? el._model : text ? sentenceFromWords(text, e, api.now()) : null;
  el._m = m; el._unread = !!text && !m;
  rd.textContent = '';
  const div = (cls, txt) => { const d = document.createElement('div'); d.className = cls; if (txt != null) d.textContent = txt; rd.appendChild(d); return d; };
  if (!text) { div('sliptip', CLASSIC ? 'Type a few words, then Enter.' : 'Type a few words, or tap a name, a room or a time on the board.'); placeSlip(); return; }
  if (m) {
    const f = div('slipface'), mag = document.createElement('span'); mag.className = 'wordmag'; tileFace(mag, m, faceOf(m), false); f.appendChild(mag);
    if (el._by === 'model') { const t = document.createElement('span'); t.className = 'slipby'; t.textContent = 'read by the model'; f.appendChild(t); }
    if (e) {
      const pv = api.previewSentence ? api.previewSentence(el._id, m) : null;
      if (pv && pv.ok) div('slipsay', pv.say || pv.text);
      else if (pv) div('slipsay no', 'It does not stick on this line: ' + pv.reason);
    } else { const g = sayGeneric(m); div('slipsay', g.say); div('slipon', g.on); }
    div('sliptip', 'Enter makes the magnet' + (e ? ' and sticks it on ' + lineName(e) : '') + '. Esc puts the slip away.');
  } else if (el._asking) div('slipsay', 'Reading…');
  else {
    div('slipsay no', 'I cannot do "' + text + '". A magnet can say:');
    const can = div('slipcan');
    for (const x of EXAMPLE_SENTENCES) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.face = faceOf(x);
      const mg = document.createElement('span'); mg.className = 'wordmag'; tileFace(mg, x, faceOf(x), false); b.appendChild(mg); can.appendChild(b);
    }
    if (!api.offline && el._triedText !== text) div('sliptip', 'Enter: let the model try to read it.');
  }
  placeSlip();
}
async function slipEnter() {
  const el = slipEl; if (!el || el._asking) return;
  slipRead();                                           // (the words may have been set without an input event)
  const text = el._inp.value.trim().slice(0, 40); if (!text) return;
  if (!el._m) {
    // online: the model may map the words onto one sentence of the fixed set (once per text); its choice waits for a second Enter
    if (!api.offline && el._triedText !== text) {
      el._asking = true; el._triedText = text; slipRead();
      const got = await slipModel(text), now = api.now();
      if (slipEl !== el) return;
      el._asking = false;
      const m = got && got.verb !== 'none' ? validSentence(got, now) : null;
      api.log('slip_model', { text, got: got || null, used: !!m });
      if (m && el._inp.value.trim().slice(0, 40) === text) { el._model = m; el._modelText = el._inp.value.trim(); el._by = 'model'; }
      slipRead();
      return;
    }
    api.log('magnet_unread', { id: el._id, text });
    say('I could not read "' + text + '" as something I can do. The slip lists what a magnet can say.');
    return;
  }
  const m = Object.assign({}, el._m), id = el._id, by = el._by || 'rules';
  if (el._from && el._from.value === m.value && m.from == null) m.from = el._from.from;      // (a value touched on the board keeps where it came from)
  closeSlip();
  api.log('magnet_written', { text, verb: m.verb, value: m.value ?? null, face: faceOf(m), by, id });
  pickUp(m); addMade(m, 'typed');
  if (id && api.entry(id)) stickHeld(id, 'typed');      // in hand now, for the next line too
  else say('"' + faceOf(m) + '" is in your hand and in the tray. Click a line to stick it there.');
}
// a value touched on the board while the slip is open: its default sentence is written onto the slip
function slipLoad(kind, value, from) {
  const m = { verb: DEFAULT_VERB[kind], value: kind === 'time' ? +value : value };
  slipEl._inp.value = faceOf(m); slipEl._from = from ? { value: m.value, from } : null;      // where it came from (lit while the magnet is in hand)
  slipRead(); slipEl._inp.focus();
  api.log('slip_load', { kind, value: m.value, face: faceOf(m) });
}
export function wordInHand() { return currentWord; }

// ================================================================== 12/06 (Part B interface, agent S2b): the magnet as an AI instrument
// A magnet carries a standing instruction for the line it is on. It holds nothing (the blank round magnet: it holds the line),
// a few written words, or something picked up from the board itself: a person's name in a line, a room on the sketch, a time
// on the ruler. In the tray, in hand and on a line it is the same object, drawn the same way, and it can be used again
// (reification). With a magnet in hand, what it can pick up has a dotted line under it, and a touch loads the magnet
// (grounding). Stuck on a line, the robot writes beside it how it reads it there; a tap opens the other readings on a paper
// note with tick boxes, each with what the robot would then do (reflection). Which readings apply, their words and their
// consequence lines all come from the engine (magnets.js); nothing in this file says what the robot does.
const sv = d => '<svg viewBox="0 0 12 11" fill="none" stroke="#2b2f36" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const sdot = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#2b2f36" stroke="none"/>`;
// a small sign per reading (ask me, wait for me and keep fresh are drawn in the style sheet, as before)
const SIGN_SVG = {
  ask_other: sv('<path d="M1 1.2h6.2v4.3H3.8L2 7.2V5.5H1z"/>' + sdot(10, 3.4, 1.3) + '<path d="M8 9.8c0-2.6 4-2.6 4 0"/>'),          // a speech bubble towards a person
  moves_often: sv('<path d="M10 5.5a4 4 0 1 1-1.3-2.9"/><path d="M9.3 0.6v2.4H6.9"/>'),                                            // round and round
  other_does: sv('<path d="M0.8 5.5h5.6M4.4 3.2l2.3 2.3-2.3 2.3"/>' + sdot(10.2, 4, 1.3) + '<path d="M8.2 9.8c0-2.4 4-2.4 4 0"/>'),  // over to a person
  room_now: sv('<path d="M1.2 5.6L6 1.2l4.8 4.4M2.8 4.8v5h6.4v-5"/>'),                                                             // a house
  look_first: sv('<path d="M0.8 5.5C3 2 9 2 11.2 5.5 9 9 3 9 0.8 5.5z"/>' + sdot(6, 5.5, 1.5)),                                    // an eye
  hold_until: sv('<path d="M3 0.8h6M3 10.2h6M3.6 0.8c0 3.4 4.8 3.4 4.8 9.4M8.4 0.8c0 3.4-4.8 3.4-4.8 9.4"/>'),                       // an hourglass
  check_at: sv('<circle cx="4.8" cy="5.5" r="4"/><path d="M4.8 3.2v2.3l1.6 1"/>' + sdot(10.6, 5.5, 1.2)),                             // a clock and a look
  by: sv('<circle cx="7.2" cy="5.5" r="4"/><path d="M7.2 3.2v2.3l1.6 1M2.4 5.5H0.6M1.6 4.3L0.5 5.5l1.1 1.2"/>'),                    // a clock, and before
  at: sv('<circle cx="6" cy="5.5" r="4.2"/><path d="M6 3v2.5l1.8 1.1"/>'),                                                          // a clock
};
const cLabel = c => !c ? '' : c.kind === 'time' ? fmt(+c.value) : c.kind === 'room' ? (ROOMS[c.value] ? ROOMS[c.value].label.toLowerCase() : String(c.value)) : String(c.value);
const cSame = (a, b) => !!a && !!b && a.kind === b.kind && String(a.value) === String(b.value);
const cArg = c => c.kind === 'words' ? { kind: 'words', value: c.value } : { kind: c.kind, value: c.value, from: c.from };
// 12/07 (deepen_1207/SPEC.md, Part M): a magnet is a short sentence, a verb and a value (magnets.js faceOf, faceParts). Its face
// is the same in the tray, in hand, in the preview and on a line: an icon for the verb, then the whole sentence. On a magnet you
// can change (on a line, or in the tray) the value has a dotted underline (tap: a picker) and the verb a small caret after it
// (tap: the other sentences). Words the robot did not understand (old magnets): grey and dashed, with no icon.
const sameM = (a, b) => !!a && !!b && a.verb === b.verb && String(a.value) === String(b.value);
const signKey = m => !m ? 'none' : m.verb === 'keep' ? (m.value == null ? 'pin' : 'hold_until') : m.verb === 'ask' ? (m.value === 'me' ? 'ask' : 'ask_other') : VERB_SIGN[m.verb];
const KIND_NAME = { person: 'who', room: 'which room', time: 'what time', 'time?': 'until what time' };
function tileFace(el, m, text, widgets = false) {
  const sig = (m ? m.verb + '|' + m.value : 'x|' + text) + '|' + (widgets ? 1 : 0);
  if (el.dataset.face === sig) return;
  el.dataset.face = sig; el.textContent = '';
  const k = signKey(m);
  el.dataset.effect = k; el.dataset.verb = m ? m.verb : 'none';
  const sg = document.createElement('i'); sg.className = 'wsign'; sg.setAttribute('aria-hidden', 'true'); if (SIGN_SVG[k]) sg.innerHTML = SIGN_SVG[k];
  el.appendChild(sg);
  if (!m) { const tx = document.createElement('span'); tx.className = 'mtxt'; tx.textContent = text; el.appendChild(tx); return; }
  const parts = faceParts(m), f = faceOf(m);
  for (const [role, words] of parts) {
    // a space between the words: a flex tile ignores it (its gap spaces them), a plain one shows it, and the text reads as said
    if (el.lastChild && el.lastChild !== sg) el.appendChild(document.createTextNode(' '));
    const sp = document.createElement('span'); sp.className = role === 'value' ? 'val' : role === 'verb' ? 'vb' : 'mtxt'; sp.textContent = words;
    if (widgets && role === 'value') { sp.tabIndex = 0; sp.setAttribute('role', 'button'); sp.setAttribute('aria-label', 'change ' + (KIND_NAME[VERB_KINDS[m.verb]] || 'the value') + ' on "' + f + '"'); }
    el.appendChild(sp);
  }
  // the caret closes the sentence ("ask Sam ▾"): placed after the verb word it would split "ask ▾ Sam"
  const ca = document.createElement('b'); ca.className = 'caret'; ca.textContent = '▾';
  if (widgets) { ca.tabIndex = 0; ca.setAttribute('role', 'button'); ca.setAttribute('aria-label', 'other sentences instead of "' + f + '"'); } else ca.setAttribute('aria-hidden', 'true');
  el.appendChild(document.createTextNode(' ')); el.appendChild(ca);
}

// ---------------------------------------------------------------- in hand, and in the tray
// the tray, the hint, the pointer and the dotted lines follow what is in hand
// the sentence in hand: "keep" (tool 'pin', key M), another sentence (tool 'word'), or none (the hand, the markers, the eraser,
// and the "write a rule…" label, which holds no sentence yet)
const KEEP = { verb: 'keep', value: null };
function heldM() { return tool === 'pin' ? KEEP : tool === 'word' && inHand ? inHand : null; }
const valueC = m => { const k = m && VERB_KINDS[m.verb]; return k && m.value != null ? { kind: k === 'time?' ? 'time' : k, value: m.value, from: m.from } : null; };
// the tray, the hint, the pointer and the dotted lines follow what is in hand
function showHand() {
  const held = heldM();
  for (const [id, on] of [['markerslot', tool === 'blue' || tool === 'red'], ['magslot', tool === 'pin' || tool === 'word']]) { const s = document.getElementById(id); if (s) s.classList.toggle('on', on); }
  hintEl.textContent = hintFor(tool);
  if (!CLASSIC) hintEl.dataset.tool = held ? 'Magnet "' + faceOf(held) + '"' : TOOL_NAME[tool] || '';
  drawTray();
  B.dataset.tool = tool;
  B.classList.toggle('canload', !CLASSIC && (tool === 'pin' || tool === 'word'));
  B.style.cursor = CLASSIC ? (tool === 'hand' ? 'default' : tool === 'eraser' ? 'cell' : (tool === 'pin' || tool === 'word') ? 'copy' : 'crosshair') : held ? 'default' : (CURSOR[tool] || 'default');
  if (held && !CLASSIC) {                        // the magnet in hand is drawn at the pointer, as it looks in the tray and on a line
    if (!handEl) { handEl = document.createElement('span'); handEl.className = 'wordmag inhand'; handEl.style.display = 'none'; B.appendChild(handEl); }
    tileFace(handEl, held, faceOf(held));
  } else if (handEl) { handEl.remove(); handEl = null; }
  if (B.dataset.ready === '1') drawLoadables();
}
function pickUp(m) {                             // this sentence magnet is in hand now (it stays in hand after each line it goes on)
  closeSlip();
  if (m.verb === 'keep' && m.value == null) { setTool('pin'); return; }
  if (tool !== 'word') setTool('word');
  inHand = Object.assign({}, m); currentWord = faceOf(m); magPv = null;
  showHand();
}
// ---------------------------------------------------------------- the tray (SPEC M3, decisions 1 and 3)
// Two starter magnets ("keep", "ask me first") and the "write a rule…" label; then the magnets you made or accepted (by
// typing, by touching a value on the board, by changing a magnet in the tray, or by accepting the robot's offer), each added
// after the last one. At most MADE_MAX, fewer when the tray is too narrow; when it is full, a new magnet takes the slot of the
// one used longest ago, and no other magnet moves. The starters never change and never leave. A magnet you made, dragged off
// the tray, is gone (undo).
// 12/07 (Stage E): "ask Sam" is no longer a starter. It joins the tray at the end when you accept the robot's offer, pick
// "Sam" on "ask me first" in the tray, or write it on the paper slip: the tray changes with use. ?starters=3 brings back the
// three starters of stages 2 to D ("keep", "ask me first", "ask Sam"), for a comparison and as the presenter's fallback.
const STARTERS3 = QS.get('starters') === '3';
const STARTERS = [{ verb: 'keep', value: null }, { verb: 'ask', value: 'me' }].concat(STARTERS3 ? [{ verb: 'ask', value: 'Sam' }] : []);
const MADE_MAX = 6;
const trayM = (src, i) => src === 'starter' ? STARTERS[i] : made[i] ? made[i].m : null;
function drawTray(force) {
  const box = document.getElementById('magtiles'); if (!box) return;
  const held = heldM(), heldAt = held ? [...STARTERS.map((m, i) => ['starter', i, m]), ...made.map((x, i) => ['made', i, x.m])].find(z => sameM(z[2], held)) : null;
  const key = made.map(x => faceOf(x.m)).join('|') + '#' + (heldAt ? heldAt[0] + heldAt[1] : tool === 'word' ? 'label' : '');
  if (!force && box.dataset.k === key) return;
  box.dataset.k = key; box.textContent = '';
  // 12/07 (stage 3, SPEC U3 and T3): in the new look the tray has two rows of larger tiles. The first row holds the starters and
  // the "write a rule…" label, and never changes; the second row holds the magnets you made or accepted, each added after the
  // last (an empty second row says where they will go). The old look keeps the stage 2 grid.
  const r1 = CLASSIC ? box : document.createElement('div'), r2 = CLASSIC ? box : document.createElement('div');
  if (!CLASSIC) { r1.className = 'trow r1'; r2.className = 'trow r2'; box.append(r1, r2); }
  const tile = (src, i, m, row) => {
    const t = document.createElement('div'); t.className = 'mtile ' + src; t.dataset.src = src; t.dataset.i = i; t.tabIndex = 0; t.setAttribute('role', 'button');
    t.setAttribute('aria-label', 'magnet "' + faceOf(m) + '": drag it onto a line, or press Enter to pick it up');
    const f = document.createElement('span'); f.className = 'wordmag'; tileFace(f, m, faceOf(m), !CLASSIC); t.appendChild(f);
    if (heldAt && heldAt[0] === src && heldAt[1] === i) t.classList.add('on');
    row.appendChild(t);
  };
  STARTERS.forEach((m, i) => tile('starter', i, m, r1));
  const lb = document.createElement('div'); lb.className = 'mtile label' + (tool === 'word' && !inHand ? ' on' : ''); lb.dataset.src = 'label'; lb.tabIndex = 0; lb.setAttribute('role', 'button');
  lb.setAttribute('aria-label', 'write a rule: opens a paper slip to type on (W)'); lb.innerHTML = '<span class="wordmag blank"><span class="mtxt">write a rule…</span></span>';
  r1.appendChild(lb);
  made.forEach((x, i) => tile('made', i, x.m, r2));
  if (!CLASSIC && !made.length) { const ph = document.createElement('span'); ph.className = 'trayph'; ph.textContent = 'the magnets you make or accept go here'; r2.appendChild(ph); }
  fitTray();
}
// 12/07 (stage 3, T3): the tray grows at its end. When the magnets you made need more room than the tray has, the tray runs
// further right, but only over empty page (in free play nothing is under the house panel); nothing in it moves (undo, ? and
// the hint keep their places: style.css --trayx). Where the phone is, or the window ends, it stops, and a new magnet takes the
// slot of the one used longest ago (trayFull).
function trayRoom(tr, q) {                       // how far right the tray may run, in window px
  let max = document.documentElement.clientWidth - 14;
  for (const el of document.querySelectorAll('#housewrap > *')) {
    if (!el.offsetParent) continue;
    const p = el.getBoundingClientRect();
    if (p.width && p.left > q.left && p.bottom > q.top - 8 && p.top < q.bottom + 44) max = Math.min(max, p.left - 10);
  }
  return max;
}
function fitTray() {
  const tr = document.getElementById('tray'), r2 = tr && tr.querySelector('.trow.r2'); if (CLASSIC || !r2) return;
  tr.style.marginRight = ''; tr.style.removeProperty('--trayx');
  const last = r2.lastElementChild; if (!last) return;
  const q = tr.getBoundingClientRect(), need = Math.ceil(last.getBoundingClientRect().right + 12 - q.right);
  if (need <= 0) return;
  const extra = Math.max(0, Math.min(need, Math.floor(trayRoom(tr, q) - q.right)));
  if (!extra) return;
  tr.style.marginRight = ((parseFloat(getComputedStyle(tr).marginRight) || 0) - extra) + 'px'; tr.style.setProperty('--trayx', extra + 'px');
}
// the tray is full when the second row (the magnets you made) runs past the tray's right end, or into undo and ? where they
// reach down to it (a touch screen); the old look: past the "?" button
const trayFull = () => {
  const tr = document.getElementById('tray'); if (!tr) return false;
  if (!CLASSIC) {
    const r2 = tr.querySelector('.trow.r2'), last = r2 && r2.lastElementChild; if (!last) return false;
    const lr = last.getBoundingClientRect(); let lim = tr.getBoundingClientRect().right - 10;
    for (const b of tr.querySelectorAll('#undo, #help')) { const p = b.getBoundingClientRect(); if (p.bottom > lr.top + 2 && p.top < lr.bottom - 2) lim = Math.min(lim, p.left - 6); }
    return lr.right > lim;
  }
  const hp = document.getElementById('help'); return !!hp && hp.getBoundingClientRect().right > tr.getBoundingClientRect().right - 2;
};
// a magnet that joins the tray (or an accepted offer that is a starter) is lit there for a moment, so that you see where it lives
export function flashTray(m) {
  const box = document.getElementById('magtiles'); if (!box || !m) return null;
  const t = [...box.querySelectorAll('.mtile:not(.label)')].find(x => { const s = x.dataset.src, i = +x.dataset.i; return sameM(trayM(s, i), m); });
  if (!t) return null;
  t.classList.remove('joined'); void t.offsetWidth; t.classList.add('joined');
  clearTimeout(t._jt); t._jt = setTimeout(() => t.classList.remove('joined'), 2600);
  return t;
}
const lru = () => made.reduce((b, x, i) => x.used < made[b].used ? i : b, 0);
// a magnet you made joins the tray (or, if the tray has it already, it is marked as used and lit where it is: no two alike);
// one undo step. join: the same undo step as the edit just made (an accepted offer: stuck on its line and added to the tray,
// one Ctrl+Z takes both back). Returns true when a new tile was added.
function addMade(m, how, join = false) {
  const at = [...STARTERS, ...made.map(x => x.m)].findIndex(x => sameM(x, m));
  if (at >= STARTERS.length) made[at - STARTERS.length].used = ++usedSeq;
  if (at >= 0) { flashTray(m); return false; }   // (Stage E: you see where it already lives)
  const before = made.map(x => Object.assign({}, x)), nm = { m: Object.assign({}, m), used: ++usedSeq };
  let slot;
  if (made.length < MADE_MAX) {
    made.push(nm); slot = made.length - 1; drawTray(true);
    if (trayFull() && made.length > 1) { made.pop(); slot = lru(); made[slot] = nm; drawTray(true); }      // too narrow: it takes the oldest slot
  } else { slot = lru(); made[slot] = nm; drawTray(true); }
  if (api.undoable) api.undoable('tray_add', () => { made = before; drawTray(true); }, join);
  api.log('tray_add', { face: faceOf(m), how, slot });
  flashTray(m);                                  // (stage 3: you see it arrive at the end of the tray)
  return true;
}
function removeMade(i) {
  const before = made.map(x => Object.assign({}, x)), x = made[i]; if (!x) return;
  made.splice(i, 1); drawTray(true);
  if (api.undoable) api.undoable('tray_remove', () => { made = before; drawTray(true); });
  api.log('tray_remove', { face: faceOf(x.m) });
  say('"' + faceOf(x.m) + '" is off the tray. Ctrl+Z puts it back.');
}
const markUsed = (src, i) => { if (src === 'made' && made[i]) made[i].used = ++usedSeq; };
function pickTile(src, i) {                      // a click (or Enter) on a tray magnet: it is in hand; again: it is put down
  // (stage 3, T1) the label: its paper slip opens; a second click puts the slip away
  if (src === 'label') { if (slipEl) { api.log('slip_closed', { text: slipEl._inp.value.trim(), id: slipEl._id }); closeSlip(); setTool(slipPrev); } else openSlip(null); return; }
  const m = trayM(src, i); if (!m) return;
  if (sameM(heldM(), m)) { setTool('hand'); return; }
  pickUp(m); markUsed(src, i);
  api.log('magnet_pick', { face: faceOf(m), src });
}
export function wordChipTexts() { return made.map(x => faceOf(x.m)); }
export function trayFaces() { return [...STARTERS.map(faceOf), 'write a rule…', ...made.map(x => faceOf(x.m))]; }
export function magnetInHand() { const m = heldM(); return m ? Object.assign({}, m) : tool === 'word' ? { kind: 'label' } : null; }

// ---------------------------------------------------------------- loading by touch (grounding)
// What a magnet can pick up: a person's name where it is written in a line, a room's name on the sketch, a time on the ruler.
// Each has an overlay with a dotted line under it, shown while a magnet is in hand; a touch on it loads the magnet. The overlay
// is also what lights up when a magnet loaded from it is in hand or pointed at (SPEC D1c).
const NAME_RE = new RegExp('\\b(' + PEOPLE.join('|') + ')\\b');
function nameRect(el) {                          // where a person's name is written in a line: [name, rect], or null
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const m = NAME_RE.exec(n.nodeValue); if (!m || (n.parentElement && n.parentElement.closest('.sr'))) continue;
    const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
    const q = r.getBoundingClientRect(); if (q.width >= 6) return [m[0], q];
  }
  return null;
}
let roomLitEl = null;
function drawLoadables() {
  if (CLASSIC || !B) return;
  // 12/07: a sentence in hand takes only a value of its own kind (FusAIn's load); the "write a rule…" label takes any
  const held = heldM(), hk = held ? VERB_KINDS[held.verb] : null, takes = k => !held || (hk && (hk === k || (hk === 'time?' && k === 'time')));
  const show = B.classList.contains('canload'), lc = litC || (held && held.from ? valueC(held) : null), want = {};
  if (show || lc) {
    const bb = B.getBoundingClientRect(), ox = bb.left + B.clientLeft, oy = bb.top + B.clientTop, now = api.now();
    const add = (key, kind, value, from, q) => { if (q.width && (takes(kind) || (lc && lc.kind === kind && String(lc.value) === String(value)))) want[key] = { kind, value, from, x: q.left - ox, y: q.top - oy, w: q.width, h: q.height }; };
    // (a name in a line: the rectangle of its letters is as tall as the row; the dotted line goes just under the letters)
    for (const [id, el] of Object.entries(lineEls)) { const nr = nameRect(el), q = nr && nr[1]; if (nr) add('name:' + id, 'person', nr[0], id, { left: q.left, top: q.top + 2, width: q.width, height: Math.max(12, q.height - 7) }); }
    for (const tx of ink.querySelectorAll('text.roomname')) add('room:' + tx.dataset.room, 'room', tx.dataset.room, 'sketch', tx.getBoundingClientRect());
    for (const tk of ink.querySelectorAll('text.tick')) if (+tk.dataset.t > now + 0.5 && tk.style.visibility !== 'hidden') add('time:' + tk.dataset.t, 'time', +tk.dataset.t, 'ruler', tk.getBoundingClientRect());
  }
  let lit = lc ? (lc.kind === 'room' ? 'room:' + lc.value : lc.kind === 'time' ? 'time:' + lc.value : 'name:' + lc.from) : null;
  if (lc && lc.kind === 'person' && !want[lit]) lit = Object.keys(want).find(k => k.startsWith('name:') && want[k].value === lc.value) || null;   // its line is gone: where the name is written now
  for (const [key, o] of Object.entries(want)) {
    let el = loadEls[key];
    if (!el) { el = loadEls[key] = document.createElement('div'); el.className = 'loadable'; el.dataset.key = key; B.appendChild(el); }
    el.dataset.kind = o.kind; el.dataset.value = o.value; el.dataset.from = o.from;
    const box = [o.x - 2, o.y - 1, o.w + 4, o.h + 1].map(v => v.toFixed(1) + 'px').join('|');
    if (el.dataset.box !== box) { el.dataset.box = box; const [l, t, w, h] = box.split('|'); el.style.left = l; el.style.top = t; el.style.width = w; el.style.height = h; }
    if (el.classList.contains('lit') !== (lit === key)) el.classList.toggle('lit', lit === key);
  }
  for (const key of Object.keys(loadEls)) if (!want[key]) { loadEls[key].remove(); delete loadEls[key]; }
  const room = lit && lit.startsWith('room:') && want[lit] ? lit.slice(5) : null;      // a room: its box on the sketch is tinted too
  if (room && ROOMS[room]) {
    if (!roomLitEl) { roomLitEl = document.createElement('div'); roomLitEl.className = 'roomlit'; B.appendChild(roomLitEl); }
    const R = ROOMS[room], p = plan(), [x, y] = toBoard(R.x, R.y);
    roomLitEl.style.display = ''; roomLitEl.style.left = x + 'px'; roomLitEl.style.top = y + 'px'; roomLitEl.style.width = (R.w / 100 * p.PW) + 'px'; roomLitEl.style.height = (R.h / 70 * p.PH) + 'px';
  } else if (roomLitEl && roomLitEl.style.display !== 'none') roomLitEl.style.display = 'none';
}
const srcName = c => c.kind === 'person' ? 'where it is written' : c.kind === 'room' ? 'the sketch' : 'the ruler';
// a touch on a value: the magnet in hand takes it ("ask me first" + Sam = "ask Sam"); the blank label becomes the default
// sentence for that kind of value ("ask Sam", "look in the bedroom first", "check at 10:30"). The new magnet joins the tray.
const DEFAULT_VERB = { person: 'ask', room: 'look', time: 'check' };
function loadFrom(ld, x, y) {
  const kind = ld.dataset.kind, value = kind === 'time' ? +ld.dataset.value : ld.dataset.value, from = ld.dataset.from, held = heldM();
  if (slipEl && !held) { slipLoad(kind, value, from); return; }      // (stage 3, decision 2) the slip is open: the sentence is written onto it
  const m = { verb: held ? held.verb : DEFAULT_VERB[kind], value, from };
  if (held && sameM(held, m)) return;
  pickUp(m); addMade(m, 'load');
  api.log('magnet_load', { kind, value, from, face: faceOf(m) });
  if (handEl) { handEl.style.display = ''; handEl.style.left = (x + 14) + 'px'; handEl.style.top = (y + 12) + 'px'; }
  say('The magnet now says "' + faceOf(m) + '" (' + cLabel({ kind, value }) + ' from ' + srcName({ kind }) + '). Point at a line to see what the robot would do; click to stick it there.');
}

// ---------------------------------------------------------------- sticking, and the robot's reading beside the magnet (reflection)
// the magnet in hand goes on this line. The engine picks the readings, applies the best one and says it (with its consequence
// line) in the hint; when no reading applies there, the magnet does not stick and the hint says why.
async function stickAt(id) {
  if (tool === 'word' && !inHand) { openSlip(id); return null; }      // (stage 3) the label on a line: a paper slip for that line
  return stickHeld(id, 'click');
}
// the magnet in hand (or dragged from the tray) goes on this line; it keeps its verb, and where the verb does not apply it does
// not stick and the hint says why (magnets.js stickSentence). via: drag, click, key, typed.
function stickHeld(id, via, m = heldM()) {
  if (!m || !api.stickSentence) return null;
  magPv = null;
  const r = api.stickSentence(id, m, via);
  if (r && !r.ok && /already has "keep"/.test(r.reason || '')) say(r.reason.replace(/ Tap its words to change it\.$/, '') + ' Drag it off with the hand to take it away.');
  if (api.redraw) api.redraw();
  return r;
}
// the label magnets of a line, in a row: each with the robot's reading beside it, a few words in the robot's ink (the engine's
// short form; the whole sentence is in the hint and on the note). Built again only when the magnets change.
// 12/07 (Part M): each magnet is its sentence (the robot's reading is in the hint when you point at it, and in the list under
// its verb). "keep" is a magnet in this row too (the old look keeps its round magnet). While a magnet in hand is over the line,
// its preview is the last one in the row, drawn dashed, with what the robot would then do in the robot's hand, or in grey why
// it does not stick (M4). A magnet the robot has just acted on pulses (M5).
function magRow(e) {
  const items = api.magnetsOn ? api.magnetsOn(e.id).filter(m => !CLASSIC || m.index !== 'pin') : [];
  const pv = magPv && magPv.id === e.id && magPv.res ? magPv : null, now = api.now();
  let wd = wordEls[e.id];
  if (!items.length && !pv) { if (wd) { wd.remove(); delete wordEls[e.id]; } return null; }
  if (!wd) { wd = document.createElement('div'); wd.className = 'wordmags'; wd.dataset.id = e.id; B.appendChild(wd); wordEls[e.id] = wd; }
  const pulse = it => it.actedAt != null && now >= it.actedAt && now - it.actedAt < 2;
  const key = items.map(it => it.index + '|' + (it.mid || '') + '|' + it.face + '|' + it.key + '|' + (pulse(it) ? 'A' + it.actedAt : '')).join('||') +
              '#' + (pv ? faceOf(pv.m) + '|' + (pv.res.ok ? pv.res.consequence || pv.res.text : 'no:' + pv.res.reason) : '');
  if (wd.dataset.key !== key) {
    wd.dataset.key = key; wd.innerHTML = '';
    for (const it of items) {
      const u = document.createElement('span'); u.className = 'munit'; u.dataset.id = e.id; u.dataset.i = it.index;
      const m = document.createElement('span'); m.className = 'wordmag' + (pulse(it) ? ' acted' : ''); tileFace(m, it.m, it.face, !CLASSIC);
      m.title = WORD_READ[it.key] || 'the robot reads it as: ' + (it.text || '');
      u.appendChild(m); wd.appendChild(u);
    }
    if (pv) {
      const u = document.createElement('span'); u.className = 'munit pv' + (pv.res.ok ? '' : ' no');
      const m = document.createElement('span'); m.className = 'wordmag pvtile'; tileFace(m, pv.m, faceOf(pv.m));
      const s = document.createElement('span'); s.className = pv.res.ok ? 'pvsay' : 'pvno'; s.textContent = pv.res.ok ? (pv.res.consequence || pv.res.text) : pv.res.reason;
      u.append(m, s); wd.appendChild(u);
    }
  }
  if (!CLASSIC) { const mw = Math.max(120, (e.kind === 'order' ? W * TODO_END - W * G.todo - 64 : W * 0.985 - W * 0.47 - 21)).toFixed(0) + 'px'; if (wd.style.maxWidth !== mw) wd.style.maxWidth = mw; }
  return wd;
}
// where the row goes: under the line's words (a to-do's strip grows to hold it: the magnets sit on the strip); in the old look,
// after the line. rowExtra: the height the row adds, so that the next line keeps clear of it.
function placeMagnets(el, e, x, y) {
  const wd = magRow(e), L = layout[e.id];
  rowExtra[e.id] = 0; el.dataset.row2 = '';
  if (!wd) return;
  if (CLASSIC) { wd.style.left = (x + el.offsetWidth + 6) + 'px'; wd.style.top = (y - 13) + 'px'; L.w += 6 + wd.offsetWidth; return; }
  const indent = e.kind === 'order' ? 62 : 21;
  wd.style.left = (x + indent) + 'px'; wd.style.top = (L.y + L.h - 3) + 'px';
  const h = wd.offsetHeight;
  rowExtra[e.id] = h; L.h += h - 1; L.w = Math.max(L.w, indent + wd.offsetWidth);
  const st = stripEls[e.id];
  if (st) { st.style.width = stripW(L.w, x) + 'px'; st.style.height = (L.h + 2) + 'px'; }
}
// The where lines keep their rows. A row of magnets under a line pushes the lines below it down by what it needs; when the list
// would then run into the heading of the sketch, all its rows move a little closer together.
function whereRows(mem) {
  for (const k of Object.keys(whereY)) delete whereY[k];
  if (CLASSIC) return;
  const lines = live(mem), rows = WHERE_ORDER.map(obj => { const e = lines.find(x => x.kind === 'loc' && x.obj === obj), wd = e ? magRow(e) : null; return { obj, extra: wd ? wd.offsetHeight : 0 }; });
  if (!rows.some(r => r.extra)) return;
  const lay = p => { let y = H * 0.135; return rows.map(r => { const y0 = y; y += Math.max(p, r.extra ? 22 + r.extra : 0); return y0; }); };
  const bottom = ys => ys[ys.length - 1] + 12 + rows[rows.length - 1].extra;
  let p = H * 0.045, ys = lay(p);
  while (bottom(ys) > H * 0.44 && p > 22) { p -= 1; ys = lay(p); }       // (0.44: a long to-do strip due about 10:20 reaches into this column just below)
  rows.forEach((r, k) => { whereY[r.obj] = ys[k]; });
}
// the paper notes of Part B, drawn by renderStickies like the robot's questions: the note with a stuck magnet's other readings
// (after a tap on the magnet), and the robot's notes to Sam (the engine's asksOther: open, or answered a moment ago)
const samNotes = {};
function magNotes() {
  const out = [];
  if (api.asksOther) for (const q of api.asksOther()) {
    const s = samNotes[q.id + '|' + q.t] || (samNotes[q.id + '|' + q.t] = { id: 'sam:' + q.id + ':' + q.t, kind: 'sam', anchor: q.anchor, t: q.t, rot: +q.id.slice(1) % 2 ? 1.6 : -1.4,
      from: 'the robot to ' + q.to + ', ' + fmt(q.t), question: q.text, options: [] });
    s.to = q.to; s.answer = q.answer; s.answeredAt = q.answeredAt;
    out.push(s);
  }
  return out;
}
// Sam's answer is written on the robot's note to Sam, in the ink of what someone told the robot (then the engine drops the note)
function samAnswer(el, s) {
  if (!s.answer || el.querySelector('.ans')) return;
  const a = document.createElement('div'); a.className = 'ans'; a.textContent = s.to + ': ' + s.answer;
  const sm = document.createElement('small'); sm.textContent = 'answered at ' + fmt(s.answeredAt); a.appendChild(sm);
  el.appendChild(a);
  if (!document.body.classList.contains('noanim')) writeOn(a, s.answer.length + 6);
}
// (12/07 stage 3: the 12/06 note with tick boxes, openReadings and pickReading, is gone: nothing opened it since stage 2; the
// list under a magnet's ▾ does its job, openPick)

// ---------------------------------------------------------------- 12/07 (SPEC M2): the words of a magnet are widgets
// A tap on the value (dotted underline) opens a small picker at the magnet: a person (me, Sam), a room (the five rooms, or a
// tap on a room of the sketch while it is open), a time (a stepper in 5-minute steps, or a tap on a ruler time). A tap on the
// verb (the caret) opens the other sentences that apply on this line, each with what the robot would then do. On a stuck
// magnet each change is one undo step and is logged (magnets.js changeSentence); on a magnet in the tray it makes a new magnet
// at the end of the tray, and the one tapped stays as it was (decision 3). The picker is a named exception to the whiteboard
// rules (R1 to R4): a board has no menus; this one is "magic", and it sits right at the magnet.
const ROOM_ORDER = ['kitchen', 'living', 'bedroom', 'laundry', 'entrance'];
const roomName = r => ROOMS[r] ? ROOMS[r].label.toLowerCase() : r;
function closePick() {
  if (pickEl) { pickEl.remove(); pickEl = null; }
  pick0 = null;
  if (B) B.classList.remove('pick-room', 'pick-time');
}
// target: {id, index} (a stuck magnet) or {src, i} (a tray magnet); part: 'value' or 'verb'; anchor: the element tapped
function openPick(target, part, anchor) {
  const tray = !!target.src;
  const m = tray ? trayM(target.src, target.i) : (api.magnetsOn(target.id).find(x => String(x.index) === String(target.index)) || {}).m;
  if (!m) return;
  if (pickEl && pick0 && pick0.part === part && JSON.stringify(pick0.target) === JSON.stringify(target)) { closePick(); return; }   // a second tap closes it
  closePick();
  const kind = VERB_KINDS[m.verb];
  if (part === 'value' && !kind) part = 'verb';
  const el = document.createElement('div'); el.className = 'mpick' + (part === 'verb' ? ' verbs' : ''); el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', (part === 'value' ? 'change the value of' : 'other sentences instead of') + ' "' + faceOf(m) + '"');
  pick0 = { target, part, m, back: anchor };
  const head = document.createElement('div'); head.className = 'mphead';
  const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.innerHTML = label; b.addEventListener('click', ev => { ev.stopPropagation(); fn(); }); return b; };
  const choose = (m2, via) => applyPick(m2, via);
  if (part === 'value') {
    const row = document.createElement('div'); row.className = 'mprow';
    if (kind === 'person') {
      head.textContent = 'who?';
      for (const p of ['me', ...PEOPLE]) row.appendChild(btn(p, () => choose({ verb: m.verb, value: p }, 'picker'), m.value === p ? 'on' : ''));
    } else if (kind === 'room') {
      head.textContent = 'which room? (or tap a room on the sketch)';
      for (const r of ROOM_ORDER) row.appendChild(btn(roomName(r), () => choose({ verb: m.verb, value: r }, 'picker'), m.value === r ? 'on' : ''));
      B.classList.add('pick-room');
    } else {
      head.textContent = (kind === 'time?' ? 'until when?' : 'what time?') + ' (or tap a time on the ruler)';
      let v = m.value != null ? m.value : Math.ceil((api.now() + 15) / 5) * 5;
      const out = document.createElement('b'); out.className = 'mptime'; out.textContent = fmt(v);
      const cons = document.createElement('div'); cons.className = 'mpcons';
      const show = () => { out.textContent = fmt(v); const p = tray ? null : api.previewChange(target.id, target.index, { verb: m.verb, value: v });
        cons.textContent = p ? (p.ok ? p.consequence || p.text : p.reason) : ''; cons.classList.toggle('no', !!p && !p.ok); };
      row.append(btn('−', () => { v = Math.max(Math.ceil(api.now() / 5) * 5, v - 5); show(); }, 'step'), out, btn('+', () => { v = Math.min(T_BOT, v + 5); show(); }, 'step'),
                 btn('OK', () => choose({ verb: m.verb, value: v }, 'stepper'), 'ok'));
      if (kind === 'time?') row.appendChild(btn('no time', () => choose({ verb: 'keep', value: null }, 'picker')));
      el.append(head, row, cons); show();
      pick0.setTime = t => { v = t; show(); choose({ verb: m.verb, value: v }, 'ruler'); };
      B.classList.add('pick-time');
    }
    if (!el.contains(row)) el.append(head, row);
  } else {
    head.textContent = tray ? 'other sentences (a new magnet joins the tray)' : 'on this line it could say';
    const list = document.createElement('div'); list.className = 'mplist';
    const items = tray ? verbChoices(m) : api.otherSentences(target.id, target.index).list;
    // 12/07 (stage 3, U3): each entry is the magnet's face and the robot's one sentence, side by side; the one it says now is
    // outlined and marked "now" under its face (the list fits without scrolling in the usual case)
    for (const o of items) {
      const b = btn('<span class="mpface"></span><span class="mpcons"></span>', () => choose(o.m, 'verb'), o.on ? 'on' : '');
      const f = document.createElement('span'); f.className = 'wordmag'; tileFace(f, o.m, o.face); b.querySelector('.mpface').appendChild(f);
      b.querySelector('.mpcons').textContent = o.consequence || o.text;      // ("now" under the face of the one it says now: drawn by the style sheet)
      list.appendChild(b);
    }
    el.append(head, list);
  }
  document.body.appendChild(el); pickEl = el;
  placePick();
  const f0 = el.querySelector('button.on') || el.querySelector('button'); if (f0) f0.focus({ preventScroll: true });
  api.log('magnet_picker', { part, face: faceOf(m), on: tray ? 'tray' : 'line', id: target.id || null });
}
// the picker goes under the whole magnet, from its left end (not under the word tapped: it would cover the rest of the
// magnet), or above it when there is no room below; when the row of a line is drawn again, it follows the new magnet
function placePick() {
  if (!pickEl || !pick0) return;
  let a = pick0.back && pick0.back.isConnected ? pick0.back : null;
  if (!a && pick0.target.id != null && wordEls[pick0.target.id]) a = wordEls[pick0.target.id].querySelector('.munit[data-i="' + pick0.target.index + '"] .wordmag');
  if (!a) return;
  const r = (a.closest('.wordmag') || a).getBoundingClientRect(), h = pickEl.offsetHeight, w = pickEl.offsetWidth;
  // (stage 3: below the magnet when it fits there, else above; when it fits on neither side, on the side with more room, moved
  // just enough to stay in the window: the list is never cut)
  const below = innerHeight - 4 - (r.bottom + 6), above = r.top - 6 - 4;
  const top = h <= below ? r.bottom + 6 : h <= above ? r.top - 6 - h : below >= above ? Math.max(4, innerHeight - 4 - h) : 4;
  const L = Math.round(Math.max(4, Math.min(innerWidth - w - 4, r.left - 6))) + 'px', T = Math.round(top) + 'px';
  if (pickEl.style.left !== L) pickEl.style.left = L;
  if (pickEl.style.top !== T) pickEl.style.top = T;
}
// the other sentences of a tray magnet (no line yet): each says where it works
function verbChoices(m) {
  const k = VERB_KINDS[m.verb], t0 = Math.ceil((api.now() + 15) / 5) * 5;
  const person = k === 'person' ? m.value : 'Sam', room = k === 'room' ? m.value : 'bedroom', time = k && /time/.test(k) && m.value != null ? m.value : t0;
  const all = [{ verb: 'keep', value: null }, { verb: 'keep', value: time }, { verb: 'ask', value: 'me' }, { verb: 'ask', value: 'Sam' }, { verb: 'does', value: person }, { verb: 'wait', value: null },
    { verb: 'moves', value: person }, { verb: 'look', value: room }, { verb: 'room_now', value: room }, { verb: 'check', value: time }, { verb: 'by', value: time }, { verb: 'at', value: time }];
  const where = { both: 'on a where line or a to-do', where: 'on a where line', todo: 'on a to-do' };
  return [m, ...all.filter(x => !sameM(x, m))].map(x => ({ m: x, face: faceOf(x), consequence: 'works ' + where[VERB_WHERE[x.verb]] + '.', on: sameM(x, m) }));
}
function applyPick(m2, via) {
  const p = pick0; if (!p) return;
  const back = p.back; closePick();
  if (p.target.src) {
    if (!sameM(m2, p.m)) {
      if (addMade(m2, via === 'verb' ? 'verb' : 'value')) say('A new magnet "' + faceOf(m2) + '" is at the end of the tray. "' + faceOf(p.m) + '" stays as it was. Ctrl+Z takes it back.');
      else say('"' + faceOf(m2) + '" is already in the tray. It is lit there.');      // (Stage E: no two alike)
    }
  }
  else {
    const r = api.changeSentence(p.target.id, p.target.index, m2, via);
    if (r && r.ok && !r.same) magPoint = null;
  }
  if (api.redraw) api.redraw();
  if (back && back.isConnected) back.focus({ preventScroll: true });
  else if (back && p.target.src) {              // (Stage E) the tray was drawn again: the focus goes back to the same word of the same tile
    const t = document.querySelector('#magtiles .mtile[data-src="' + p.target.src + '"][data-i="' + p.target.i + '"]'), w = t && t.querySelector(back.classList.contains('caret') ? '.caret' : '.val');
    if (w) w.focus({ preventScroll: true });
  }
}
// while a picker for a room or a time is open, a tap on a room of the sketch or a time of the ruler is taken
function pickFromBoard(x, y) {
  if (!pickEl || !pick0) return false;
  const kind = VERB_KINDS[pick0.m.verb];
  if (pick0.part === 'value' && kind === 'room') {
    const [px, py] = toPlan(x, y), room = roomAt(px, py);
    if (px >= 0 && px <= 100 && py >= 0 && py <= 70 && ROOMS[room] && room !== 'hall') { applyPick({ verb: pick0.m.verb, value: room }, 'sketch'); return true; }
  }
  if (pick0.part === 'value' && kind && /time/.test(kind) && x < W * G.todo && y > H * 0.12 && y < timeY(T_BOT) + 8) {
    const t = Math.round(yTime(y) / 5) * 5;
    if (t > api.now() && pick0.setTime) { pick0.setTime(t); return true; }
  }
  return false;
}
// 12/07 (M4): the preview of the magnet in hand (or dragged) on a line; null: none. It is worked out on a copy (magnets.js
// previewSentence) and nothing changes until it is dropped.
function setPreview(id, m, via = 'pointer') {
  if (!id || !m || !api.previewSentence || !api.entry(id)) { if (magPv) { magPv = null; if (api.redraw) api.redraw(); } return; }
  if (magPv && magPv.id === id && sameM(magPv.m, m)) return;
  magPv = { id, m: Object.assign({}, m), via, res: api.previewSentence(id, m) };
  api.log('magnet_preview', { id, face: faceOf(m), ok: magPv.res.ok, via });
  if (api.redraw) api.redraw();
}
export function previewMagnet(id, m) { setPreview(id, m, 'test'); return magPv ? Object.assign({}, magPv.res) : null; }   // for the tests
// the marks on the ruler: the preview's (M4, in blue pencil), else those of the stuck magnet pointed at (M5)
let markEls = [];
function drawMarks(pe) {
  const pv = magPv && magPv.res && magPv.res.ok ? magPv.res.marks || [] : null, marks = (pv || (pe && pe.marks) || []).filter(k => k.t >= T_TOP && k.t <= T_BOT).slice(0, 2);
  const key = marks.map(k => k.label + k.t).join('|') + (pv ? 'p' : '') + W + 'x' + H;
  if (B.dataset.marks === key) return;
  B.dataset.marks = key; markEls.forEach(x => x.remove()); markEls = [];
  // the dotted line goes under the to-do strips (put before them: it never strikes through a to-do's words); its label goes
  // on top, above the line at the end of the column, or under it when a strip is there
  const strip0 = B.querySelector('.strip'), strips = [...B.querySelectorAll('.strip')].map(s => s.getBoundingClientRect());
  for (const k of marks) {
    const ln = document.createElement('div'); ln.className = 'nowmark future rmark line' + (pv ? ' pv' : '');
    const el = document.createElement('div'); el.className = 'nowmark future rmark lab' + (pv ? ' pv' : '');
    for (const x of [ln, el]) { x.style.left = (W * G.now0) + 'px'; x.style.width = (W * (0.44 - G.now0)) + 'px'; x.style.top = timeY(k.t) + 'px'; }
    el.innerHTML = '<span class="flabel"></span>'; el.querySelector('span').textContent = fmt(k.t) + ' · ' + k.label;      // (stage 3: time first, then a few words)
    B.insertBefore(ln, strip0 || null); B.appendChild(el); markEls.push(ln, el);
    const q = el.querySelector('span').getBoundingClientRect();
    if (strips.some(s => s.left < q.right && q.left < s.right && s.top < q.bottom && q.top < s.bottom)) el.classList.add('below');
  }
}
let peCache = { k: null, v: null };
function pointEffects() {
  const k = magPoint.id + '|' + magPoint.index + '|' + api.now();
  if (peCache.k !== k) peCache = { k, v: api.magnetEffects(magPoint.id, magPoint.index) };
  return peCache.v;
}
// D2b: what is stuck on a where line shows on that thing's magnet on the sketch too, as small magnets at its end (a round one
// for a blank magnet, a small label with the reading's sign for the others)
function drawBadges(mem) {
  if (CLASSIC) return;
  const lines = live(mem);
  for (const obj of WHERE_ORDER) {
    const m = magEls[obj], e = lines.find(x => x.kind === 'loc' && x.obj === obj);
    const key = e ? (e.pinned ? 'p' : '') + '|' + (e.words || []).map(w => w.effect).join(',') : '|';
    if ((m.dataset.bk || '|') === key) continue;
    m.dataset.bk = key;
    const old = m.querySelector(':scope > .mbadges'); if (old) old.remove();
    const ws = e ? (e.words || []).slice(0, 3) : [], n = (e && e.pinned ? 1 : 0) + ws.length;
    m.classList.toggle('badged', n > 0);
    if (!n) continue;
    const bx = document.createElement('span'); bx.className = 'mbadges'; bx.setAttribute('aria-hidden', 'true');
    if (e.pinned) { const i = document.createElement('i'); i.className = 'mb round'; bx.appendChild(i); }
    for (const w0 of ws) { const i = document.createElement('i'); i.className = 'mb lab'; i.dataset.effect = w0.effect || 'none'; if (SIGN_SVG[w0.effect]) i.innerHTML = SIGN_SVG[w0.effect]; bx.appendChild(i); }
    m.style.setProperty('--bw', ((e.pinned ? 12 : 0) + ws.length * 18) + 'px');
    m.appendChild(bx);
  }
}

// ---------------------------------------------------------------- the pointer: magnets in hand, magnets stuck on lines
const src0 = d => !!d.el.querySelector('.wordmag');
function initMagnetUI() {
  B.addEventListener('pointerdown', magDown, true);      // before down(): what a magnet in hand does, and the hand on a stuck magnet
  B.addEventListener('pointermove', magHover);           // after move(): the magnet in hand follows the pointer; hints about magnets
  addEventListener('pointerup', magUp);
  B.addEventListener('pointerleave', () => { if (handEl) handEl.style.display = 'none'; if (magPv && magPv.via === 'pointer') setPreview(null); if (magPoint) { magPoint = null; if (api.redraw) api.redraw(); } });
  // 12/07 (Part M): the tray's magnets: drag one onto a line, or click it and then click a line; its words are widgets
  const box = document.getElementById('magtiles');
  if (box) {
    box.addEventListener('pointerdown', trayDown);
    box.addEventListener('keydown', ev => {
      const t = ev.target.closest('.mtile'); if (!t || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault(); ev.stopPropagation();
      const w = ev.target.closest('.val, .caret');
      if (w && t.dataset.src !== 'label') openPick({ src: t.dataset.src, i: +t.dataset.i }, w.classList.contains('val') ? 'value' : 'verb', w);
      else pickTile(t.dataset.src, +t.dataset.i);
    });
  }
  addEventListener('pointermove', trayMove);
  addEventListener('pointerup', trayUp);
  addEventListener('pointercancel', trayUp);
  // the words of a stuck magnet, from the keyboard (Tab to them; Enter or Space opens the picker; Esc closes it)
  B.addEventListener('keydown', ev => {
    const w = ev.target.closest && ev.target.closest('.munit .val, .munit .caret'); if (!w || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    ev.preventDefault(); ev.stopPropagation();
    const u = w.closest('.munit'); openPick({ id: u.dataset.id, index: u.dataset.i === 'pin' ? 'pin' : +u.dataset.i }, w.classList.contains('val') ? 'value' : 'verb', w);
  });
  // a press outside an open picker closes it (on the board, magDown does this, after a room or a time was taken)
  addEventListener('pointerdown', ev => { if (pickEl && !pickEl.contains(ev.target) && !B.contains(ev.target)) closePick(); }, true);
  addEventListener('resize', () => fitTray());          // (stage 3, T3) the room at the tray's end depends on the window
  drawTray(true);
}
// the line a magnet would go on at this point: the thing's magnet on the sketch (its where line), the line under it, or the
// rest of a line's row (a short line is easy to miss with a magnet in hand)
function dropLine(x, y) {
  for (const [obj, m] of Object.entries(magEls)) {
    if (m.style.display === 'none') continue;
    if (Math.abs(x - parseFloat(m.style.left)) <= m.offsetWidth / 2 + 4 && Math.abs(y - parseFloat(m.style.top)) <= m.offsetHeight / 2 + 4) return 'loc:' + obj;
  }
  const id = hitLine(x, y); if (id) return id;
  for (const [lid, L] of Object.entries(layout)) {
    const e = api.entry(lid); if (!e || e.erased) continue;
    if (y >= L.y && y <= L.y + L.h && x >= L.x - 6 && x <= (e.kind === 'loc' ? W * 0.985 : W * TODO_END)) return lid;
  }
  return null;
}
function magDown(ev) {
  if (ev.target.closest('.writebox, .sticky, .fixcard, .inktag, .rd, .offer')) return;      // as in down(): these take their own clicks (stage 3: the offer too)
  const T = toolFor(ev), [x, y] = local(ev);
  if (pickEl) {                                  // a picker is open: a tap on the sketch or the ruler may answer it; any other press closes it
    if (pickFromBoard(x, y)) { ev.stopImmediatePropagation(); ev.preventDefault(); return; }
    closePick();
  }
  const unit = ev.target.closest('.munit:not(.pv)'), pn = ev.target.closest('.pin'), stuck = unit || pn, holding = T === 'pin' || T === 'word';
  if (stuck && (T === 'hand' || holding)) {      // a stuck magnet: a tap on its value or its verb opens a picker; the hand drags it off or to another line
    ev.stopImmediatePropagation(); ev.preventDefault(); closeFix(); closeWrite();
    magDrag = { id: stuck.dataset.id, index: unit && unit.dataset.i !== 'pin' ? +unit.dataset.i : 'pin', el: stuck, x0: x, y0: y, moved: false, ghost: null,
                part: ev.target.closest('.val') ? 'value' : 'verb', anchor: ev.target.closest('.val, .caret, .vb, .wsign') || stuck, hand: T === 'hand' };
    capture(ev); return;
  }
  if (!holding) return;
  ev.stopImmediatePropagation(); ev.preventDefault(); closeFix(); closeWrite();
  const ld = ev.target.closest('.loadable');
  if (ld) { loadFrom(ld, x, y); return; }        // grounding: the magnet takes the value that was touched
  const id = dropLine(x, y);                     // the magnet on the sketch is its where line
  if (id && api.entry(id)) stickAt(id);
}
// ---------------------------------------------------------------- dragging a magnet from the tray (SPEC M3)
function trayDown(ev) {
  const t = ev.target.closest('.mtile'); if (!t || ev.button > 0) return;
  ev.preventDefault(); ev.stopPropagation();
  const w = ev.target.closest('.val, .caret');
  trayDrag = { src: t.dataset.src, i: +t.dataset.i, el: t, x0: ev.clientX, y0: ev.clientY, moved: false, ghost: null, m: t.dataset.src === 'label' ? null : trayM(t.dataset.src, +t.dataset.i),
               part: w ? (w.classList.contains('val') ? 'value' : 'verb') : null, anchor: w || t };
  try { t.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic events in the self-test */ }
}
const inBoard = (x, y) => x >= 0 && y >= 0 && x <= W && y <= H;
function trayMove(ev) {
  const d = trayDrag; if (!d) return;
  if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) > 5) {
    d.moved = true; closePick();
    d.ghost = document.createElement('span'); d.ghost.className = 'wordmag dragmag fixed';
    if (d.m) tileFace(d.ghost, d.m, faceOf(d.m)); else { d.ghost.classList.add('blank'); d.ghost.textContent = 'write a rule…'; }
    document.body.appendChild(d.ghost); d.el.classList.add('lifting');
    if (handEl) handEl.style.display = 'none';
  }
  if (!d.moved) return;
  // (below and right of the pointer, as the magnet in hand is: the line under the pointer stays readable)
  d.ghost.style.left = (ev.clientX + 12) + 'px'; d.ghost.style.top = (ev.clientY + 10) + 'px';
  const [x, y] = local(ev), id = inBoard(x, y) ? dropLine(x, y) : null;
  if (d.m) setPreview(id, d.m, 'drag');
  d.ghost.style.visibility = d.m && id && magPv ? 'hidden' : '';      // over a line the magnet shows where it would go (its preview), not at the pointer
  const tr = document.getElementById('tray').getBoundingClientRect(), offTray = !(ev.clientX >= tr.left && ev.clientX <= tr.right && ev.clientY >= tr.top - 6 && ev.clientY <= tr.bottom);
  // 12/07 (stage 3, U3): the hint says only what letting go does; what the robot would do is beside the preview
  hintEl.textContent = !d.m ? (id ? 'Let go to write a rule for this line.' : 'Let go on a line to write a rule for it.')
    : id && magPv ? (magPv.res.ok ? 'Let go to stick "' + faceOf(d.m) + '" on this line.' : 'it does not stick here: ' + magPv.res.reason)
    : d.src === 'made' && offTray ? 'Let go here to take "' + faceOf(d.m) + '" off the tray.' : 'Let go on a line to stick "' + faceOf(d.m) + '" there.';
  hintEl.dataset.tool = ''; sayUntil = 0;
}
function trayUp(ev) {
  const d = trayDrag; if (!d) return;
  trayDrag = null;
  d.el.classList.remove('lifting'); if (d.ghost) d.ghost.remove();
  if (ev.type === 'pointercancel') { setPreview(null); return; }
  if (!d.moved) {                                // a click: on its value or verb, a picker; elsewhere, it is in hand (or put down)
    if (d.part && d.src !== 'label') openPick({ src: d.src, i: d.i }, d.part, d.anchor);
    else pickTile(d.src, d.i);
    return;
  }
  const [x, y] = local(ev), id = inBoard(x, y) ? dropLine(x, y) : null;
  setPreview(null);
  if (id && !d.m) { openSlip(id); return; }      // (stage 3) the label dropped on a line: a paper slip for that line
  if (id) { const r = stickHeld(id, 'drag', d.m); markUsed(d.src, d.i); api.log('magnet_drop', { id, face: faceOf(d.m), ok: !!(r && r.ok) }); return; }
  const tr = document.getElementById('tray').getBoundingClientRect();
  if (d.src === 'made' && !(ev.clientX >= tr.left && ev.clientX <= tr.right && ev.clientY >= tr.top - 6 && ev.clientY <= tr.bottom)) { removeMade(d.i); return; }
  showHand();
}
function magHover(ev) {
  const [x, y] = local(ev);
  if (handEl) { handEl.style.display = ''; handEl.style.left = (x + 14) + 'px'; handEl.style.top = (y + 12) + 'px'; }
  if (magDrag) {
    const d = magDrag;
    if (!d.hand) return;                         // with a magnet in hand, a press on a stuck magnet only taps it
    if (!d.moved && Math.hypot(x - d.x0, y - d.y0) > 5) {
      d.moved = true; d.el.classList.add('lifting');
      const src = d.el.querySelector('.wordmag');
      d.ghost = src ? src.cloneNode(true) : document.createElement('div'); d.ghost.className = src ? 'wordmag dragmag' : 'dragmag round'; d.ghost.removeAttribute('title'); B.appendChild(d.ghost);
    }
    if (d.moved) {
      d.ghost.style.left = (x - (src0(d) ? 16 : 0)) + 'px'; d.ghost.style.top = (y - (src0(d) ? 10 : 0)) + 'px';
      const to = dropLine(x, y);
      // 12/07 (decision 6): it keeps its words on the other line (or stays, if they do not work there)
      hintEl.textContent = to === d.id ? 'let go here: the magnet stays on its line' : to ? 'let go here: the magnet goes on this line, with the same words' : 'let go here: the magnet comes off its line';
      hintEl.dataset.tool = ''; sayUntil = 0;
    }
    return;
  }
  if (drag || stroke || erasing) return;
  const unit = ev.target.closest('.munit:not(.pv)'), pn = ev.target.closest('.pin'), ld = ev.target.closest('.loadable'), holding = tool === 'pin' || tool === 'word';
  let text = null, c = null;
  // 12/07 (M4): a magnet in hand over a line shows its preview there (and moving away takes every trace of it away)
  const hm = heldM();
  if (hm && !magDrag) setPreview(!unit && !ld ? dropLine(x, y) : null, hm, 'pointer');
  if (handEl && hm) handEl.style.display = magPv ? 'none' : '';      // over a line the magnet shows where it would go (its preview), not at the pointer
  // 12/07 (M5): a stuck magnet pointed at lights its line, the to-dos it bears on, the thing's magnet and its time on the ruler
  const pt = unit ? { id: unit.dataset.id, index: unit.dataset.i === 'pin' ? 'pin' : +unit.dataset.i } : null;
  if (JSON.stringify(pt) !== JSON.stringify(magPoint)) { magPoint = pt; if (api.redraw) api.redraw(); }
  if (ld && holding) text = 'touch: the magnet takes "' + cLabel({ kind: ld.dataset.kind, value: ld.dataset.value }) + '"';
  else if (unit && (tool === 'hand' || holding)) {
    const it = api.magnetsOn(unit.dataset.id).find(m => String(m.index) === unit.dataset.i);
    if (it) {
      // 12/07 (stage 3, U3): its face and the robot's one plain sentence, then what you can do with it
      const ms = it.m && api.magnetSay ? api.magnetSay(unit.dataset.id, it.index) : null, said = ms && ms.say ? ms.say : it.text;
      text = '"' + it.face + '": ' + said + (it.m ? ' Tap a word to change it.' : '') + (tool === 'hand' ? ' Drag it off to take it away.' : '');
      // (stage 3, 1c: only a magnet that was loaded from the board lights where it came from; a starter "ask Sam" lights nothing)
      if (it.kind !== 'words' && it.kind !== 'blank' && it.from) c = { kind: it.kind, value: it.value, from: it.from };
    }
  } else if (pn && tool === 'hand') text = 'A magnet holds this line: the robot will not doubt it. Tap: other sentences. Drag it off the line: the line fades again.';
  if (!cSame(litC, c) && (litC || c)) { litC = c; drawLoadables(); }      // D1c: a loaded magnet pointed at lights what it was picked up from
  if (text) { hintEl.textContent = text; if (!CLASSIC) hintEl.dataset.tool = TOOL_NAME[tool] || ''; }
  if ((holding || unit || pn) && performance.now() < sayUntil && lastSaid) { hintEl.textContent = lastSaid; hintEl.dataset.tool = ''; }      // what was just said about a magnet stays readable
}
function magUp(ev) {
  if (!magDrag) return;
  const d = magDrag; magDrag = null;
  d.el.classList.remove('lifting'); if (d.ghost) d.ghost.remove();
  if (!d.moved) {                                // a tap: on its value, a picker; on its verb, its icon or its caret, the other sentences
    if (d.index === 'pin') { const r = api.magnetSay ? api.magnetSay(d.id, 'pin') : null; if (r && r.ok) say('"keep": ' + r.say + ' Drag it off with the hand to take it away.'); }
    openPick({ id: d.id, index: d.index }, d.part, d.anchor);
    return;
  }
  const [x, y] = local(ev), to = dropLine(x, y);
  api.log('magnet_dragged', { id: d.id, index: d.index, to: to || null });
  if (to && to !== d.id) api.moveMagnet(d.id, d.index, to).then(() => { if (api.redraw) api.redraw(); });       // read again on the other line (it stays if nothing applies there)
  else if (!to) api.unstick(d.id, d.index);                                                                    // dragged off: it comes off, and its effect is taken back
  if (api.redraw) api.redraw();
}

// ---------------------------------------------------------------- 12/07 (stage 3, SPEC T2 and T3): the robot's offer
// A dashed magnet at the end of its where line, with one short line of reason in the robot's hand (offers.js says when). It
// moves nothing: it is drawn over the board, not in a line's row. The reason goes beside the magnet when there is room, else
// under it, else above it, whichever touches no other line, row of magnets, heading or note (with a paper ground if all do).
// A tap, a click or Enter (it can be reached with Tab) accepts it; the eraser takes it away.
let offerEl = null, offerDn = null;
function bRect(el) { const r = el.getBoundingClientRect(), b = B.getBoundingClientRect(), ox = b.left + B.clientLeft, oy = b.top + B.clientTop; return { left: r.left - ox, top: r.top - oy, right: r.right - ox, bottom: r.bottom - oy, width: r.width, height: r.height }; }
export function offerBox() {                      // for the tests: the offer's box, its magnet's and its reason's, in board px
  if (!offerEl) return null;
  return { id: offerEl.dataset.id, place: offerEl.dataset.place, box: bRect(offerEl), tile: bRect(offerEl.querySelector('.offertile')), why: bRect(offerEl.querySelector('.offerwhy')), line: lineEls[offerEl.dataset.id] ? bRect(lineEls[offerEl.dataset.id]) : null };
}
function drawOffer() {
  const o = !CLASSIC && api.offer ? api.offer() : null, el = o && lineEls[o.id];
  if (!o || !el || el.style.display === 'none' || !layout[o.id]) { if (offerEl) { offerEl.remove(); offerEl = null; } return; }
  const key = o.id + '|' + o.face + '|' + o.t;
  if (!offerEl || offerEl._k !== key) {
    if (offerEl) offerEl.remove();
    const f = offerEl = document.createElement('div'); f._k = key; f.className = 'offer'; f.dataset.id = o.id; f.dataset.rule = o.rule;
    f.tabIndex = 0; f.setAttribute('role', 'button');
    f.setAttribute('aria-label', 'The robot offers the magnet "' + o.face + '" for ' + lineName(api.entry(o.id)) + '. ' + o.reason + ' Enter sticks it there.');
    const tl = document.createElement('span'); tl.className = 'wordmag offertile'; tileFace(tl, o.m, o.face, false);
    const why = document.createElement('span'); why.className = 'offerwhy'; why.textContent = o.reason;
    f.append(tl, why); B.appendChild(f);
    f.addEventListener('pointerdown', ev => { ev.stopPropagation(); ev.preventDefault(); const [x, y] = local(ev); offerDn = { x, y, T: toolFor(ev) }; });
    f.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); acceptOffer('key'); } });
    f.addEventListener('pointermove', () => { if (drag || stroke || magDrag || trayDrag) return; hintEl.textContent = tool === 'eraser' ? 'Rub: the offer goes away.' : 'Tap to stick "' + o.face + '" on ' + lineName(api.entry(o.id)) + '. The eraser takes the offer away.'; hintEl.dataset.tool = ''; });
    f._place = null;
  }
  const f = offerEl, tl = f.querySelector('.offertile'), why = f.querySelector('.offerwhy');
  const x0 = Math.round(parseFloat(el.style.left) + el.offsetWidth + 8), y0 = parseFloat(el.style.top), lh = el.offsetHeight, right = W * 0.985 - 2;
  const sig = [x0, y0, lh, W, H, Object.keys(lineEls).map(id => layout[id] ? Math.round(layout[id].y) : '').join(',')].join('|');
  if (f._sig === sig) return;                    // placed already for this board
  f._sig = sig;
  const others = [...Object.entries(lineEls).filter(([id, n]) => id !== o.id && n.style.display !== 'none' && n.offsetWidth).map(([, n]) => n),
                  ...Object.values(wordEls), ...B.querySelectorAll('.heading, .sticky, .magnet, .legend')].map(bRect).filter(q => q.width && q.height);
  const own = bRect(el);
  let tx = x0, ty = null, lead = false;            // where the magnet goes: at the end of its line, or (a long line) just under or over its end
  const hits = q => q.left < 0 || q.right > W - 2 || q.top < 0 || q.bottom > H || others.some(n => n.left < q.right - 1 && q.left < n.right - 1 && n.top < q.bottom - 1 && q.top < n.bottom - 1)
                    || (lead && own.left < q.right - 1 && q.left < own.right - 1 && own.top < q.bottom - 1 && q.top < own.bottom - 1);
  // mode: side, below or above; narrow: the reason keeps to the width left at the end of the line (more short lines) instead
  // of running back left under the line's own end
  const tryPlace = ([mode, narrow]) => {
    f.dataset.place = mode; f.classList.remove('cover');
    f.style.left = tx + 'px'; why.style.left = ''; why.style.maxWidth = '';
    const tw = tl.offsetWidth, x0 = tx, tc = ty == null ? y0 + (lh - tl.offsetHeight) / 2 : ty;
    if (mode === 'side') {                       // (up to four short lines beside the magnet, over the empty end of the rows)
      const room = right - x0 - tw - 6; if (room < 90) return false;
      why.style.maxWidth = Math.min(room, 210) + 'px'; f.style.top = (tc + (tl.offsetHeight - f.offsetHeight) / 2) + 'px';
      if (why.offsetHeight > 4 * 15) return false;
    } else if (narrow) {                         // under (over) the magnet, moved right past the ends of the next lines, or back left, if need be
      f.style.top = tc + 'px';
      if (hits(bRect(tl))) return false;
      const dxs = []; for (let dx = 0; right - x0 - dx >= 84; dx += 8) dxs.push(dx);
      for (let dx = -8; dx >= -120; dx -= 8) dxs.push(dx);
      for (const dx of dxs) {
        why.style.left = dx + 'px'; why.style.maxWidth = Math.min(right - x0 - dx, 196) + 'px';
        if (why.offsetHeight <= 5 * 15 && !hits(bRect(why))) return true;
      }
      return false;
    } else {
      why.style.maxWidth = '196px';
      const ww = why.offsetWidth; why.style.left = Math.min(0, Math.round(right - x0 - ww)) + 'px';      // runs back left if it would leave the board
      f.style.top = tc + 'px';
    }
    return !hits(bRect(tl)) && !hits(bRect(why));
  };
  const modes = [['side'], ['below', true], ['above', true], ['below'], ['above']];
  const lineEnd = Math.round(parseFloat(el.style.left) + el.offsetWidth), tw = tl.offsetWidth, th = tl.offsetHeight;
  let placed = x0 + tw <= right && modes.some(tryPlace);
  if (!placed) {                                 // a long line: the magnet goes just under (else over) the end of its line, with a dashed lead to it
    lead = true;
    for (const below of [true, false]) {
      ty = below ? y0 + lh + 3 : y0 - th - 3;
      for (tx = Math.min(lineEnd - 24, right - tw); tx <= right - tw && !placed; tx += 8) placed = modes.filter(([m]) => m !== (below ? 'above' : 'below')).some(tryPlace);
      if (placed) break;
    }
    if (!placed) { lead = false; tx = Math.min(x0, right - tw); ty = null; tryPlace(['below']); f.classList.add('cover'); }
  }
  f.classList.toggle('lead', lead);
  let ld = f.querySelector('.offerlead'); if (ld) ld.remove();
  if (lead) {                                    // the dashed lead: from the end of the line to the magnet
    const fx = parseFloat(f.style.left), fy = parseFloat(f.style.top), tb = bRect(tl);
    const ax = lineEnd + 3 - fx, ay = y0 + lh / 2 - fy, bx = tb.left + Math.min(14, tb.width / 2) - fx, by = (ty > y0 ? tb.top : tb.bottom) - fy;
    ld = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ld.setAttribute('class', 'offerlead'); ld.setAttribute('aria-hidden', 'true');
    const l0 = Math.min(ax, bx) - 2, t0 = Math.min(ay, by) - 2, w = Math.abs(ax - bx) + 4, h = Math.abs(ay - by) + 4;
    Object.assign(ld.style, { left: l0 + 'px', top: t0 + 'px', width: w + 'px', height: h + 'px' });
    ld.innerHTML = `<path d="M${ax - l0} ${ay - t0} L${bx - l0} ${by - t0}" />`;
    f.appendChild(ld);
  }
}
function acceptOffer(via) {
  const o = api.offer && api.offer(); if (!o) return null;
  const r = api.acceptOffer(via);
  if (r && r.ok) {
    // it lives in the tray: a new tile at the end, which stays (Stage E: "ask Sam" is not a starter any more); a magnet the tray
    // has already (a starter such as "ask me first", or one you made) is not added again, only lit where it is. One undo step
    // with the stick: Ctrl+Z takes the magnet off the line and the new tile off the tray.
    addMade(r.m, 'offer', true);
    say('"' + o.face + '" is on ' + lineName(api.entry(o.id)) + '. It is in the tray too: drag it onto another line. Ctrl+Z takes it back.');
  }
  if (api.redraw) api.redraw();
  return r;
}
addEventListener('pointerup', ev => {
  const d = offerDn; if (!d) return; offerDn = null;
  if (!offerEl || !B) return;
  const [x, y] = local(ev); if (Math.hypot(x - d.x, y - d.y) > 8) return;
  if (d.T === 'eraser') { if (api.offerGone('erased')) say('The offer is gone. The robot will not offer it for this line again this morning.'); if (api.redraw) api.redraw(); }
  else acceptOffer('tap');
});
export function tapOffer() { return acceptOffer('test'); }      // for the tests

// for the autopilot: where a line or magnet is on the board, in board px
export function where(id) { return layout[id] ? Object.assign({}, layout[id]) : null; }
export function planPoint(spot) { return toBoard(SPOTS[spot].x, SPOTS[spot].y); }
export function planRect() { const p = plan(); return [p.X0, p.Y0, p.PW, p.PH]; }
export function stickyEl(id) { return stickyEls[id]; }
export function boardTimeY(t) { return timeY(t); }
export function smudgeEl(id) { return smudges.find(s => s.dataset.id === id) || null; }
export function previewNow() { return preview ? Object.assign({}, preview) : null; }
export function planText() { return planG.textContent; }
