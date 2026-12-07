// The house as it really is (what you see when you look around your home). Drawn as a measured floor plan, unlike the
// robot's hand sketch on the board: the plan is the world, the sketch is what the robot believes about it. Around the
// robot, what it can see now: clearly within SEE of where it stands, only a glimpse of the rest of its room (or of a
// room through a door, from the hall). look=classic draws the 11/29 version.
import { ROOMS, ROOM_IDS, SPOTS, OBJECTS, roomAt, roomCenter, SEE } from './world.js';

const NS = 'http://www.w3.org/2000/svg';
const LOOK = document.documentElement.dataset.look || 'studio';
const CLASSIC = LOOK === 'classic';
const HALL_Y = 35;
let svg, dyn, vis, roomRects = {}, hapi = null, hdrag = null, heading = -Math.PI / 2, lastPos = null;
let panel = null, truthEl = null, rnEl = null;

// ------------------------------------------------------------------ 12/07 (Part U2): the "Robot now" line, under the plan
// rn: {text, state} from robotnow.js (main.js), or null: hidden (a study, condition A, the classic look)
export function setRobotNow(rn) {
  if (!rnEl) return;
  const key = rn ? rn.state + '|' + rn.text : '';
  if (rnEl.dataset.k === key) return;
  rnEl.dataset.k = key;
  rnEl.hidden = !rn; panel.classList.toggle('rnow', !!rn);
  rnEl.dataset.state = rn ? rn.state : '';
  rnEl.querySelector('.rn-text').textContent = rn ? rn.text : '';
}

// ------------------------------------------------------------------ 12/06 (Part D, D3): where the board and the house disagree
// The presenter's view only (free play, or god=1; never in a study: main.js passes no beliefs then). beliefs gives, for each
// thing, the place the board has for it: a place ('kitchen.table'), only a room ('@bedroom': the line says "somewhere in the
// bedroom"), 'robot' (the robot carries it), or null (the board has no place: the line says "?" or was rubbed out). Nothing
// else of the robot's memory comes here, and nothing of the house goes back to the board.
//   wrong:   the board has a place for the thing, and the thing is somewhere else
//   unknown: the board has no place for it
// does the place the board gives (b) differ from where the thing really is? "somewhere in the bedroom" is right when it is there
const disagrees = (b, real) => b != null && real != null && b !== real && !(b[0] === '@' && SPOTS[real] && SPOTS[real].room === b.slice(1));
export function boardVsHouse(w, beliefs) {
  const wrong = [], unknown = [];
  if (!w || !beliefs) return { wrong, unknown };
  for (const obj of Object.keys(OBJECTS)) {
    const real = w.objects[obj], b = beliefs[obj];
    if (real == null || b === undefined) continue;
    if (b == null) unknown.push(obj);
    else if (disagrees(b, real)) wrong.push(obj);
  }
  return { wrong, unknown };
}
const theNames = list => { const n = list.map(o => 'the ' + OBJECTS[o].label); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; };
// the plain line under the plan: one or two short sentences
export function boardVsHouseText(d) {
  const out = [];
  if (d.wrong.length) out.push({ kind: 'wrong', text: 'The board is wrong about ' + theNames(d.wrong) + '.' });
  if (d.unknown.length) out.push({ kind: 'unknown', text: (d.wrong.length ? 'It' : 'The board') + ' does not know where ' + theNames(d.unknown) + ' ' + (d.unknown.length > 1 || OBJECTS[d.unknown[0]].plural ? 'are' : 'is') + '.' });
  if (!out.length) out.push({ kind: 'ok', text: 'The board is right about where everything is.' });
  return out;
}
function setTruth(d) {
  if (!truthEl) return;
  const key = d ? JSON.stringify(d) : '';
  if (truthEl.dataset.k === key) return;
  truthEl.dataset.k = key;
  truthEl.hidden = !d; panel.classList.toggle('truth', !!d);
  truthEl.innerHTML = '';
  if (!d) return;
  for (const part of boardVsHouseText(d)) {
    const sp = document.createElement('span'); sp.className = 'tl-' + part.kind;
    // the same marks as on the plan: a dashed ring where the board puts the thing, a "?" by a thing it has no place for
    if (part.kind === 'wrong') sp.innerHTML = '<i class="k-ghost" aria-hidden="true"></i>';
    if (part.kind === 'unknown') sp.innerHTML = '<b class="k-q" aria-hidden="true">?</b>';
    sp.appendChild(document.createTextNode(part.text)); truthEl.appendChild(sp);
  }
}

// Playing Sam (experimenter or presenter, not in study mode): drag a thing in the real house to another place. The robot
// is not told; only what it sees later, or what you put on the board, changes its memory.
function svgPoint(ev) { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y]; }
export function initHouse(el, api) {
  hapi = api || null;
  svg = document.createElementNS(NS, 'svg');
  if (CLASSIC) {
    svg.setAttribute('viewBox', '-3 -4 106 78');
    svg.innerHTML = classicStatic();
  } else {
    svg.setAttribute('viewBox', '-2.5 -2.5 105 75');
    svg.innerHTML = planStatic();
  }
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  for (const el2 of svg.querySelectorAll('rect[data-room]')) roomRects[el2.dataset.room] = el2;
  vis = svg.querySelector('g.vision');
  dyn = document.createElementNS(NS, 'g');
  if (CLASSIC) dyn.setAttribute('font-family', 'Inter, system-ui, sans-serif');
  svg.appendChild(dyn);
  el.appendChild(svg);
  if (!CLASSIC) {
    // 12/07 (U2): what the robot is doing now and which line it relies on, in plain words, between the plan and the key
    panel = el; rnEl = document.createElement('div'); rnEl.className = 'robotnow'; rnEl.hidden = true; rnEl.setAttribute('aria-live', 'polite');
    rnEl.innerHTML = '<i class="rn-bot" aria-hidden="true"></i><b>Robot now</b><span class="rn-text"></span>';
    el.appendChild(rnEl);
    const key = document.createElement('div'); key.className = 'housekey';
    key.innerHTML = '<span><i class="k-clear"></i>the robot sees clearly</span><span><i class="k-glimpse"></i>only glimpses</span><span><i class="k-sam"></i>Sam</span>';
    el.appendChild(key);
    // D3: one plain line under the plan, shown only while the marks are on (drawHouse gets beliefs)
    panel = el; truthEl = document.createElement('div'); truthEl.className = 'truthline'; truthEl.hidden = true; truthEl.setAttribute('aria-live', 'polite');
    el.appendChild(truthEl);
  }
  svg.addEventListener('pointerdown', ev => {
    const c = ev.target.closest('[data-obj]');
    if (!c || !hapi || !hapi.canMove()) return;
    ev.preventDefault();
    hdrag = { obj: c.dataset.obj, at: svgPoint(ev) };
    const mv = e2 => { hdrag.at = svgPoint(e2); };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      const d = hdrag; hdrag = null; if (!d) return;
      const [x, y] = d.at, room = roomAt(x, y);
      if (room === 'hall' || x < 0 || x > 100 || y < 0 || y > 70) return;
      let best = null, bd = 1e9;
      for (const [k, sp] of Object.entries(SPOTS)) if (sp.room === room && k !== 'living.plants') {
        const dd = Math.hypot(sp.x - x, sp.y - y); if (dd < bd) { bd = dd; best = k; }
      }
      if (best) hapi.move(d.obj, best);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
  // brushing between the two views: pointing at a thing in the house lights up its magnet and line on the board; so does
  // pointing at the dashed ring where the board puts it (12/06: the ring is that thing as the board has it)
  // 12/07 (U2): pointing at the robot lights, on the board, the to-do it is on and the where line it relies on
  svg.addEventListener('pointerover', ev => { const c = ev.target.closest('[data-obj], [data-ghost], .hp-robot'); if (hapi && hapi.hover) hapi.hover(c ? c.dataset.obj || c.dataset.ghost || (c.classList.contains('hp-robot') ? 'robot' : null) : null); });
  svg.addEventListener('pointerleave', () => { if (hapi && hapi.hover) hapi.hover(null); });
}

function classicStatic() {
  let s = '<g font-family="Inter, system-ui, sans-serif">';
  for (const id of ['hall', ...ROOM_IDS]) {
    const r = ROOMS[id];
    s += `<rect data-room="${id}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${id === 'hall' ? '#ece8e1' : '#efebe4'}" stroke="#5b5148" stroke-width="0.7"/>`;
  }
  for (const id of ROOM_IDS) { const [dx, dy] = ROOMS[id].door; s += `<line x1="${dx - 3}" y1="${dy}" x2="${dx + 3}" y2="${dy}" stroke="#ece8e1" stroke-width="1.2"/>`; }
  s += `<line x1="100" y1="54" x2="100" y2="62" stroke="#fff" stroke-width="1.4"/><text x="98.5" y="52.5" font-size="2.2" text-anchor="end" fill="#8a8178">front door</text>`;
  for (const id of ROOM_IDS) {
    const r = ROOMS[id], right = id === 'bedroom' || id === 'entrance';
    s += `<text x="${right ? r.x + r.w - 1.6 : r.x + 1.6}" y="${r.y + 3.6}" text-anchor="${right ? 'end' : 'start'}" font-size="2.9" font-weight="600" fill="#7a7068" opacity="0.75">${r.label}</text>`;
  }
  for (const [k, sp] of Object.entries(SPOTS)) {
    if (k === 'entrance.door') continue;
    s += `<rect x="${sp.x - 3.2}" y="${sp.y - 2}" width="6.4" height="4" rx="0.8" fill="#ddd5c8" stroke="#b9ae9f" stroke-width="0.3"/>`;
    s += `<text x="${sp.x}" y="${sp.y + 4.4}" font-size="1.9" text-anchor="middle" fill="#9a9086" stroke="#efebe4" stroke-width="0.5" paint-order="stroke">${sp.label}</text>`;
  }
  return s + '</g><g class="vision"></g>';
}

// ------------------------------------------------------------------ the floor plan (drawn once)
const FLOOR = { kitchen: 'url(#hp-tile)', living: 'url(#hp-wood)', bedroom: '#f1ebe3', laundry: 'url(#hp-tile2)', entrance: '#efe9df', hall: '#f4f1eb' };
// where each place's name goes, so that names do not run into furniture, doors or each other: [x, y, anchor]
const SPOT_LABEL = {
  'kitchen.table': [22.8, 16.7, 'start'], 'kitchen.counter': [29.5, 10.2, 'middle'], 'kitchen.bin': [1.6, 28.4, 'start'],
  'living.sofa': [57, 16.4, 'middle'], 'living.shelf': [84, 28.6, 'middle'], 'living.plants': [94.5, 13.2, 'middle'],
  'bedroom.nightstand': [1.6, 52.2, 'start'], 'bedroom.bed': [16, 66.6, 'middle'], 'laundry.washer': [38, 58.9, 'middle'],
  'laundry.dryer': [50, 58.9, 'middle'], 'laundry.basket': [60.9, 52.4, 'end'], 'entrance.hook': [63.6, 50.8, 'start'],
  'entrance.door': [98.2, 52.6, 'end'], 'entrance.rack': [86, 63.0, 'middle'],
};
function planStatic() {
  const F = '#d9d0c3', FS = '#b5aa9a', fw = 0.28;            // furniture fill and outline
  const rr = (x, y, w, h, r = 0.6, fill = F, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${FS}" stroke-width="${fw}" ${extra}/>`;
  let s = `<defs>
    <pattern id="hp-tile" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="#f3f0ea"/><path d="M3 0V3H0" fill="none" stroke="#e4dfd5" stroke-width="0.12"/></pattern>
    <pattern id="hp-tile2" width="2.5" height="2.5" patternUnits="userSpaceOnUse"><rect width="2.5" height="2.5" fill="#eef1f1"/><path d="M2.5 0V2.5H0" fill="none" stroke="#dde3e3" stroke-width="0.12"/></pattern>
    <pattern id="hp-wood" width="14" height="2.2" patternUnits="userSpaceOnUse"><rect width="14" height="2.2" fill="#f2e9dc"/><path d="M0 2.2H14M9 0V2.2" fill="none" stroke="#e6d9c6" stroke-width="0.12"/></pattern>
    <radialGradient id="hp-see"><stop offset="0" stop-color="#ffcf4a" stop-opacity=".42"/><stop offset=".75" stop-color="#ffcf4a" stop-opacity=".26"/><stop offset="1" stop-color="#ffcf4a" stop-opacity=".12"/></radialGradient>
    <pattern id="hp-glimpse" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="1.6" height="1.6" fill="#ffd75e" fill-opacity=".10"/><line x1="0" y1="0" x2="0" y2="1.6" stroke="#e0a800" stroke-width="0.22" stroke-opacity=".35"/></pattern>
    <filter id="hp-shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0.35" stdDeviation="0.35" flood-color="#000" flood-opacity=".35"/></filter>
    ${ROOM_IDS.map(id => { const r = ROOMS[id]; return `<clipPath id="hp-clip-${id}"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/></clipPath>`; }).join('')}
  </defs>`;
  s += '<g class="floors">';
  for (const id of ['hall', ...ROOM_IDS]) { const r = ROOMS[id]; s += `<rect data-room="${id}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${FLOOR[id]}"/>`; }
  s += `<ellipse cx="57" cy="15.5" rx="12" ry="7.5" fill="#e9dccb" opacity=".7"/>`;      // a rug in the living room
  s += '</g><g class="vision"></g><g class="furniture">';
  // kitchen: counter with sink and hob, table with four chairs, bin
  s += rr(20.5, 0.6, 16.9, 6.6, 0.3, '#e2dbd0') + rr(23.2, 1.6, 4.4, 3.4, 0.9, '#f4f2ee') + `<circle cx="33.2" cy="2.6" r="1" fill="none" stroke="${FS}" stroke-width="${fw}"/><circle cx="35.6" cy="2.6" r="0.8" fill="none" stroke="${FS}" stroke-width="${fw}"/><circle cx="33.2" cy="5" r="0.8" fill="none" stroke="${FS}" stroke-width="${fw}"/><circle cx="35.6" cy="5" r="1" fill="none" stroke="${FS}" stroke-width="${fw}"/>`;
  for (const [cx, cy] of [[13, 11.2], [19, 11.2], [13, 20.8], [19, 20.8]]) s += rr(cx - 1.6, cy - 1.2, 3.2, 2.4, 0.8, '#e6dfd3');
  s += rr(10.5, 12.5, 11, 7, 0.8);
  s += rr(3.3, 22.3, 3.4, 3.4, 0.7, '#e2dbd0') + `<line x1="3.6" y1="23.3" x2="6.4" y2="23.3" stroke="${FS}" stroke-width="${fw}"/>`;
  // living room: sofa, coffee table, shelf, plants
  s += rr(48.5, 4.3, 17, 2.4, 0.8, '#cfc4b4') + rr(48.5, 6.2, 17, 6.6, 0.9) + rr(48.5, 5, 2.2, 7.8, 0.8, '#cfc4b4') + rr(63.3, 5, 2.2, 7.8, 0.8, '#cfc4b4');
  s += `<line x1="57" y1="7" x2="57" y2="12.6" stroke="${FS}" stroke-width="${fw}"/>`;
  s += rr(53, 18.2, 8, 3.6, 0.5, '#e6dfd3');
  s += rr(77.6, 22.6, 12.8, 3.6, 0.3) + `<path d="M81.9 22.6V26.2M86.1 22.6V26.2" stroke="${FS}" stroke-width="${fw}"/>`;
  for (const [cx, cy, r0] of [[93.2, 5.8, 1.9], [96.6, 8.6, 1.5]]) {
    s += `<circle cx="${cx}" cy="${cy}" r="${r0}" fill="#d8cbb8" stroke="${FS}" stroke-width="${fw}"/>`;
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.3; s += `<ellipse cx="${(cx + Math.cos(a) * r0 * 0.75).toFixed(2)}" cy="${(cy + Math.sin(a) * r0 * 0.75).toFixed(2)}" rx="${(r0 * 0.62).toFixed(2)}" ry="${(r0 * 0.3).toFixed(2)}" transform="rotate(${(a * 180 / Math.PI).toFixed(0)} ${(cx + Math.cos(a) * r0 * 0.75).toFixed(2)} ${(cy + Math.sin(a) * r0 * 0.75).toFixed(2)})" fill="#9bb889" opacity=".9"/>`; }
  }
  // bedroom: bed with pillows, nightstand
  s += rr(9, 46.5, 14, 21.5, 0.8, '#e6dfd3') + rr(10.2, 47.6, 5.4, 3.2, 0.9, '#f5f2ec') + rr(16.4, 47.6, 5.4, 3.2, 0.9, '#f5f2ec') + rr(9, 53.5, 14, 14.5, 0.8, '#d6cdbf');
  s += rr(3.6, 45, 4.8, 4, 0.4);
  // laundry: washer, dryer (drums), basket
  for (const cx of [38, 50]) s += rr(cx - 3.4, 60.6, 6.8, 6.8, 0.6, '#e9e6e1') + `<circle cx="${cx}" cy="64.2" r="2.3" fill="#f6f5f2" stroke="${FS}" stroke-width="${fw}"/><circle cx="${cx}" cy="64.2" r="1.3" fill="none" stroke="#cfc7bb" stroke-width="0.2"/>`;
  s += `<ellipse cx="56" cy="47" rx="3.6" ry="2.6" fill="#ddcdb3" stroke="${FS}" stroke-width="${fw}"/><path d="M53 46.2H59M52.7 47.6H59.3" stroke="#c4b296" stroke-width="0.2"/>`;
  // entrance: hooks on a shelf by the door, door mat, shoe rack
  s += rr(65.6, 44.2, 7.2, 3.6, 0.4) + [67.3, 69.2, 71.1].map(x => `<circle cx="${x}" cy="44.9" r="0.35" fill="${FS}"/>`).join('');
  s += rr(91.2, 55, 5.6, 6, 0.3, '#ded2bf');
  s += rr(81, 64.6, 10, 3.6, 0.3) + [83, 86, 89].map(x => `<ellipse cx="${x}" cy="66.4" rx="0.7" ry="1.3" fill="#c9bcaa"/>`).join('');
  s += '</g><g class="walls" stroke="#3a3530" stroke-linecap="square" fill="none">';
  // walls with door openings; door leaves and their swing
  const outer = 1.5, inner = 0.9;
  s += `<path d="M100 54V0H0V70H100V62" stroke-width="${outer}"/>`;
  s += `<path d="M38 0V30" stroke-width="${inner}"/>`;
  s += `<path d="M0 30H16M22 30H59M65 30H100" stroke-width="${inner}"/>`;
  s += `<path d="M0 40H4M10 40H44M50 40H72M78 40H100" stroke-width="${inner}"/>`;
  s += `<path d="M32 40V70M62 40V70" stroke-width="${inner}"/>`;
  s += '</g><g class="doors" fill="none" stroke="#8a8178" stroke-width="0.22">';
  const swing = (hx, hy, lx, ly, ax, ay, sweep) => `<line x1="${hx}" y1="${hy}" x2="${lx}" y2="${ly}" stroke-width="0.4" stroke="#6f665d"/><path d="M${ax} ${ay}A${Math.hypot(lx - hx, ly - hy)} ${Math.hypot(lx - hx, ly - hy)} 0 0 ${sweep} ${lx} ${ly}" stroke-dasharray="0.6 0.5"/>`;
  s += swing(16, 30, 16, 24, 22, 30, 0);       // kitchen
  s += swing(59, 30, 59, 24, 65, 30, 0);       // living room
  s += swing(4, 40, 4, 34, 10, 40, 0);         // bedroom (opens into the hall)
  s += swing(50, 40, 50, 46, 44, 40, 0);       // laundry
  s += swing(78, 40, 78, 46, 72, 40, 0);       // entrance
  s += swing(100, 54, 92, 54, 100, 62, 1);     // front door
  s += '</g><g class="labels">';
  for (const id of ROOM_IDS) {
    const r = ROOMS[id], right = id === 'bedroom' || id === 'entrance';
    s += `<text x="${right ? r.x + r.w - 1.8 : r.x + 1.8}" y="${r.y + 3.9}" text-anchor="${right ? 'end' : 'start'}" class="hp-room">${r.label.toUpperCase()}</text>`;
  }
  s += '</g>';
  return s;
}

// ------------------------------------------------------------------ each frame
// hl: {obj, believed} while a line or magnet about obj is pointed at on the board (brushing between the views):
// the thing is ringed where it really is, and where the board puts it is drawn as a dashed ghost
// beliefs (12/06, D3; null when the marks are off): every thing the board has in the wrong place keeps its dashed ghost,
// joined to the thing, all the time; a thing the board has no place for gets a small "?" after its name; one plain line
// under the plan says it in words. Pointing still adds the ring and the words "the board says here".
// Labels are placed each frame so that none covers another, a thing, the robot or Sam: each label tries a few positions
// around what it names, inside its room, and takes the one that overlaps least. Things' names come first, then the
// robot's speech bubble, then the names of places; a place name that fits nowhere is left out (a thing's name never
// shrinks for it). On a small panel the text keeps a minimum size on screen.
const CW = 0.6;                                   // average character width, in em
const ovl = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
function tbox(x, y, txt, fs, anchor) { const w = txt.length * fs * CW, x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2; return { x0: x0 - 0.35, y0: y - fs * 0.78, x1: x0 + w + 0.35, y1: y + fs * 0.22 }; }
const inside = (b, R, m = 0.5) => b.x0 >= R.x + m && b.x1 <= R.x + R.w - m && b.y0 >= R.y + m && b.y1 <= R.y + R.h - m;
function pick(cands, placed, R, own) {           // cands: [{box, ...}]; least overlap with what is placed, inside R
  let best = null, bc = Infinity;
  cands.forEach((c, k) => {
    let cost = k * 0.02 + (R && !inside(c.box, R) ? 1000 : 0);
    for (const q of placed) cost += ovl(c.box, q) * 10;
    if (cost < bc) { bc = cost; best = c; }
  });
  const area = (best.box.x1 - best.box.x0) * (best.box.y1 - best.box.y0);
  best.clean = bc < 1000 && (bc - cands.indexOf(best) * 0.02) / 10 < 0.08 * area;
  return best;
}
let scaleCache = { t: 0, s: 5 };
function pxPerUnit() {                              // how many screen pixels a plan unit is (the panel can be small)
  const now = performance.now();
  if (now - scaleCache.t > 500 && svg) { const r = svg.getBoundingClientRect(); if (r.width) scaleCache = { t: now, s: Math.min(r.width / 105, r.height / 75) }; }
  return scaleCache.s;
}
export function drawHouse(w, hl, beliefs = null) {
  if (CLASSIC) return drawClassic(w);
  const diff = beliefs ? boardVsHouse(w, beliefs) : null;
  setTruth(diff);
  const r = w.robot, here = roomAt(r.x, r.y);
  // vision: the room the robot is in is glimpsed, the circle within SEE of it is seen clearly; from the hall, a room
  // through an open door is glimpsed
  let v = '';
  const glimpse = id => { const R = ROOMS[id]; v += `<rect x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" fill="url(#hp-glimpse)"/>`; };
  if (here !== 'hall') {
    glimpse(here);
    v += `<circle cx="${r.x.toFixed(2)}" cy="${r.y.toFixed(2)}" r="${SEE}" fill="url(#hp-see)" stroke="#d99a00" stroke-width="0.25" stroke-dasharray="0.9 0.7" clip-path="url(#hp-clip-${here})"/>`;
  } else {
    for (const id of ROOM_IDS) { const d = ROOMS[id].door; if (Math.abs(r.x - d[0]) < 4 && Math.abs(r.y - HALL_Y) < 4) glimpse(id); }
  }
  vis.innerHTML = v;
  if (lastPos && Math.hypot(r.x - lastPos[0], r.y - lastPos[1]) > 0.05) heading = Math.atan2(r.y - lastPos[1], r.x - lastPos[0]);
  lastPos = [r.x, r.y];
  const k = pxPerUnit(), FS = { obj: Math.max(2.3, 10.5 / k), spot: Math.max(2.05, 9 / k), say: Math.max(2.1, 10 / k), sam: Math.max(2.1, 10 / k), ghost: Math.max(2, 9 / k) };
  // what labels must not cover: room names, things, the robot, Sam
  const placed = ROOM_IDS.map(id => { const R = ROOMS[id], right = id === 'bedroom' || id === 'entrance'; return tbox(right ? R.x + R.w - 1.8 : R.x + 1.8, R.y + 3.9, R.label.toUpperCase(), 2.4 * 1.12, right ? 'end' : 'start'); });
  const dot = (x, y, rr) => ({ x0: x - rr, y0: y - rr, x1: x + rr, y1: y + rr });
  placed.push(dot(r.x, r.y, 3.2));
  const bySpot = {};
  for (const [obj, spot] of Object.entries(w.objects)) if (spot !== 'robot') (bySpot[spot] = bySpot[spot] || []).push(obj);
  const at = {};
  for (const [spot, objs] of Object.entries(bySpot)) {
    const sp = SPOTS[spot], R = ROOMS[sp.room];
    objs.forEach((obj, i) => {
      const x = Math.max(R.x + 2.4, Math.min(R.x + R.w - 2.4, sp.x - (objs.length - 1) * 3.4 + i * 6.8)), y = sp.y - 0.2;
      at[obj] = [x, y]; placed.push(dot(x, y, 1.7));
    });
  }
  const samOn = w.sam && w.t <= w.sam.until;
  if (samOn) placed.push(dot(w.sam.x, w.sam.y, 2.4));
  // D3: where the board puts a thing, as a point on the plan: on that place (a room alone: the middle of the room, as its
  // magnet on the sketch), moved aside when a thing or another ghost is already there. The things themselves never move for it.
  const taken = Object.values(at).map(p => [p[0], p[1]]);
  const ghostAt = key => {
    const room = key && key[0] === '@' ? key.slice(1) : SPOTS[key] ? SPOTS[key].room : null, R = ROOMS[room];
    if (!R) return null;
    const [gx, gy] = key[0] === '@' ? roomCenter(room) : [SPOTS[key].x, SPOTS[key].y - 0.2];
    for (const dx of [0, 6.8, -6.8, 13.6, -13.6, 20.4, -20.4]) {
      const x = gx + dx; if (x < R.x + 2.4 || x > R.x + R.w - 2.4) continue;
      if (!taken.some(p => Math.hypot(p[0] - x, p[1] - gy) < 4.2)) { taken.push([x, gy]); return [x, gy]; }
    }
    return [gx, gy];
  };
  const realAt = obj => w.objects[obj] === 'robot' ? [r.x, r.y] : at[obj];
  const ghosts = {};                               // obj -> [x, y]: the marks that are always on (names keep clear of them)
  if (diff) for (const obj of diff.wrong) { const g = realAt(obj) ? ghostAt(beliefs[obj]) : null; if (g) { ghosts[obj] = g; placed.push(dot(g[0], g[1], 1.8)); } }
  const unknown = new Set(diff ? diff.unknown : []);
  const canMove = hapi && hapi.canMove();
  let s = '', labels = '', under = '';
  // the robot: a round body with a bumper and two eyes facing where it is going (drawn under the names)
  const deg = (heading * 180 / Math.PI).toFixed(1);
  s += `<g transform="translate(${r.x.toFixed(2)} ${r.y.toFixed(2)})" class="hp-robot"><g transform="rotate(${deg})">` +
       `<circle r="2.7" fill="#2b2f36" filter="url(#hp-shadow)"/><path d="M1.2 -2.4A2.7 2.7 0 0 1 1.2 2.4" fill="none" stroke="#5d6570" stroke-width="0.7"/>` +
       `<circle cx="1.3" cy="-0.85" r="0.48" fill="#9fe3ff"/><circle cx="1.3" cy="0.85" r="0.48" fill="#9fe3ff"/>` +
       `<path d="M3.2 -0.7L4.2 0L3.2 0.7Z" fill="#2b2f36"/></g>` +
       (hl && hl.robot ? `<circle r="4.9" fill="none" stroke="#f2b600" stroke-width="0.9" class="hp-robotring"/>` : '') +     // 12/07 (U2): the robot pointed at (here or on the board)
       (r.carrying ? `<circle cx="2.6" cy="-2.4" r="1.35" fill="${OBJECTS[r.carrying].color}" stroke="#fff" stroke-width="0.4"/>` : '') + '</g>';
  // things' names
  for (const obj of Object.keys(at)) {
    const [x, y] = at[obj], O = OBJECTS[obj], f = FS.obj * (hl && hl.obj === obj ? 1.1 : 1), R = ROOMS[roomAt(x, y)] || ROOMS.hall;
    const q = unknown.has(obj);                    // D3: the board has no place for this thing: its "?" after the name, in the board's hand
    const g = hl && hl.obj === obj ? 2.3 : 0;      // 12/06: pointed at on the board: its name keeps clear of the ring drawn round it
    const c = pick([[x, y - 2.1 - g, 'middle'], [x, y + 1.9 + g + f * 0.78, 'middle'], [x + 2.1 + g, y + f * 0.3, 'start'], [x - 2.1 - g, y + f * 0.3, 'end']]
                   .concat(g ? [] : [[x + 1.4, y - 1.9, 'start'], [x - 1.4, y - 1.9, 'end'], [x + 1.4, y + 1.6 + f * 0.78, 'start'], [x - 1.4, y + 1.6 + f * 0.78, 'end']])
                   .map(([tx, ty, an]) => ({ tx, ty, an, box: tbox(tx, ty, O.label + (q ? ' ??' : ''), f, an) })), placed, R);
    placed.push(c.box);
    s += `<g data-obj="${obj}" class="hp-obj${hl && hl.obj === obj ? ' hl' : ''}${q ? ' unknown' : ''}" style="cursor:${canMove ? 'grab' : 'default'}">` +
         `<circle cx="${x}" cy="${y}" r="2.6" fill="transparent"/>` +
         `<circle cx="${x}" cy="${y}" r="1.45" fill="${O.color}" stroke="#fff" stroke-width="0.45" filter="url(#hp-shadow)"/>` +
         `<text x="${c.tx.toFixed(2)}" y="${c.ty.toFixed(2)}" text-anchor="${c.an}" class="hp-objlabel" fill="${O.color}" style="font-size:${f.toFixed(2)}px">${O.label}${q ? '<tspan class="hp-q" dx="0.7">?</tspan>' : ''}</text></g>`;
  }
  if (samOn) {                                     // Sam, at the place where something was just moved
    const c = pick([[w.sam.x + 2.7, w.sam.y + 0.8, 'start'], [w.sam.x - 2.7, w.sam.y + 0.8, 'end'], [w.sam.x, w.sam.y - 2.8, 'middle'], [w.sam.x, w.sam.y + 4.4, 'middle']]
                   .map(([tx, ty, an]) => ({ tx, ty, an, box: tbox(tx, ty, 'Sam', FS.sam, an) })), placed, null);
    placed.push(c.box);
    s += `<g class="hp-sam"><circle cx="${w.sam.x}" cy="${w.sam.y}" r="2.1" fill="#ef6c00" stroke="#fff" stroke-width="0.4" filter="url(#hp-shadow)"/><circle cx="${w.sam.x}" cy="${w.sam.y - 0.5}" r="0.75" fill="#fff" opacity=".85"/><text x="${c.tx}" y="${c.ty}" text-anchor="${c.an}" class="hp-samlabel" style="font-size:${FS.sam.toFixed(2)}px">Sam</text></g>`;
  }
  if (w.plants.wateredByRobot && w.plants.wateredBySam) { const b = tbox(89.5, 16, 'overwatered', 1.9, 'middle'); placed.push(b); s += `<text x="89.5" y="16" text-anchor="middle" class="hp-warn">overwatered</text>`; }
  if (hdrag) s += `<circle cx="${hdrag.at[0]}" cy="${hdrag.at[1]}" r="1.7" fill="${OBJECTS[hdrag.obj].color}" opacity=".7" stroke="#ef6c00" stroke-width="0.4" stroke-dasharray="0.8 0.6"/>`;
  // where the board puts a thing: a dashed ring there, joined to the thing by a dashed line (the line goes under the things)
  const drawGhost = (obj, g) => {
    const O = OBJECTS[obj], real = realAt(obj);
    under += `<line class="hp-link" x1="${g[0]}" y1="${g[1]}" x2="${real[0].toFixed(2)}" y2="${real[1].toFixed(2)}" stroke="${O.color}" stroke-width="0.45" stroke-dasharray="1.1 0.8" opacity=".85"/>`;
    s += `<circle class="hp-ghostdot" data-ghost="${obj}" cx="${g[0]}" cy="${g[1]}" r="1.6" fill="#fff" fill-opacity=".75" stroke="${O.color}" stroke-width="0.5" stroke-dasharray="0.8 0.5"/>`;
  };
  for (const [obj, g] of Object.entries(ghosts)) drawGhost(obj, g);
  // brushing: the thing pointed at on the board is ringed where it really is; where the board puts it (if that is somewhere
  // else) gets its ghost, if it has none yet, and the words "the board says here"
  if (hl && hl.obj) {
    const O = OBJECTS[hl.obj], real = realAt(hl.obj);
    if (real) s += `<circle cx="${real[0]}" cy="${real[1]}" r="3.6" fill="none" stroke="#f2b600" stroke-width="0.9" class="hp-ring"/>`;
    let g = ghosts[hl.obj] || null;
    if (!g && real && disagrees(hl.believed, w.objects[hl.obj])) {
      g = ghostAt(hl.believed);
      if (g) { drawGhost(hl.obj, g); placed.push(dot(g[0], g[1], 1.8)); }
    }
    if (g) {
      const key = ghosts[hl.obj] ? beliefs[hl.obj] : hl.believed, t = key[0] === '@' ? 'the board says in this room' : 'the board says here';
      const c = pick([[g[0], g[1] - 2.6, 'middle'], [g[0], g[1] + 2.4 + FS.ghost * 0.78, 'middle'], [g[0] + 2.4, g[1] + 0.7, 'start'], [g[0] - 2.4, g[1] + 0.7, 'end']]
                   .map(([tx, ty, an]) => ({ tx, ty, an, box: tbox(tx, ty, t, FS.ghost, an) })), placed, ROOMS[roomAt(g[0], g[1])] || null);
      placed.push(c.box);
      s += `<text x="${c.tx}" y="${c.ty}" text-anchor="${c.an}" class="hp-ghost" fill="${O.color}" style="font-size:${FS.ghost.toFixed(2)}px">${t}</text>`;
    }
  }
  // the speech bubble: above, below, right or left of the robot, wherever it covers fewest names
  if (r.say) {
    const f = FS.say, tw = r.say.length * f * CW + 2.6, th = f * 1.9, g = 4.2;
    const c = pick([['up', r.x - tw / 2, r.y - g - th], ['down', r.x - tw / 2, r.y + g], ['right', r.x + g, r.y - th / 2], ['left', r.x - g - tw, r.y - th / 2]]
                   .map(([side, bx, by]) => { bx = Math.max(0.3, Math.min(99.7 - tw, bx)); by = Math.max(0.3, Math.min(69.7 - th, by)); return { side, bx, by, box: { x0: bx, y0: by, x1: bx + tw, y1: by + th } }; }), placed, null);
    placed.push(c.box);
    const { bx, by, side } = c, tail = side === 'up' ? `M${r.x - 0.9} ${by + th - 0.1}L${r.x} ${by + th + 1.4}L${r.x + 0.9} ${by + th - 0.1}Z` : side === 'down' ? `M${r.x - 0.9} ${by + 0.1}L${r.x} ${by - 1.4}L${r.x + 0.9} ${by + 0.1}Z`
               : side === 'right' ? `M${bx + 0.1} ${r.y - 0.9}L${bx - 1.4} ${r.y}L${bx + 0.1} ${r.y + 0.9}Z` : `M${bx + tw - 0.1} ${r.y - 0.9}L${bx + tw + 1.4} ${r.y}L${bx + tw - 0.1} ${r.y + 0.9}Z`;
    s += `<g class="hp-say"><rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${tw.toFixed(2)}" height="${th.toFixed(2)}" rx="1" fill="#fff" stroke="#2b2f36" stroke-width="0.25" filter="url(#hp-shadow)"/>` +
         `<path d="${tail}" fill="#fff" stroke="#2b2f36" stroke-width="0.25"/><rect x="${(side === 'up' || side === 'down' ? r.x - 1 : side === 'right' ? bx + 0.05 : bx + tw - 0.35).toFixed(2)}" y="${(side === 'up' ? by + th - 0.35 : side === 'down' ? by + 0.05 : r.y - 1).toFixed(2)}" width="${side === 'up' || side === 'down' ? 2 : 0.3}" height="${side === 'up' || side === 'down' ? 0.3 : 2}" fill="#fff"/>` +
         `<text x="${(bx + tw / 2).toFixed(2)}" y="${(by + th * 0.66).toFixed(2)}" text-anchor="middle" class="hp-saytext" style="font-size:${f.toFixed(2)}px">${r.say}</text></g>`;
  }
  // places' names, last: each where it was drawn to go, or just above or below its furniture; left out if it fits nowhere
  for (const [key, sp] of Object.entries(SPOTS)) {
    const [x0, y0, a0] = SPOT_LABEL[key] || [sp.x, sp.y + 4, 'middle'], f = FS.spot, R = ROOMS[sp.room];
    const c = pick([[x0, y0, a0], [sp.x, sp.y + 3.6 + f * 0.5, 'middle'], [sp.x, sp.y - 2.9, 'middle'], [sp.x + 3.6, sp.y + f * 0.3, 'start'], [sp.x - 3.6, sp.y + f * 0.3, 'end']]
                   .map(([tx, ty, an]) => ({ tx, ty, an, box: tbox(tx, ty, sp.label, f, an) })), placed, R);
    if (!c.clean) continue;
    placed.push(c.box);
    labels += `<text x="${c.tx.toFixed(2)}" y="${c.ty.toFixed(2)}" text-anchor="${c.an}" class="hp-spot" style="font-size:${f.toFixed(2)}px">${sp.label}</text>`;
  }
  dyn.innerHTML = labels + under + s;
}

function drawClassic(w) {
  const here = roomAt(w.robot.x, w.robot.y);
  for (const [id, el] of Object.entries(roomRects)) el.setAttribute('fill', id === here ? '#fff7dc' : (id === 'hall' ? '#ece8e1' : '#efebe4'));
  let s = '';
  const bySpot = {};
  for (const [obj, spot] of Object.entries(w.objects)) if (spot !== 'robot') (bySpot[spot] = bySpot[spot] || []).push(obj);
  for (const [spot, objs] of Object.entries(bySpot)) {
    const sp = SPOTS[spot];
    objs.forEach((obj, k) => {
      const x = sp.x - (objs.length - 1) * 3.6 + k * 7.2, y = sp.y - 0.2;
      s += `<circle data-obj="${obj}" cx="${x}" cy="${y}" r="1.35" fill="${OBJECTS[obj].color}" stroke="#fff" stroke-width="0.35" style="cursor:${hapi && hapi.canMove() ? 'grab' : 'default'}"/>`;
      s += `<text x="${x}" y="${y - 2 - (k % 2) * 2.3}" font-size="2.1" font-weight="600" text-anchor="middle" fill="${OBJECTS[obj].color}" stroke="#fff" stroke-width="0.8" paint-order="stroke">${OBJECTS[obj].label}</text>`;
    });
  }
  if (w.plants.wateredByRobot && w.plants.wateredBySam)
    s += `<text x="94" y="12.6" font-size="2" text-anchor="middle" fill="#c62828" font-weight="600">overwatered</text>`;
  if (w.sam && w.t <= w.sam.until) {
    s += `<circle cx="${w.sam.x}" cy="${w.sam.y}" r="1.9" fill="#ef6c00"/><text x="${w.sam.x}" y="${w.sam.y + 4.2}" font-size="2.2" text-anchor="middle" fill="#ef6c00" font-weight="600">Sam</text>`;
  }
  if (hdrag) s += `<circle cx="${hdrag.at[0]}" cy="${hdrag.at[1]}" r="1.6" fill="${OBJECTS[hdrag.obj].color}" opacity=".7" stroke="#ef6c00" stroke-width="0.4" stroke-dasharray="0.8 0.6"/>`;
  const r = w.robot;
  s += `<circle cx="${r.x}" cy="${r.y}" r="2.5" fill="#2b2f36"/><circle cx="${r.x - 0.8}" cy="${r.y - 0.5}" r="0.45" fill="#9fe3ff"/><circle cx="${r.x + 0.8}" cy="${r.y - 0.5}" r="0.45" fill="#9fe3ff"/>`;
  if (r.carrying) s += `<circle cx="${r.x + 2.4}" cy="${r.y - 2.2}" r="1.3" fill="${OBJECTS[r.carrying].color}" stroke="#fff" stroke-width="0.35"/>`;
  if (r.say) {
    const tw = Math.min(46, r.say.length * 1.05 + 3), bx = Math.max(0, Math.min(100 - tw, r.x - tw / 2)), by = r.y - 9.5;
    s += `<rect x="${bx}" y="${by}" width="${tw}" height="5" rx="1.6" fill="#fff" stroke="#2b2f36" stroke-width="0.3"/><text x="${bx + tw / 2}" y="${by + 3.3}" font-size="2.1" text-anchor="middle" fill="#2b2f36">${r.say}</text>`;
  }
  dyn.innerHTML = s;
}
