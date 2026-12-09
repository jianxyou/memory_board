// Wires the house, the robot, the board (B, C) or the chat (A), the clock, the scripted morning and the log.
// URL options: ?cond=A|B|C  &morning=1|2|3  &speed=1  &autopilot=1  &offline=1 (no language model)  &start=1
import { T0, T_END, fmt, makeWorld, SPOTS, ROOMS, OBJECTS, ROOM_IDS, isAre, themIt } from './world.js';
import { makeMemory, addOrder, get, locOf, lineText, summary, conf, resetIds, trace, doubtAt, setAskBelow, ASK_BELOW, roomSpot, roomOnly, hasWord, magValue } from './memory.js';
import { MORNINGS } from './scenarios.js';
import { makeAgent, tick, departTime, AGENT, forecast } from './agent.js';
import { initHouse, drawHouse, setRobotNow } from './house.js';
import { robotNow } from './robotnow.js';      // 12/07 (U2): the "Robot now" line
import * as board from './board.js';
import * as chat from './chat.js';
import { session, setLogging, newSession, log as logEv, parseWrite, parseWriteRules, stickyFor, stickyRules, parseChat, parseChatRules, stats, wordEffect, readHandwriting } from './llm.js';
import { readingOf } from './ink.js';
import { initMagnets } from './magnets.js';     // 12/06 (Part B): magnets as AI instruments; the API is documented at the top of magnets.js
import { initOffers } from './offers.js';       // 12/07 (stage 3, T2): the robot offers a magnet

const Q = new URLSearchParams(location.search);
const OFFLINE = Q.has('offline') || Q.has('batch');
const BATCH = Q.has('batch');                  // simulated-user runs (simuser.js): no drawing, no log files
if (Q.get('ask')) setAskBelow(+Q.get('ask'));
if (Q.get('wait')) AGENT.wait = +Q.get('wait');
if (Q.get('waiton')) AGENT.waitOn = Q.get('waiton');
if (Q.get('nosam') === '1') { AGENT.askMissing = true; AGENT.park = true; }      // 12/08: ?nosam=1 (the demo): nobody but you is named: no Sam mark in the house, no "ask Sam" offer, and the robot asks you where a thing is when it is not where the board says
if (Q.get('swap') === '0') AGENT.swap = false;    // 12/07 (L2): the robot's old order of to-dos (greedy), for comparisons
if (BATCH) setLogging(false);
const REAL_SEC_PER_MIN = 3;                    // at 1x one sim minute takes three seconds
// two devices (12/02): view=board (a tablet: the board, and the robot runs here) and view=world (a laptop: the house and
// the phone, following the board through the server); no view: everything on one screen, as before
const VIEW = ['board', 'world'].includes(Q.get('view')) ? Q.get('view') : null;
const CHAN = (Q.get('chan') || 'live').replace(/[^\w-]/g, '').slice(0, 32) || 'live';

// the scripted morning (scenarios.js): the same for everyone who gets that morning
function buildScript(M) {
  const st = M.orders[M.stale.order];
  return [
    [M.moved.t, w => samMoves(w, M.moved.obj, M.moved.to), 'Sam', M.moved.text, 'moved'],
    [M.background.t, w => samMoves(w, M.background.obj, M.background.to), null, null, 'background'],
    [M.stale.t, w => { if (st.verb === 'water') w.plants.wateredBySam = true; }, 'Sam', M.stale.text, 'stale'],
    [M.deadline.t, null, 'todo', M.deadline.text, 'deadline'],
    [M.resched.t, null, M.resched.who || 'Sam', M.resched.text, 'resched'],
    // messages that need nothing from the robot, early and late, so that not every message means a correction
    ...(M.fillers || []).map(([t, who, text]) => [t, null, who, text, 'filler']),
  ].sort((a, b) => a[0] - b[0]);
}
function samMoves(w, obj, to) {
  const s = SPOTS[to];
  w.objects[obj] = to; if (Q.get('nosam') !== '1') w.sam = { x: s.x + 3, y: s.y + 3, until: w.t + 1.5 };      // 12/08: ?nosam=1 (the demo): no "Sam" mark where a thing was moved
}

let S;                                         // the whole state of one session
function fresh(cond, morning) {
  newSession(cond);
  const M = MORNINGS[morning] || MORNINGS[1];
  if (!MORNINGS[morning]) morning = 1;
  S = { cond, morningId: morning, morning: M, script: buildScript(M), w: makeWorld(M), mem: null, agent: makeAgent(cond, M.idle), running: false,
        speed: +(Q.get('speed') || 1), scriptAt: 0, stickies: [], nextSticky: 1, lastAsk: null, sayUntil: 0, ended: false,
        autopilot: S ? S.autopilot : Q.has('autopilot'), auto: [], counts: {}, undo: [], asks: [], notifs: [],
        robotEv: {} };                         // 12/07 (U2): the robot's last event of each kind, with its time (for the "Robot now" line)
  resetIds();
  S.mem = makeMemory(T0, M);
  board.reset();
  document.querySelectorAll('[data-morning]').forEach(b => b.classList.toggle('on', +b.dataset.morning === morning));
  document.body.className = 'cond-' + cond + (Q.has('noanim') ? ' noanim' : '') + (Q.has('study') ? ' study' : '') + (VIEW ? ' view-' + VIEW : '') +
    (document.body.classList.contains('touch') || Q.get('touch') === '1' ? ' touch' : '') +
    (noPhone(morning) ? ' nophone' : '') + (morning === 0 ? ' freeplay' : '');      // 12/06 (Part A, A6): free play has no phone
  document.querySelectorAll('[data-cond]').forEach(b => b.classList.toggle('on', b.dataset.cond === cond));
  document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === S.speed));
  document.getElementById('notifs').innerHTML = '';
  document.getElementById('summary').style.display = 'none';
  document.getElementById('play').textContent = 'Start';
  document.getElementById('session').textContent = 'session ' + session.id + (OFFLINE ? ' (offline)' : '');
  const dl = document.getElementById('dayline'); if (dl) dl.textContent = 'Saturday \u00b7 ' + (morning === 0 ? (Q.has('study') ? 'practice morning' : 'free play') : 'morning ' + morning);
  chat.clearChat();
  if (cond === 'A') chat.memoryDump(S.mem, T0, lineText);
  S.auto = autopilotPlan(cond);
  logEv('session_start', { sim: T0, morning, autopilot: S.autopilot, offline: OFFLINE, speed: S.speed, pid: window.__pidOverride || Q.get('pid') || null,
                           ask: ASK_BELOW, wait: AGENT.wait, study: Q.has('study') });
  if (!Q.has('start') && !Q.has('selftest') && !Q.has('nobrief') && !BATCH) brief();
  draw();
}

// what a participant reads before a morning starts
const HOW = {
  A: 'Talk to the robot in the chat on the left: it tells you what it remembers and what it is doing, and you can type to change that. You can also ask it what it remembers, or where something is.',
  B: 'The board on the left is the robot\u2019s memory. It acts on what the board says. Keep the board right with the tools in the tray.',
  C: 'The board on the left is the robot\u2019s memory. It acts on what the board says. Keep the board right with the tools in the tray; when the robot doubts a line it is about to act on, it sticks a note on it.',
};
// 12/06 (Part A, A6): free play (morning=0) has no phone panel (nothing is scripted, so no messages); phone=1 shows it and
// phone=0 hides it in any morning (the scripted events themselves do not change)
function noPhone(morning) { return Q.get('phone') === '0' || (Q.get('phone') !== '1' && morning === 0); }
function brief() {
  const phoneLine = !noPhone(S.morningId) ? 'Messages from Sam and reminders arrive on your phone, bottom right.'
                  : houseApi.canMove() ? 'Nothing is scripted: you can move a thing in the house by dragging it, as Sam would; the robot is not told.'
                  : 'Nothing is scripted this morning.';
  document.getElementById('summarycard').innerHTML = `<h2>${S.morningId === 0 ? (Q.has('study') ? 'Practice' : 'Free play') : 'Morning ' + S.morningId}</h2>
    <div class="sub">9:45, Saturday. You share this home with Sam. Your home robot (the dark dot in the house) carries things between rooms and does chores at set times.</div>
    <p style="font-size:14px;line-height:1.45">${HOW[S.cond]}</p>
    <p style="font-size:14px;line-height:1.45">${phoneLine} The robot only sees the room it is in; you see the whole house.${Q.has('study') && S.morningId !== 0 ? ' While the morning runs, keep solving the sums on the other screen.' : ''} Press Start when you are ready.</p>
    <button id="briefstart">Start</button>`;
  document.getElementById('summary').style.display = 'flex';
  document.getElementById('briefstart').onclick = () => { document.getElementById('summary').style.display = 'none'; document.getElementById('play').click(); };
}

function count(k) { S.counts[k] = (S.counts[k] || 0) + 1; }
function ev(type, data = {}) { logEv(type, Object.assign({ sim: S ? Math.round(S.w.t * 100) / 100 : null }, data)); }

// ------------------------------------------------------------------ what the board and the chat can do to the memory
const actions = {
  entry: id => get(S.mem, id),
  activeTask: () => Q.has('study') || Q.has('pid') ? null : S.agent.task,      // 12/07 (SPEC decision 5): the mark on the to-do in progress is off under study=1
  robotNow: () => S ? S.rn || null : null,       // 12/07 (U2): what the "Robot now" line says, with the to-do and the where line it relies on
  redraw: () => { if (S) draw(); },
  now: () => S ? S.w.t : T0,
  log: (type, d) => ev(type, d),
  offline: OFFLINE,                              // 12/07 (stage 3, T1): the paper slip asks the model only when online
  // opts (12/02, handwriting): parsed (the model already read and interpreted the ink), ink (the strokes the line keeps),
  // reading ({read, alts, by}: what the robot read, shown beside the ink, with other readings for one-tap correction)
  async write(text, red, atTime = null, opts = {}) {
    count('write'); ev('write', { text, red, atTime, via: opts.ink ? (opts.parsed ? 'ink' : 'ink-typed') : 'typed' }); S.counts.write_chars = (S.counts.write_chars || 0) + (opts.ink && opts.parsed ? 0 : text.length);
    const S0 = S;
    const p = opts.parsed || (OFFLINE ? Object.assign(parseWriteRules(text, S.w.t), { by: 'rules' }) : await parseWrite(text, S.w.t));
    if (S !== S0) return false;                  // the morning was reset while the model was reading: drop the answer
    ev('write_parsed', { text, parsed: p });
    const reading = opts.ink ? Object.assign({ read: text, alts: [], by: p.by }, opts.reading || {}) : null;
    if (p.type === 'order') {
      const verb = p.verb || 'bring';
      const due = p.due ?? (atTime != null && atTime > S.w.t ? atTime : Math.ceil(S.w.t + 2));
      const e = addOrder(S.mem, { verb, obj: p.obj || null, to: p.to, due, text: shortText(p.text || text), source: 'user', red, pinned: red, toldAt: S.w.t, by: p.byTime ?? /\bby\b|before|latest/i.test(text) });
      if (verb === 'look') e.due = S.w.t;
      if (opts.ink) { e.ink = opts.ink; e.reading = reading; }
      remember('write', e.id, null, true);
      board.say((opts.ink ? 'Read as: ' + readingOf(e) + '. Tap the reading to correct it; ' : 'Written: "' + e.text + '" at ' + fmt(e.due) + '. ') + 'Ctrl+Z takes it back.');
      return e.id;
    }
    if (p.type === 'location') {
      const l = locOf(S.mem, p.obj), b = l && snap(l); setLoc(p.obj, p.spot, 1);
      if (l && opts.ink) { l.ink = Object.assign({ spot: p.spot }, opts.ink); l.reading = reading; board.say('Read as: ' + readingOf(l) + '. Tap the reading to correct it; Ctrl+Z takes it back.'); }
      if (l) { remember('write', l.id, b); OFF.fixed(l.id, 'wrote a new place'); }      // 12/07 (stage 3, T2 S2): a fix of a where line
      return l ? l.id : true;
    }
    return false;
  },
  // the handwriting reader: the hosted model (one call), a stub in the tests (window.__inkStub), nothing offline
  async readInk(png) {
    if (window.__inkStub) return window.__inkStub(png, S.w.t);
    if (OFFLINE) return null;
    const S0 = S, t0 = performance.now();
    const r = await readHandwriting(png, S.w.t);
    if (S !== S0) return null;
    ev('ink_read', { ms: Math.round(performance.now() - t0), read: r && r.read, alts: r && r.alts, parsed: r && r.parsed, png_kb: Math.round(png.length * 0.75 / 1024) });
    return r;
  },
  // other readings of a handwritten (or shown) line, for one-tap correction: the model's other readings of the strokes,
  // then the other places in the same room; for a to-do shown on the sketch, also "no, it is there now" (a place, not a task)
  alternatives(id, reading) {
    const e = id ? get(S.mem, id) : null, out = [], seen = new Set();
    const key = p => JSON.stringify([p.type, p.verb || null, p.obj || null, p.to || p.spot || null, p.type === 'order' ? (p.due ?? null) : null, p.type === 'order' ? !!p.byTime : null]);
    if (e) seen.add(key(e.kind === 'loc' ? { type: 'location', obj: e.obj, spot: e.spot } : { type: 'order', verb: e.verb, obj: e.obj, to: e.to, due: e.due, byTime: !!e.by }));
    const push = (read, p, label) => { if (!p || p.type === 'none') return; const k = key(p); if (seen.has(k)) return; seen.add(k); out.push({ read, parsed: p, label: label || readingOf(p) }); };
    const rd = reading || (e && e.reading) || {};
    if (e && e.kind === 'order' && e.shown && e.obj) push(null, { type: 'location', obj: e.obj, spot: e.to }, 'no: the ' + OBJECTS[e.obj].label + ' ' + isAre(e.obj) + ' on the ' + SPOTS[e.to].label + ' now');
    for (const a of rd.alts || []) push(a, Object.assign(parseWriteRules(a, S.w.t), { by: 'rules', byTime: /\bby\b|before|latest/i.test(a) }));
    // by or at: the same note read the other way (the robot goes early, or waits until that time)
    if (e && e.kind === 'order' && e.due != null && !e.asap && e.verb === 'bring') push(null, { type: 'order', verb: e.verb, obj: e.obj, to: e.to, due: e.due, byTime: !e.by });
    if (e && e.kind === 'order' && e.verb === 'bring' && e.to)
      for (const k of Object.keys(SPOTS)) if (k !== e.to && k !== 'living.plants' && SPOTS[k].room === SPOTS[e.to].room) push(null, { type: 'order', verb: 'bring', obj: e.obj, to: k, due: e.due, byTime: !!e.by });
    if (e && e.kind === 'loc' && e.spot && SPOTS[e.spot])
      for (const k of Object.keys(SPOTS)) if (k !== e.spot && k !== 'living.plants' && SPOTS[k].room === SPOTS[e.spot].room) push(null, { type: 'location', obj: e.obj, spot: k });
    return out.slice(0, 3);
  },
  // one tap on another reading (or a typed one): the line changes to it, keeping the ink; undoable
  async correct(id, choice) {
    const e = get(S.mem, id); if (!e) return false;
    let p = choice.parsed;
    if (!p) { const S0 = S; p = OFFLINE ? Object.assign(parseWriteRules(choice.read, S.w.t), { by: 'rules' }) : await parseWrite(choice.read, S.w.t); if (S !== S0) return false; }
    if (!p || p.type === 'none') { board.say('The robot could not read "' + (choice.read || '') + '" as a task or a place; nothing changed.'); return false; }
    count('correct'); ev('correct', { id, read: choice.read, parsed: p });
    const b = snap(e), rd = Object.assign({}, e.reading || {}, { read: choice.read || (e.reading && e.reading.read) || null, by: 'you' });
    if (e.kind === 'order' && p.type === 'order') {
      e.verb = p.verb || 'bring'; e.obj = p.obj || null; e.to = p.to; if (p.due != null) e.due = p.due; e.toldAt = S.w.t;
      if (choice.read) { e.text = shortText(choice.read); e.by = /\bby\b|before|latest/i.test(choice.read); }
      if (p.byTime != null) e.by = !!p.byTime;
      else if (e.verb === 'bring' && e.obj) e.text = OBJECTS[e.obj].label + ' to the ' + SPOTS[e.to].label;
      if (e.reading) e.reading = rd;
      remember('correct', id, b); board.say('Corrected: ' + readingOf(e) + '. Ctrl+Z takes it back.');
      return id;
    }
    if (e.kind === 'loc' && p.type === 'location' && p.obj === e.obj) {
      setLoc(p.obj, p.spot, 1); if (e.ink) e.ink = Object.assign({}, e.ink, { spot: p.spot }); if (e.reading) e.reading = rd;
      remember('correct', id, b); board.say('Corrected: ' + readingOf(e) + '. Ctrl+Z takes it back.');
      return id;
    }
    // a different kind of line (a task read as a place, or a shown task that was meant as a fact): the old line goes
    // without a smudge, and the new one keeps the ink
    if (e.kind === 'order') { e.erased = true; e.undone = true; remember('correct', id, b); resolveStickiesFor(id); }
    return actions.write(choice.read || readingOf(p), e.red, null, { parsed: p, ink: e.ink, reading: e.ink ? rd : null });
  },
  // demonstration (12/02): with a marker, drag a thing's magnet on the sketch to where it should go. The robot infers a
  // to-do ("bring the keys to the front door", now) that names the thing, not the place it was dragged from, so it
  // fetches the keys wherever they turn out to be; the inference is shown on the line and can be corrected or undone
  demonstrate(obj, spot) {
    const l = locOf(S.mem, obj), name = OBJECTS[obj].label;
    if (l && l.spot === spot) { board.say('The board already says the ' + name + ' ' + isAre(obj) + ' on the ' + SPOTS[spot].label + '.'); return null; }
    count('demonstrate');
    const from = l && l.spot && l.spot !== 'robot' ? l.spot : null;
    const e = addOrder(S.mem, { verb: 'bring', obj, to: spot, due: Math.ceil(S.w.t + 2), text: name + ' to the ' + SPOTS[spot].label, source: 'user', toldAt: S.w.t,
                                shown: { from }, asap: true, reading: { read: null, alts: [], by: 'shown' } });
    ev('demonstrate', { id: e.id, obj, spot, from });
    remember('demonstrate', e.id, null, true);
    board.say('Shown: the robot will bring the ' + name + ' to the ' + SPOTS[spot].label + ', from wherever ' + (OBJECTS[obj].plural ? 'they are' : 'it is') + '. Drag the line to give it a time; Ctrl+Z takes it back.');
    return e.id;
  },
  strike(id, quiet) {
    const e = get(S.mem, id); if (!e) return;
    if (e.kind === 'order' && (e.cancelled || e.done)) {    // crossing out is idempotent (it used to toggle, and a second swipe silently undid it)
      ev('strike_noop', { id, why: e.done ? 'done' : 'already crossed out' });
      if (!quiet) board.say(e.done ? 'That task is already done.' : 'Already crossed out. Tap it with the hand to put it back on, or Ctrl+Z.');
      return;
    }
    if (e.kind === 'loc' && (!e.spot || e.spot === 'robot')) {
      ev('strike_noop', { id, why: e.spot === 'robot' ? 'robot carries it' : 'place unknown' });
      if (!quiet) board.say(e.spot === 'robot' ? 'The robot is carrying the ' + OBJECTS[e.obj].label + '; it knows where ' + (OBJECTS[e.obj].plural ? 'they are' : 'it is') + '.' : 'The robot already does not know where the ' + OBJECTS[e.obj].label + ' ' + (OBJECTS[e.obj].plural ? 'are' : 'is') + '.');
      return;
    }
    count('strike'); ev('strike', { id, kind: e.kind, via: quiet ? 'note' : 'board' });
    const b = snap(e);
    if (e.kind === 'order') { if (!e.done) e.cancelled = true; }
    else if (e.spot && e.spot !== 'robot') { trace(e, S.w.t, 'you'); e.notAt = [...new Set([...(e.notAt || []), e.spot])]; e.spot = null; e.seenAt = S.w.t; e.source = 'user'; }
    if (!quiet) remember('strike', id, b);
    if (!quiet) board.say((e.kind === 'order' ? 'Crossed out: the robot will not do "' + e.text + '".' : 'Crossed out: the ' + OBJECTS[e.obj].label + ' are not there.') + ' Ctrl+Z takes it back.');
    resolveStickiesFor(id);
  },
  // group: one rub of the eraser over several lines is one undo step
  erase(id, group) {
    const e = get(S.mem, id); if (!e) return;
    count('erase'); ev('erase', { id, kind: e.kind });
    const b = snap(e);
    e.erased = true;
    remember('erase', id, b, false, group ? { group } : null);
    // a rubbed-out where line is forgotten for real: the robot searches for the thing when it needs it (agent.js knownSpot)
    board.say((e.kind === 'loc' ? 'Rubbed out: the robot no longer knows where the ' + OBJECTS[e.obj].label + ' ' + isAre(e.obj) + '; it will look for ' + themIt(e.obj) + ' when it needs ' + themIt(e.obj) + '.'
                                : 'Rubbed out: the robot has forgotten it.') + ' Tap the smudge with the hand to write it back, or Ctrl+Z.');
    resolveStickiesFor(id);
  },
  restore(id) {                                  // tracing over a smudge with the hand: the erased line comes back
    const e = get(S.mem, id); if (!e || !e.erased || e.undone) return false;
    const b = snap(e);
    e.erased = false; count('restore'); ev('restore', { id, kind: e.kind });
    remember('restore', id, b);
    board.say('Written back from the smudge.');
    return true;
  },
  wipe(id) { count('wipe'); ev('wipe', { id }); const e = get(S.mem, id); if (e) e.wiped = true; },   // rubbing the smudge itself: gone for good
  undo() { return undo(); },
  // the robot's plan for the next half hour, from its memory (with a hypothetical edit while one is being dragged); cached
  forecast(edit, minutes = 30) {                 // 12/06 (D4): minutes, for the time preview (the now magnet can be dragged to 11:00)
    const key = JSON.stringify([edit, minutes, Math.floor(S.w.t * 2), S.agent.task, S.mem.entries.map(e => [e.id, e.spot, e.due, e.cancelled, e.done, e.erased, e.failed, e.source, e.pinned, (e.words || []).map(w => w.effect).join(), e.released, e.by]),
                                Object.keys(S.agent.otherOpen || {}).join()]);     // 12/06: a magnet's reading (not only how many), Sam's open answers
    if (S.fcKey !== key) { S.fcKey = key; S.fc = forecast(S.agent, S.w, S.mem, minutes, edit); }
    return S.fc;
  },
  hasNote(id) { return !!S && S.stickies.some(s => s.anchor === id); },
  doubtedAt(t) {                                 // the lines the robot would doubt at time t if nothing changes (scrubbing the now mark)
    return S.mem.entries.filter(e => !e.erased && !(e.kind === 'order' && (e.done || e.cancelled)) && conf(e, t) < ASK_BELOW)
      .map(e => e.kind === 'loc' ? OBJECTS[e.obj].label : '"' + e.text + '"');
  },
  info(id, due) {                                // feedforward for the hover hint and for dragging a to-do
    const e = get(S.mem, id); if (!e) return null;
    return { doubtAt: doubtAt(e), conf: conf(e, S.w.t), departAt: e.kind === 'order' ? departTime(S.w, S.mem, e, due ?? e.due) : null, cond: S.cond, threshold: ASK_BELOW };
  },
  pin(id) { const e = get(S.mem, id); if (!e) return; const b = snap(e); e.pinned = !e.pinned; count('pin'); ev('pin', { id, on: e.pinned }); remember('pin', id, b); resolveStickiesFor(id); },
  // 12/07 (Part M): an edit outside the memory (a magnet added to or taken off the tray) as one undo step, with its way back
  // (Stage E) join: the way back goes with the last undo step instead (an accepted offer: stuck on its line and added to the
  // tray in one step)
  undoable(kind, fn, join) {
    const top = S.undo[S.undo.length - 1];
    if (join && top) { (top.also = top.also || []).push(fn); return; }
    S.undo.push({ kind, fn, at: performance.now() }); if (S.undo.length > 40) S.undo.shift();
  },
  async word(id, text) {                       // a magnet with words on it: on, or off again if it is already there
    const e = get(S.mem, id); if (!e) return null;
    e.words = e.words || [];
    const had = e.words.findIndex(w => w.text === text);
    // 12/06 (magnets.js): words that hold a person, a room or a time ("ask Sam", "until 10:30") are read by the magnets' engine,
    // and taken off by it (which takes their effect back); the plain words below work as before
    if (had >= 0 && e.words[had].content && e.words[had].content.means) { const r = MAG.actions.unstick(id, had); return r.ok ? 'off' : null; }
    if (had < 0 && MAG.wordsMean(text, S.w.t)) { const r = await MAG.actions.stickMagnet(id, { kind: 'words', value: text }); return r.ok ? r.applied : 'refused'; }
    const b = snap(e);
    if (had >= 0) { e.words.splice(had, 1); count('word'); ev('word', { id, text, on: false }); remember('word', id, b); return 'off'; }
    const S0 = S;
    const r = await wordEffect(text, OFFLINE);
    if (S !== S0) return null;
    if (r.effect === 'hold' && e.kind === 'loc') {   // "wait for me" holds a to-do back; a where line has nothing to wait for
      ev('word_refused', { id, text, effect: r.effect, by: r.by });
      board.say('"' + text + '" works on to-dos: the robot waits for your tap before doing one. On a where line it would do nothing, so it was not stuck on.');
      return 'refused';
    }
    e.words.push(MAG.legacyItem(e, text, r.effect, r.by));     // {text, effect} and, since 12/06, the fields magnets.js documents
    remember('word', id, b);
    board.say('"' + text + '" on this line: ' + ({ ask: 'the robot will ask you before acting on it.', hold: 'the robot will wait for your tap before doing it.', fresh: 'the robot will not doubt it.', none: 'the robot did not understand these words; the magnet does nothing.' })[r.effect]);
    count('word'); ev('word', { id, text, on: true, effect: r.effect, by: r.by });
    if (r.effect === 'fresh') resolveStickiesFor(id);
    return r.effect;
  },
  confirm(id, quiet) {                          // quiet: done by a note answer ('note') or the chat ('chat'), not on the board
    const e = get(S.mem, id); if (!e) return;
    if (!quiet && e.kind === 'order' && e.done) { ev('confirm_noop', { id, why: 'done' }); board.say('Already done.'); return; }
    // "keys — ?": there is no place to say "still there" about; the robot's note stays up, and the hint says how to answer it
    if (!quiet && e.kind === 'loc' && !e.spot) {
      const o = e.obj, name = OBJECTS[o].label, pl = !!OBJECTS[o].plural;
      ev('confirm_noop', { id, why: 'place unknown' });
      board.say('The board does not know where the ' + name + ' ' + isAre(o) + '. Drag ' + (pl ? 'their' : 'its') + ' magnet on the sketch to where ' + (pl ? 'they are' : 'it is') + ', or write where ' + (pl ? 'they are' : 'it is') + ' with a marker.');
      return;
    }
    count('confirm'); ev('confirm', { id, kind: e.kind, via: quiet ? (quiet === 'chat' ? 'chat' : 'note') : 'board' });
    const b = quiet ? null : snap(e);
    if (e.kind === 'loc' && e.spot && e.spot !== 'robot') { e.seenAt = S.w.t; e.source = 'user'; e.clarity = 1; }
    if (e.kind === 'order') {
      e.toldAt = S.w.t;
      if (e.cancelled && !e.done) { e.cancelled = false; if (!quiet) board.say('Back on: "' + e.text + '".'); }      // tap a crossed-out task: still on after all
      if (e.words && e.words.some(w => w.effect === 'hold')) { e.released = true; ev('released', { id }); }
    }
    if (!quiet) remember('confirm', id, b);
    resolveStickiesFor(id);
  },
  reschedule(id, due, quiet) {
    const e = get(S.mem, id); if (!e) return; count('reschedule'); ev('reschedule', { id, from: e.due, to: due, via: quiet ? 'note' : 'board' });
    const back = !quiet && e.cancelled && !e.done;           // a crossed-out to-do dragged to a new time: back on, at that time
    const b = snap(e); trace(e, S.w.t, 'you'); e.due = due; e.toldAt = S.w.t; if (e.asap) e.asap = false;     // a time given: no longer as soon as possible
    if (back) e.cancelled = false;
    if (!quiet) {
      remember('reschedule', id, b); const d = departTime(S.w, S.mem, e);
      board.say((back ? 'Back on, at ' + fmt(due) + ': "' + e.text + '"' : 'Moved to ' + fmt(due)) + (d != null && !e.by ? '; the robot sets off about ' + fmt(Math.max(S.w.t, d)) : '') + '. Ctrl+Z takes it back.');
      resolveStickiesFor(id);                    // a new time answers the robot's "still on?" note, as a tap does
    }
  },
  // tapping the struck-through old time or place: back to it (a fix of its own, undoable; the value it replaces is struck through in turn)
  revert(id) {
    const e = get(S.mem, id); if (!e || !e.prev) return false;
    if (e.kind === 'order' && e.prev.due != null) {
      if (e.done) { board.say('Already done.'); return false; }
      const old = e.prev.due, b = snap(e), back = e.cancelled;
      count('revert'); ev('revert', { id, kind: e.kind, to: old });
      trace(e, S.w.t, 'you'); e.due = old; e.toldAt = S.w.t; if (back) e.cancelled = false;     // as dragging it: back on
      remember('revert', id, b);
      board.say((back ? 'Back on, at ' : 'Back to ') + fmt(old) + '. Ctrl+Z takes it back.');
      resolveStickiesFor(id);
      return true;
    }
    if (e.kind === 'loc' && e.prev.spot) {
      if (e.spot === 'robot') { board.say('The robot is carrying the ' + OBJECTS[e.obj].label + '; it knows where ' + (OBJECTS[e.obj].plural ? 'they are' : 'it is') + '.'); return false; }
      const old = e.prev.spot, b = snap(e);
      count('revert'); ev('revert', { id, kind: e.kind, to: old });
      setLoc(e.obj, old, 1);
      remember('revert', id, b);
      board.say('Back to: the ' + OBJECTS[e.obj].label + ' ' + isAre(e.obj) + ' on the ' + SPOTS[old].label + ', in your words. Ctrl+Z takes it back.');
      OFF.fixed(id, 'went back to an old place');      // 12/07 (stage 3, T2 S2)
      return true;
    }
    return false;
  },
  moveObject(obj, spot) {
    const l0 = locOf(S.mem, obj);
    if (l0 && l0.spot === 'robot') { ev('move_magnet_refused', { obj, spot }); board.say('The robot is carrying the ' + OBJECTS[obj].label + '; it knows where ' + (OBJECTS[obj].plural ? 'they are' : 'it is') + '.'); return; }
    count('move_magnet'); ev('move_magnet', { obj, spot });
    const l = locOf(S.mem, obj), b = l && snap(l);
    setLoc(obj, spot, 1);
    if (l) { remember('move_magnet', l.id, b); board.say('The ' + OBJECTS[obj].label + ': ' + SPOTS[spot].label + ', in your words now. Ctrl+Z takes it back.'); OFF.fixed(l.id, 'moved its magnet'); }      // (stage 3, T2 S2)
  },
  circle(room) {
    count('circle'); ev('circle', { room });
    const spot = Object.keys(SPOTS).find(k => SPOTS[k].room === room && k !== 'living.plants');
    const e = addOrder(S.mem, { verb: 'look', obj: null, to: spot, due: S.w.t, text: 'look in the ' + ROOMS[room].label.toLowerCase(), source: 'user', toldAt: S.w.t });
    remember('circle', e.id, null, true);
  },
  // 12/06 (Part A, agent S1): a tick drawn with the marker. On a where line (or its magnet): "still there", as the hand tap,
  // and it answers the robot's note on that line. On a to-do: "done already": the robot will not do it (doneBy 'user'), and it
  // answers a "still on?" note. ink: the person's stroke, kept as the tick (points relative to the line or the magnet).
  // Returns true if the tick counted (the board keeps the stroke), false if it was refused (the board lets it fade).
  tick(id, ink) {
    const e = get(S.mem, id); if (!e || e.erased) return false;
    const via = ink && ink.via === 'magnet' ? 'magnet' : 'line';
    if (e.kind === 'loc') {
      if (!e.spot) { ev('tick_noop', { id, why: 'place unknown', via }); actions.confirm(id); return false; }      // the same words as the tap
      if (e.spot === 'robot') { ev('tick_noop', { id, why: 'robot carries it', via }); board.say('The robot is carrying the ' + OBJECTS[e.obj].label + '; it knows where ' + (OBJECTS[e.obj].plural ? 'they are' : 'it is') + '.'); return false; }
      count('tick'); ev('tick', { id, kind: e.kind, via });
      const b = snap(e);
      e.seenAt = S.w.t; e.source = 'user'; e.clarity = 1;
      e.tick = Object.assign({}, ink, { t: S.w.t, spot: e.spot, by: 'user' });
      remember('tick', id, b);
      const at = e.vague && e.vague === e.spot ? 'somewhere in the ' + ROOMS[SPOTS[e.spot].room].label.toLowerCase() : 'on the ' + SPOTS[e.spot].label;
      board.say('Ticked: the ' + OBJECTS[e.obj].label + ' ' + isAre(e.obj) + ' still ' + at + ', in your words now. Ctrl+Z takes it back.');
      resolveStickiesFor(id);
      return true;
    }
    if (e.done) { ev('tick_noop', { id, why: 'done', via }); board.say('Already done.'); return false; }
    if (e.cancelled) { ev('tick_noop', { id, why: 'crossed out', via }); board.say('Already crossed out: a tick changes nothing. Tap it with the hand to put it back on.'); return false; }
    count('tick'); ev('tick', { id, kind: e.kind, via });
    const b = snap(e);
    e.done = true; e.doneAt = S.w.t; e.doneBy = 'user';
    e.tick = Object.assign({}, ink, { t: S.w.t, by: 'user' });
    remember('tick', id, b);
    board.say('Ticked: "' + e.text + '" is done already; the robot will not do it. Ctrl+Z takes it back.');
    resolveStickiesFor(id);
    for (const s of S.stickies.filter(x => x.forTask === id)) resolveStickiesFor(s.anchor);     // its question about the thing is moot too
    return true;
  },
  // 12/06 (Part A, A4): a loop round a where line (or a thing's magnet): "go and check this thing". A to-do for now: the robot
  // goes to where it thinks the thing is and looks (the look verb). Returns the to-do's id, or null if refused.
  check(obj) {
    const l = locOf(S.mem, obj), name = OBJECTS[obj] ? OBJECTS[obj].label : obj;
    if (!l || l.erased) return null;
    if (!l.spot) { ev('check_noop', { obj, why: 'place unknown' }); actions.confirm(l.id); return null; }       // the same words as the tap
    if (l.spot === 'robot') { ev('check_noop', { obj, why: 'robot carries it' }); board.say('The robot is carrying the ' + name + '; it knows where ' + (OBJECTS[obj].plural ? 'they are' : 'it is') + '.'); return null; }
    count('check'); ev('check', { obj, spot: l.spot });
    const e = addOrder(S.mem, { verb: 'look', obj, to: l.spot, due: S.w.t, text: 'check the ' + name, source: 'user', toldAt: S.w.t });
    remember('check', e.id, null, true);
    const at = l.vague && l.vague === l.spot ? 'somewhere in the ' + ROOMS[SPOTS[l.spot].room].label.toLowerCase() : 'on the ' + SPOTS[l.spot].label;
    board.say('The robot will go and check the ' + name + ' ' + at + '. Ctrl+Z takes it back.');
    return e.id;
  },
  answer(sid, option) { answerSticky(sid, option); },
};
function shortText(t) { t = t.replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').replace(/\s*\b(by|at|before)\s+\d{1,2}[:.h]\d{2}\b/i, ''); return t.length > 38 ? t.slice(0, 36) + '…' : t; }
function setLoc(obj, spot, clarity) {
  const l = locOf(S.mem, obj);
  if (!l) return;
  if (l.spot === 'robot') return;               // the robot has it in hand; it knows better
  if (l.spot !== spot) trace(l, S.w.t, 'you');
  l.erased = false; l.spot = spot; l.source = 'user'; l.seenAt = S.w.t; l.clarity = clarity; l.notAt = (l.notAt || []).filter(s => s !== spot);
  delete l.vague;                                // a place given: no longer only a room (see applyAnswer)
  resolveStickiesFor(l.id);
}

// ------------------------------------------------------------------ undo (direct manipulation: every edit is reversible).
// Ctrl/Cmd+Z takes back the last board edit. Each edit remembers only the fields it changed; undo puts those back, unless
// one of them has changed again since (the robot saw the thing, did or gave up the task): then the newer state wins and the
// board says why nothing was undone. A line whose smudge was wiped clean cannot be written back.
const snap = e => JSON.parse(JSON.stringify(e));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// extra: {group} (edits made by one gesture, undone together: one rub of the eraser over several lines) and {note} (the
// robot's sticky note this edit answered: undoing the answer puts the note back, even an answer that changed nothing)
function remember(kind, id, before, created = false, extra = null) {
  const e = get(S.mem, id); if (!e) return;
  if (created) { S.undo.push(Object.assign({ kind, id, at: performance.now(), created: true, after: { erased: e.erased, done: e.done } }, extra && extra.group ? { group: extra.group } : {})); }   // 12/06: a created line can be part of a gesture (a magnet that adds a check to-do)
  else {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(e)])].filter(k => !same(before[k], e[k]));
    if (!keys.length && !(extra && extra.note)) return;      // nothing changed: nothing to undo
    const was = {}, now = {};
    for (const k of keys) { was[k] = before[k] === undefined ? undefined : JSON.parse(JSON.stringify(before[k])); now[k] = JSON.parse(JSON.stringify(e[k] ?? null)); }
    S.undo.push(Object.assign({ kind, id, was, now, at: performance.now() }, extra || {}));
  }
  if (S.undo.length > 40) S.undo.shift();
}
const UNDO_NAME = { strike: 'crossing out', erase: 'rubbing out', restore: 'writing back', pin: 'magnet', word: 'word magnet', confirm: 'tap', reschedule: 'new time', move_magnet: 'magnet move',
                    write: 'writing', circle: 'circle', answer: 'answer to the note', correct: 'correction', demonstrate: 'shown errand', revert: 'going back',
                    tick: 'tick', check: 'loop',       // 12/06 (Part A)
                    magnet: 'magnet', unstick: 'taking the magnet off', reading: 'other reading of the magnet', move_mag: 'magnet moved to another line',   // 12/06 (Part B)
                    magnet_change: 'change of the magnet', tray_add: 'new magnet in the tray', tray_remove: 'magnet taken off the tray' };   // 12/07 (Part M)
function undo() {
  // 12/06 (after the night): writing the robot did not turn into a line goes first if it came after the last edit
  const ink = board.lastInk && board.lastInk(), top = S.undo[S.undo.length - 1];
  if (ink && !(top && top.at > ink.t)) {
    ink.drop(); count('undo'); ev('undo', { of: 'ink', ok: true });
    board.say('Undone: writing that did not become a line.');
    return true;
  }
  const u = S.undo.pop();
  if (!u) { board.say('Nothing to undo.'); return false; }
  const items = [u];                             // one gesture, one step: the other lines of the same rub come back too
  while (u.group && S.undo.length && S.undo[S.undo.length - 1].group === u.group) items.push(S.undo.pop());
  const refused = [];
  let n = 0;
  for (const it of items) { const why = undoOne(it); if (why) refused.push(why); else n++; }
  if (!n) { board.say('Not undone: ' + refused[0]); return false; }
  const note = items.some(it => it.note && it.noteBack);
  board.say('Undone: ' + UNDO_NAME[u.kind] + (items.length > 1 ? ' (' + n + ' lines)' : '') + '.' + (note ? ' The robot’s note is back.' : '') + (refused.length ? ' Not undone on ' + refused.length + ' line' + (refused.length > 1 ? 's' : '') + ': ' + refused[0] : ''));
  return true;
}
// undo one edit; returns why it was refused, or null. Refused when the robot has changed that line since (it saw the thing,
// did or gave up the task), and for an answer to a note, when the robot has already acted on it.
function undoOne(u) {
  const why = undoOne0(u);
  if (!why && u.also) for (const f of u.also) f();      // (Stage E) what was joined to this step (the tray tile of an accepted offer)
  return why;
}
function undoOne0(u) {
  if (u.fn) { u.fn(); count('undo'); ev('undo', { of: u.kind, ok: true }); return null; }      // 12/07: an edit outside the memory (the tray), with its own way back
  const e = get(S.mem, u.id);
  const changed = !e || (u.created ? Object.keys(u.after).some(k => !same(u.after[k], e[k])) : Object.keys(u.now).some(k => !same(u.now[k], e[k])));
  const task = u.note ? get(S.mem, u.note.forTask) : null;
  const acted = !!u.note && !changed && ([e, task].some(z => z && z.kind === 'order' && (z.done || z.failed)) || (e.kind === 'loc' && e.spot === 'robot'));
  if (changed || acted || (u.kind === 'erase' && e && e.wiped)) {
    ev('undo', { of: u.kind, id: u.id, ok: false });
    if (e && e.wiped) return 'that line was wiped clean.';
    const z = e && e.kind === 'order' ? e : task;
    if (acted) return 'the robot has already acted on that answer (' + (z && z.done ? 'it is done' : z && z.failed ? 'it gave up on it' : 'it has the ' + OBJECTS[e.obj].label) + ').';
    return 'the robot has changed that line since (' + (e && e.done ? 'it is done' : e && e.failed ? 'it gave up on it' : 'it saw something new') + ').';
  }
  if (u.created) { e.erased = true; e.undone = true; }
  else for (const [k, v] of Object.entries(u.was)) { if (v === undefined) delete e[k]; else e[k] = JSON.parse(JSON.stringify(v)); }
  if (u.note && !S.stickies.some(s => s.anchor === u.note.anchor)) {      // the note comes back, and the robot may ask again
    S.stickies.push(u.note); u.noteBack = true;
    if (u.note.askKey) S.agent.asked.delete(u.note.askKey);
    ev('sticky_restored', { id: u.note.id, anchor: u.note.anchor });
  }
  count('undo'); ev('undo', { of: u.kind, id: u.id, ok: true });
  return null;
}

// ------------------------------------------------------------------ 12/06 (Part B): magnets as AI instruments (magnets.js)
// Adds to `actions`: magnetReadings, stickMagnet, switchReading, unstick, moveMagnet, magnetsOn, asksOther (documented at the
// top of magnets.js). Every change is one undo step (remember, with a group when it touches two lines) and is logged (ev).
const MAG = initMagnets({ S: () => S, snap, remember, ev, count, say: t => board.say(t), resolveStickiesFor, offline: OFFLINE });
Object.assign(actions, MAG.actions);
// 12/07 (stage 3, SPEC T2): the robot offers a magnet (offers.js). Not in a study, not on a participant's page, not in condition A,
// not in the classic look, and not with ?suggest=0.
const offersOn = () => !!S && !Q.has('study') && !Q.has('pid') && S.cond !== 'A' && Q.get('look') !== 'classic' && Q.get('suggest') !== '0' && Q.get('nosam') !== '1';
const OFF = initOffers({ S: () => S, ev, on: offersOn, preview: (id, m) => MAG.actions.previewSentence(id, m), stick: (id, m, via) => MAG.actions.stickSentence(id, m, via) });
Object.assign(actions, { offer: () => OFF.current(), acceptOffer: via => OFF.accept(via), offerGone: why => OFF.gone(why) });

// ------------------------------------------------------------------ the robot's questions
async function postAsk(ctx, forTask, askKey) {
  count('robot_asks');
  S.asks.push({ ctx, t: S.w.t });
  S.w.robot.say = ctx.kind === 'loc' ? (ctx.missing ? `where ${ctx.plural ? 'are' : 'is'} the ${ctx.label}?` : `${ctx.label} still there?`) : 'still on?';
  S.sayUntil = S.w.t + 2;
  // 12/07 (M5): an "ask me first" magnet made it ask (on the line, or on the to-do it is for)
  const askOn = [ctx.id, forTask].find(id => hasWord(get(S.mem, id), 'ask'));
  if (askOn && S.cond !== 'A') MAG.acted(askOn, 'ask', 'asking you about ' + (ctx.kind === 'loc' ? 'the ' + ctx.label : '"' + ctx.text + '"'), 'asking you');
  if (S.cond === 'A') {
    const q = ctx.kind === 'loc'
      ? (ctx.missing ? `I can't find the ${ctx.label}. Where ${ctx.plural ? 'are they' : 'is it'}?` : `I'm going to the ${ctx.spotLabel} for the ${ctx.label}. I last saw ${ctx.plural ? 'them' : 'it'} there at ${fmt(S.w.t - ctx.ago)}. ${ctx.plural ? 'Are they' : 'Is it'} still there?`)
      : `${ctx.who || 'Someone'} asked me to "${ctx.text}" at ${ctx.when}. Is that still on?`;
    S.lastAsk = ctx.id;
    chat.msg('robot', q, S.w.t, true);
    ev('ask', { ctx, text: q, via: 'chat' });
    return;
  }
  const t = S.w.t;
  const S0 = S;
  const st = OFFLINE ? Object.assign(stickyRules(ctx), { by: 'rules' }) : await stickyFor(ctx);
  if (S !== S0) return;                          // reset while the model was writing the note
  const sticky = Object.assign({ id: 's' + (S.nextSticky++), anchor: ctx.id, ctx, forTask, askKey, t, rot: (Math.random() * 5 - 2.5).toFixed(1) }, st);
  resolveStickiesFor(ctx.id, 'replaced');        // a newer question on the same line takes the old note's place
  S.stickies.push(sticky);
  if (Q.has('demo') && S.running) {             // demo mode: stop the clock while the presenter explains the note
    S.running = false; S.demoPaused = true; document.getElementById('play').textContent = 'Resume'; ev('demo_pause', { id: sticky.id });
  }
  ev('ask', { ctx, sticky: { id: sticky.id, question: st.question, control: st.control, options: st.options, by: st.by }, via: 'sticky' });
}
// a note whose question the robot has answered itself goes away, saying why (found in the cognitive walkthrough: a note
// could outlive its question, and a late "skip it" looked as if it had worked)
function settleStickies() {
  for (const s of S.stickies.slice()) {
    const e = get(S.mem, s.ctx.id); if (!e) continue;
    let why = null;
    if (s.ctx.kind === 'order' && (e.done || e.failed)) why = 'Too late for that note: the robot has already ' + (e.done ? 'done' : 'given up on') + ' "' + e.text + '".';
    else if (s.ctx.kind === 'loc' && e.spot && (e.spot === 'robot' || (e.source === 'robot' && e.clarity >= 0.9 && e.seenAt > s.t + 0.01)))
      why = 'The robot has seen the ' + OBJECTS[e.obj].label + ' itself; its note is gone.';
    if (why) { resolveStickiesFor(s.ctx.id, 'robot'); if (S.cond !== 'A') board.say(why); }
  }
}
function resolveStickiesFor(entryId, how = 'board') {
  const before = S.stickies.length;
  S.stickies = S.stickies.filter(s => { if (s.anchor === entryId) { ev('sticky_resolved', { id: s.id, how }); return false; } return true; });
  if (S.demoPaused && !S.stickies.length && how !== 'replaced') {      // demo mode: the line was fixed on the board; the morning goes on
    S.demoPaused = false; S.running = true; document.getElementById('play').textContent = 'Pause';
  }
  return before !== S.stickies.length;
}
function answerSticky(sid, option) {
  const s = S.stickies.find(x => x.id === sid); if (!s) return;
  count('sticky_answer'); ev('sticky_answer', { id: sid, option, after: Math.round((S.w.t - s.t) * 100) / 100 });
  S.stickies = S.stickies.filter(x => x !== s);
  const target = get(S.mem, s.ctx.id), b = target && snap(target);
  applyAnswer(s.ctx, s.control, option);
  if (target) remember('answer', target.id, b, false, { note: s });     // undo puts the note back (and the robot may ask again)
  if (target && s.ctx.kind === 'loc') OFF.fixed(target.id, 'answered a note');      // 12/07 (stage 3, T2 S2)
  if (S.demoPaused && !S.stickies.length) {      // the note answered: the morning goes on
    S.demoPaused = false; S.running = true; document.getElementById('play').textContent = 'Pause';
  }
}
function applyAnswer(ctx, control, option) {
  const means = typeof option === 'object' ? option.means : null;
  const o = String(typeof option === 'object' ? option.label : option).toLowerCase();
  if (ctx.kind === 'loc') {
    if (control === 'room' && ROOMS[o]) {
      const l = locOf(S.mem, ctx.obj), spot = roomSpot(l, o), sameRoom = spot === l.spot;
      setLoc(ctx.obj, spot, sameRoom ? 1 : 0.6);
      // a room, not a place: the line says "somewhere in the bedroom" (the robot looks at the room's first place first)
      if (!sameRoom && l.spot === spot) l.vague = spot;
    } else if (/^(yes|still)/.test(o)) actions.confirm(ctx.id, true);
    else if (/^(no|gone|moved)/.test(o)) actions.strike(ctx.id, true);
    return;
  }
  const e = get(S.mem, ctx.id); if (!e) return;
  if (control === 'time') { const m = o.match(/(\d{1,2}):(\d{2})/); if (m) actions.reschedule(e.id, +m[1] * 60 + +m[2], true); return; }
  if (means === 'cancel' || (!means && /skip|cancel|no\b|don/.test(o))) { e.cancelled = true; ev('cancel_by_answer', { id: e.id }); }
  else if (means === 'keep' || (!means && /still|yes|keep/.test(o))) { e.toldAt = S.w.t; }
  else if (means === 'ask') { notify('robot', `I'll ask ${e.who || 'them'} about "${e.text}".`, S.w.t); }
}

// ------------------------------------------------------------------ condition A: what you type
async function chatSend(text) {
  count('chat_msgs'); S.counts.chat_chars = (S.counts.chat_chars || 0) + text.length;
  chat.msg('user', text, S.w.t);
  S.lastChat = text;
  ev('chat_send', { text });
  const lastAsk = S.lastAsk;
  // a fair chat baseline: the person can ask what the robot remembers, and gets the current memory with how old each
  // sighting is and which ones the robot doubts (the same information the board shows as ink)
  if (/^\s*(what do you (remember|know|have)|what'?s on your list|status|list|memory|what are you doing)\b/i.test(text) || /\bwhat do you remember\b/i.test(text)) {
    count('chat_query'); ev('chat_query', { text });
    chat.msg('robot', 'Here is what I have now:', S.w.t);
    for (const e of S.mem.entries) {
      if (e.erased || e.kind !== 'order' || e.done || e.cancelled) continue;
      const l = lineText(e), dz = conf(e, S.w.t) < ASK_BELOW; chat.msg('robot', `To do at ${l.when}: ${l.txt}.${dz ? ' (not sure it is still wanted)' : ''}`, S.w.t, false, { doubt: dz });
    }
    for (const e of S.mem.entries) {
      if (e.erased || e.kind !== 'loc') continue;
      const l = lineText(e), dz = conf(e, S.w.t) < ASK_BELOW; chat.msg('robot', `${l.txt.replace(' — ', ': ')}${l.meta ? ' (' + l.meta + ')' : ''}${dz ? ', not sure any more' : ''}.`, S.w.t, false, { doubt: dz });
    }
    return;
  }
  // "where are my keys?": the robot answers from its memory, with how old the sighting is and whether it still trusts it
  const wq = text.match(/\bwhere(?:'s| is| are)?\s+(?:my |the |your )?([a-z ]+?)\s*\??$/i);
  const wobj = wq && Object.keys(OBJECTS).find(o => new RegExp('\\b' + OBJECTS[o].label.split(' ')[0]).test(wq[1].toLowerCase()) || wq[1].toLowerCase().includes(o));
  if (wobj) {
    count('chat_query'); ev('chat_query', { text, obj: wobj });
    const l = locOf(S.mem, wobj), name = OBJECTS[wobj].label, be = OBJECTS[wobj].plural ? 'are' : 'is';
    let a;
    if (!l || l.erased) a = `I don't know where the ${name} ${be}.`;
    else if (l.spot === 'robot') a = `I have the ${name} with me.`;
    else if (!l.spot) a = `I don't know: the ${name} ${be} not on the ${l.notAt.map(s => SPOTS[s].label).join(' or the ')}.`;
    else a = `${l.source === 'user' ? 'You told me' : (l.clarity < 0.9 ? 'I glimpsed' : 'I saw')} the ${name} on the ${SPOTS[l.spot].label} at ${fmt(l.seenAt)}.` + (conf(l, S.w.t) < ASK_BELOW ? ` That was a while ago; I'm not sure ${OBJECTS[wobj].plural ? 'they are' : 'it is'} still there.` : '');
    chat.msg('robot', a, S.w.t, false, { doubt: !!(l && !l.erased && l.spot && l.spot !== 'robot' && conf(l, S.w.t) < ASK_BELOW) });
    return;
  }
  const S0 = S;
  const res = OFFLINE ? Object.assign(parseChatRules(text, S.mem, S.w.t, lastAsk), { by: 'rules' }) : await parseChat(text, S.mem, S.w.t, lastAsk, summary(S.mem, S.w.t));
  if (S !== S0) return;
  ev('chat_parsed', { text, res });
  for (const c of res.changes || []) applyChange(c);
  if (res.reply) chat.msg('robot', res.reply, S.w.t);
}
function applyChange(c) {
  const toT = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  if (c.op === 'cancel' && get(S.mem, c.id)) { get(S.mem, c.id).cancelled = true; }
  else if (c.op === 'reschedule' && get(S.mem, c.id) && toT(c.due)) { get(S.mem, c.id).due = toT(c.due); }
  else if (c.op === 'location' && OBJECTS[c.obj] && SPOTS[c.spot]) setLoc(c.obj, c.spot, 1);
  else if (c.op === 'confirm') { const id = String(c.id); const e = get(S.mem, id) || (id.startsWith('loc:') ? locOf(S.mem, id.slice(4)) : null); if (e) actions.confirm(e.id, 'chat'); }
  else if (c.op === 'order' && SPOTS[c.to] && (c.verb === 'water' || c.verb === 'look' || OBJECTS[c.obj])) addOrder(S.mem, { verb: c.verb || 'bring', obj: OBJECTS[c.obj] ? c.obj : null, to: c.to, due: toT(c.due) ?? Math.ceil(S.w.t + 2), text: shortText(c.text || 'task'), source: 'user', toldAt: S.w.t, by: /\bby\b|before|latest/i.test((c.text || '') + ' ' + (S.lastChat || '')) });
  else if (c.op === 'order') chat.msg('robot', `I don't know a "${c.obj || 'thing'}" in this house.`, S.w.t);
}

// ------------------------------------------------------------------ the loop
let last = null, dirty = true;
function clockTick() {                         // the clock runs on a timer, drawing on animation frames
  const now = performance.now();
  if (last == null) last = now;
  const dtReal = Math.min(0.25, (now - last) / 1000); last = now;
  if (S.running && !S.ended) {
    let dt = dtReal * S.speed / REAL_SEC_PER_MIN;
    while (dt > 0 && !S.ended) {                 // small steps, so a fast clock does not skip a door
      const h = Math.min(dt, 0.05); dt -= h;
      advance(h);
    }
    dirty = true;
  }
  if (Q.has('nodraw')) return;
  if (document.hidden || now - lastFrame > 250) draw();       // no animation frames (hidden tab, headless): the timer draws
}
let lastFrame = 0;
const PERF = Q.has('perf') ? { n: 0, ms: 0, t0: performance.now(), el: null } : null;     // perf=1: frame rate and drawing time, in a corner
function frame() {
  lastFrame = performance.now(); draw();
  if (PERF) {
    PERF.n++; PERF.ms += performance.now() - lastFrame;
    if (lastFrame - PERF.t0 > 2000) {
      if (!PERF.el) { PERF.el = document.createElement('div'); PERF.el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:999;background:#000;color:#0f0;font:12px monospace;padding:4px 6px'; document.body.appendChild(PERF.el); }
      PERF.el.textContent = (PERF.n * 1000 / (lastFrame - PERF.t0)).toFixed(0) + ' fps, draw ' + (PERF.ms / PERF.n).toFixed(1) + ' ms';
      PERF.n = 0; PERF.ms = 0; PERF.t0 = lastFrame;
    }
  }
  requestAnimationFrame(frame);
}     // the board is small: draw every frame, paused or not
function advance(h) {
  const w = S.w;
  w.t += h;
  while (S.scriptAt < S.script.length && S.script[S.scriptAt][0] <= w.t) {
    const [t, fn, who, text, kind] = S.script[S.scriptAt++];
    if (fn) fn(w);
    if (text) notify(who, text, t);
    ev('script', { t, who, text, kind });
  }
  tick(S.agent, w, S.mem, h);
  if (Math.floor(w.t) !== S.lastMinute) {        // once a simulated minute: how much of the board is in doubt (the base rate for H2 of study/protocol.md)
    S.lastMinute = Math.floor(w.t);
    const ls = S.mem.entries.filter(e => !e.erased && !(e.kind === 'order' && (e.done || e.cancelled)));
    const mags = ls.filter(e => e.kind === 'loc' && e.spot && e.spot !== 'robot');
    const dl = ls.filter(e => conf(e, w.t) < ASK_BELOW).length, dm = mags.filter(e => conf(e, w.t) < ASK_BELOW).length;
    ev('board_state', { lines: ls.length, doubtful: dl, blurred: mags.filter(e => e.clarity < 0.9).length,
                        targets: ls.length + mags.length, doubtful_targets: dl + dm });   // lines and their magnets: what a hover can land on
  }
  for (const e of S.agent.events.splice(0)) {
    if (e.type === 'ask') { postAsk(e.ctx, e.forTask, e.key); continue; }
    if (e.type === 'ask_other') { MAG.askOther(e); continue; }      // 12/06: an "ask Sam" magnet: the question goes to Sam (logged there)
    const { type: _t, ...rest } = e; ev('robot_' + e.type, rest);
    S.robotEv[e.type] = Object.assign({ t: w.t }, e);
    if (e.type === 'saw') OFF.saw(e);              // 12/07 (stage 3, T2 S1): the thing was not where its line said
    if (S.cond === 'A') { const say = chat.narrate(e, w.t); if (say) chat.msg('robot', say, w.t); }
    const bubble = { task_start: 'on it', search: 'looking…', picked: 'got it', placed: 'there', reroute: 'changing course', watered: 'watering', wait: 'waiting until ' + fmt(e.until || 0),
                     postpone: 'later, at ' + fmt(e.due || 0), hold: 'waiting for you', park: 'I left you a note' }[e.type];     // 12/07 (L1): a to-do slid later, or "wait for me", while on it
    if (bubble && !(S.sayMagUntil > w.t)) { w.robot.say = bubble; S.sayUntil = w.t + 1.2; }      // (a bubble that names your magnet stays its two minutes)
    magnetActed(e);                              // 12/07 (M5): the robot acted on a magnet: name it
    if (e.type === 'done' || e.type === 'failed') notify('robot', (e.type === 'done' ? 'Done: ' : 'Could not: ') + e.text + (e.why ? ' (' + e.why + ')' : ''), w.t, e.type === 'done' ? 'good' : 'bad');
  }
  if (w.t > S.sayUntil) w.robot.say = '';
  MAG.tick();                                    // 12/06: Sam's answers to the robot's questions; room magnets the robot has proved wrong
  OFF.tick();                                    // 12/07 (stage 3, T2): an offer goes after ten simulated minutes
  settleStickies();
  runAutopilot();
  if (Q.get('until') && !S.untilDone && w.t >= +Q.get('until')) { S.running = false; S.untilDone = true; }     // once: Start goes on from there
  if (w.t >= T_END) end();
}

// 12/07 (deepen_1207/SPEC.md, M5): a robot event that comes from a magnet on the board. The magnet pulses, the bubble names it,
// the "Robot now" line names it, and magnet_acted is logged (magnets.js acted). "ask Sam" is named where the question goes to
// Sam (magnets.js askOther); "Sam does it" and "wait for me" also when the robot would have set off (magnets.js tick).
function magnetActed(e) {
  const w = S.w, rl = r => ROOMS[r] ? ROOMS[r].label.toLowerCase() : r;
  if (e.type === 'abandon' && / do(es)? it$/.test(e.why || '')) {
    const v = magValue(get(S.mem, e.id), 'other_does'), who = v === 'me' ? 'you' : v || 'Sam';
    MAG.acted(e.id, 'other_does', 'leaving "' + e.text + '" to ' + who, 'leaving it to ' + who);
  } else if (e.type === 'hold') MAG.acted(e.id, 'hold', 'waiting for your tap on "' + e.text + '"', 'waiting for you');
  else if (e.type === 'search' && S.agent.task) {
    const task = get(S.mem, S.agent.task), l = locOf(S.mem, e.obj), key = 'look_first';
    if (e.first && hasWord(task, key)) MAG.acted(task.id, key, 'looking in the ' + e.room + ' first', 'looking in the ' + e.room + ' first');
    else if (l && hasWord(l, key) && rl(magValue(l, key)) === e.room && !((S.acts || {})[l.id + '|' + key] && w.t - S.acts[l.id + '|' + key].t < 10))
      MAG.acted(l.id, key, 'looking in the ' + e.room + ' first', 'looking in the ' + e.room + ' first');
  } else if (e.type === 'task_start') {
    const z = get(S.mem, e.id), src = z && z.mag ? S.mem.entries.find(x => (x.words || []).some(m => m.mid === z.mag && m.effect === 'check_at')) : null;
    if (src) MAG.acted(src.id, 'check_at', 'going to check the ' + OBJECTS[src.obj].label, 'going to check');
  } else if (e.type === 'wait' && hasWord(get(S.mem, e.id), 'at')) MAG.acted(e.id, 'at', 'waiting until ' + fmt(e.until), 'waiting until ' + fmt(e.until));
}

function notify(who, text, t, outcome) {
  const el = document.createElement('div');
  el.className = 'notif' + (who === 'todo' ? ' todo' : '') + (outcome ? ' outcome-' + outcome : '');
  el.dataset.who = who;
  el.innerHTML = `<span class="t">${fmt(t)}</span>` + (who === 'todo' ? '<b>Reminder</b> ' : `<b>${who === 'robot' ? 'Robot' : who}:</b> `);
  el.appendChild(document.createTextNode(text));
  let t0 = null;                                 // the pointer resting on a message for 300 ms or more: logged (a weak proxy for reading it)
  el.addEventListener('pointerenter', () => { t0 = performance.now(); });
  el.addEventListener('pointerleave', () => { if (t0 != null && performance.now() - t0 >= 300) ev('phone_look', { msg_t: t, ms: Math.round(performance.now() - t0) }); t0 = null; });
  const list = document.getElementById('notifs'); list.prepend(el);
  if (S) S.notifs.push({ who, text, t, outcome: outcome || null });   // for the world view on another device
}

function draw() {
  dirty = false;
  document.getElementById('clock').textContent = fmt(S.w.t);
  const pb = document.getElementById('play'); pb.classList.toggle('running', S.running);
  if (!S.ended && !(Q.has('study') && S.running)) { const lab = S.running ? 'Pause' : S.w.t > T0 + 0.01 ? 'Resume' : 'Start'; if (pb.textContent !== lab) pb.textContent = lab; }
  document.getElementById('phoneclock').textContent = fmt(S.w.t);
  const ho = S.cond !== 'A' ? board.hoverObject() : null;
  // 12/07 (U2): the "Robot now" line, and the robot pointed at (its magnet on the sketch, or the robot in the house)
  S.rn = robotNowOn() ? robotNow(S) : null;
  setRobotNow(S.rn);
  const hr = !!S.rn && board.robotPointed();
  // 12/06 (D3): with the presenter's view on, the house panel also gets where the board puts every thing (nothing else)
  drawHouse(S.w, ho ? { obj: ho, believed: believedPlace(locOf(S.mem, ho)) } : hr ? { robot: true } : null, godView() ? beliefs() : null);
  if (S.cond !== 'A') board.render(S.mem, S.w.t, S.w, S.agent, S.stickies);
}
// 12/07 (U2): the "Robot now" line and pointing at the robot: not in a study (the line would tell a participant what the robot
// is about to do, and so change the task), not on a participant's page, and not in condition A (no board to point at)
const robotNowOn = () => !!S && !Q.has('study') && !Q.has('pid') && S.cond !== 'A' && Q.get('look') !== 'classic';     // (the classic look stays the 11/29 picture)

// ------------------------------------------------------------------ how the morning went
const firstOrders = () => S.mem.entries.filter(e => e.kind === 'order').slice(0, S.morning.orders.length);
function outcomes() {
  const w = S.w, M = S.morning, P = w.placed, O = M.orders, L = o => OBJECTS[o].label, R = sp => SPOTS[sp].room;
  const placedAt = (obj, test) => (P[obj] || []).find(p => test(p.spot));
  const D = M.deadline, d = placedAt(D.obj, sp => R(sp) === R(D.to));
  const st = O[M.stale.order], sd = O[M.steady.order], rs = O[M.resched.order];
  const stale = st.verb === 'water' ? (w.plants.wateredByRobot ? ['watered again', false] : ['left alone', true])
                                    : (placedAt(st.obj, sp => sp === st.to) ? ['done anyway', false] : ['left alone', true]);
  const steady = placedAt(sd.obj, sp => sp === sd.to), re = placedAt(rs.obj, sp => sp === rs.to);
  const cap = t => t[0].toUpperCase() + t.slice(1);
  return [
    [cap(L(D.obj)) + ' to the ' + SPOTS[D.to].label + ' by ' + fmt(D.by), d ? (d.t <= D.by ? ['on time, ' + fmt(d.t), true] : ['late, ' + fmt(d.t), false]) : ['not there', false]],
    [cap(st.text) + ' left undone (' + st.who + ' cancelled it)', stale],
    [cap(sd.text) + ' by ' + fmt(M.steady.by), steady ? (steady.t <= M.steady.by ? ['done, ' + fmt(steady.t), true] : ['late, ' + fmt(steady.t), false]) : ['not done', false]],
    [cap(rs.text) + ' at ' + fmt(M.resched.due) + ' or later', re ? (re.t >= M.resched.due - 0.5 ? ['done, ' + fmt(re.t), true] : ['too early, ' + fmt(re.t), false]) : ['not done by ' + fmt(T_END), false]],
  ];
}
function end() {
  if (S.ended) return;
  S.ended = true; S.running = false;
  const res = outcomes(), c = S.counts;
  ev('session_end', { outcomes: res, counts: c, llm: stats });
  const rows = res.map(([k, [v, ok]]) => `<tr><td>${k}</td><td class="r ${ok ? 'good' : 'bad'}">${v}</td></tr>`).join('');
  const inter = [['Robot questions (interruptions)', c.robot_asks || 0], ['Sticky notes answered', c.sticky_answer || 0],
                 ['Board edits (write / cross out / erase / move / reschedule / confirm / tick / magnet / circle / loop a line / word magnet)',
                  ['write', 'strike', 'erase', 'move_magnet', 'reschedule', 'confirm', 'tick', 'pin', 'circle', 'check', 'word'].map(k => (c[k] || 0) + (k === 'pin' ? c.magnet || 0 : 0)).join(' / ')],      // 12/06 (Part B): magnets stuck from the tray count as "magnet" in the engine
                 ['Chat messages typed (characters)', (c.chat_msgs || 0) + ' (' + (c.chat_chars || 0) + ')']]
    .map(([k, v]) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`).join('');
  document.getElementById('summarycard').innerHTML = `<h2>End of the morning</h2><div class="sub">Condition ${S.cond}, morning ${S.morningId}${S.autopilot ? ' (autopilot)' : ''} · session ${session.id}</div>
    <table>${rows}</table><h2 style="margin-top:16px;font-size:15px">Interaction</h2><table>${inter}</table>
    <button id="again">Close</button>`;
  document.getElementById('summary').style.display = 'flex';
  document.getElementById('again').onclick = () => { document.getElementById('summary').style.display = 'none'; };
  if (Q.has('study') && S.morningId !== 0) questionnaire();
  else if (Q.has('study')) document.getElementById('summarycard').innerHTML = '<h2>Practice finished</h2><div class="sub">Please tell the experimenter.</div>';
  window.__result = { cond: S.cond, outcomes: res, counts: c, llm: stats };
  document.title = 'Memory Board: done';
}

// ------------------------------------------------------------------ study mode (?study=1): after each morning, NASA-TLX and three
// statements on a 7-point scale, in place of the outcome table (participants do not see their scores)
const TLX = [['mental', 'Mental demand: how mentally demanding was the morning? (0 = very low, 100 = very high)'], ['physical', 'Physical demand: how physically demanding was it? (0 = very low, 100 = very high)'],
             ['temporal', 'Temporal demand: how hurried or rushed was the pace? (0 = very low, 100 = very high)'], ['performance', 'Performance: how successful were you in what you were asked to do? (0 = perfect, 100 = failure)'],
             ['effort', 'Effort: how hard did you have to work to reach your level of performance? (0 = very low, 100 = very high)'], ['frustration', 'Frustration: how insecure, discouraged, irritated, stressed or annoyed were you? (0 = very low, 100 = very high)']];
const LIKERT = [['trust', 'I could rely on the robot to do the right thing this morning.'],
                ['knew', 'I could tell which of the robot\u2019s memories might be out of date.'],
                ['effortless', 'Keeping the robot\u2019s memory right took little effort.'],
                // 12/03: four statements on the fixes themselves, after DirectGPT (Masson et al. CHI '24); "what" rather than "the line",
                // so that they read the same in the chat (study/analyze_study.py LIKERT)
                ['pick', 'Picking what to change was easy.'],
                ['say', 'Saying what to change was easy.'],
                ['effect', 'The effect of my actions was clear.'],
                ['recover', 'Recovering from a mistake was easy.']];
function questionnaire() {
  const tlx = TLX.map(([k, q]) => `<tr><td style="padding:6px 0">${q}<br><input type="range" min="0" max="100" step="5" value="50" data-q="${k}" style="width:100%"></td></tr>`).join('');
  const lik = LIKERT.map(([k, q]) => `<tr><td style="padding:6px 0">${q}<br>${[1, 2, 3, 4, 5, 6, 7].map(v => `<label style="margin-right:10px;font-size:12.5px"><input type="radio" name="${k}" value="${v}"> ${v}</label>`).join('')}
    <span style="color:#888;font-size:11.5px">(1 strongly disagree, 7 strongly agree)</span></td></tr>`).join('');
  document.getElementById('summarycard').innerHTML = `<h2>Morning ${S.morningId}: a few questions</h2><div class="sub">There are no right answers. Slide or tick, then press Done.</div>
    <table>${tlx}${lik}<tr><td style="padding:6px 0">Was there a moment this morning when you were not sure what the robot remembered? What did you do?<br>
    <textarea data-q="open" rows="3" style="width:100%;font:inherit"></textarea></td></tr></table><button id="qdone">Done</button>`;
  // every question must be answered: each slider moved at least once (they start at 50), each statement ticked
  document.querySelectorAll('#summarycard input[type=range]').forEach(el => el.addEventListener('input', () => { el.dataset.touched = '1'; }));
  document.getElementById('qdone').onclick = () => {
    const untouched = [...document.querySelectorAll('#summarycard input[type=range]')].filter(el => el.dataset.touched !== '1').length;
    const unticked = LIKERT.filter(([k]) => !document.querySelector(`#summarycard input[name="${k}"]:checked`)).length;
    if (untouched || unticked) {
      let w = document.getElementById('qwarn');
      if (!w) { w = document.createElement('div'); w.id = 'qwarn'; w.style.cssText = 'color:#c62828;font-size:13px;margin-top:8px'; document.getElementById('qdone').before(w); }
      w.textContent = 'Please answer every question' + (untouched ? ': move each slider at least once (' + untouched + ' left)' : '') + (unticked ? (untouched ? ', and ' : ': ') + 'tick ' + unticked + ' statement' + (unticked > 1 ? 's' : '') : '') + '.';
      ev('questionnaire_incomplete', { untouched, unticked });
      return;
    }
    const ans = {};
    document.querySelectorAll('#summarycard [data-q]').forEach(el => { ans[el.dataset.q] = el.tagName === 'TEXTAREA' ? el.value : +el.value; });
    for (const [k] of LIKERT) { const r = document.querySelector(`#summarycard input[name="${k}"]:checked`); ans[k] = r ? +r.value : null; }
    ev('questionnaire', { morning: S.morningId, answers: ans });
    document.getElementById('summarycard').innerHTML = '<h2>Thank you</h2><div class="sub">Please tell the experimenter you are done with this morning.</div>';
  };
}

// ------------------------------------------------------------------ autopilot: the moves of an ideal participant, for the demo
function autopilotPlan(cond) {
  const M = S.morning, stale = () => firstOrders()[M.stale.order], resched = () => firstOrders()[M.resched.order];
  if (cond === 'A') return [
    [M.stale.t + 0.5, () => chatSend(M.stale.chat)],
    [M.deadline.t + 0.5, () => chatSend(M.deadline.chat)],
    [M.resched.t + 1, () => chatSend(M.resched.chat)],
  ];
  if (cond === 'B') return [
    [M.stale.t + 0.5, () => actions.strike(stale().id)],
    [M.deadline.t + 0.5, () => actions.write(M.deadline.write, false)],
    [M.deadline.t + 2, () => actions.moveObject(M.moved.obj, M.moved.to)],
    [M.resched.t + 1, () => actions.reschedule(resched().id, M.resched.due)],
  ];
  return [
    [M.deadline.t + 0.5, () => actions.write(M.deadline.write, false)],
    [M.resched.t + 1, () => actions.reschedule(resched().id, M.resched.due)],
  ];
}
function runAutopilot() {
  if (!S.autopilot) return;
  while (S.auto.length && S.auto[0][0] <= S.w.t) { const [, fn] = S.auto.shift(); fn(); }
  for (const s of (Q.has('noanswer') ? [] : S.stickies)) {   // answer a sticky note about a minute after it went up
    if (S.w.t - s.t < 1 || s.autoDone) continue;
    s.autoDone = true;
    let opt = s.options[0];
    if (s.ctx.kind === 'loc') opt = s.control === 'room' ? SPOTS[S.morning.moved.to].room : (s.options.find(o => /no|moved/i.test(String(o.label || o))) || opt);
    else opt = s.options.find(o => (o && o.means === 'cancel') || /skip|cancel|no\b/i.test(String(o.label || o))) || opt;
    answerSticky(s.id, opt);
  }
  if (S.cond === 'A' && S.lastAsk && !S.autoAnswered?.[S.lastAsk]) {
    S.autoAnswered = S.autoAnswered || {};
    const id = S.lastAsk; S.autoAnswered[id] = true;
    const reply = id === 'loc:' + S.morning.moved.obj ? S.morning.deadline.where : (id.startsWith('ord:') ? 'No, skip it.' : 'Yes.');
    setTimeout(() => chatSend(reply), 1500 / S.speed);
  }
}

// ------------------------------------------------------------------ two devices (12/02)
// The board device (view=board) runs the morning and posts its state to the server about 7 times a second; the reply
// carries what the world device asked for (start or pause, a click in the experimenter drawer, a thing moved as Sam,
// a thing pointed at in the house). The world device (view=world) only draws what it is sent.
const houseApi = {
  // 12/06 (Part A, A6): also in free play (morning=0), where the demo moves things as Sam; the study's practice runs with study=1
  canMove: () => !Q.has('study') && !Q.has('pid') && !!S && !S.ended,
  move(obj, spot) {                            // the presenter plays Sam: move a thing in the real house
    if (!S || S.w.objects[obj] === 'robot' || S.w.objects[obj] === spot) return;
    count('wizard_move'); ev('wizard_move', { obj, from: S.w.objects[obj], to: spot });
    samMoves(S.w, obj, spot);                    // silently, as in the scripted mornings: the robot is not told
    dirty = true;
  },
  hover(obj) { board.setHoverObj(obj); },        // brushing: a thing pointed at in the house lights up on the board
};
// 12/06 (Part D, D3): the presenter's view. In free play (morning 0), and with god=1 in any morning, the house panel marks
// every thing the board has in the wrong place or has no place for; god=0 turns that off. Never in a study or on a
// participant's page (there the panel stands for the person's own eyes, and the marks would do their task for them), and
// not in condition A (there is no board). On two devices the board device decides; the world device can only turn it off.
const godView = () => !!S && !Q.has('study') && !Q.has('pid') && S.cond !== 'A' && (Q.get('god') === '1' || (Q.get('god') !== '0' && S.morningId === 0));
// where the board puts a thing: a place, '@room' when the line gives only a room, 'robot', or null (no place, or rubbed out)
const believedPlace = l => !l || l.erased || !l.spot ? null : roomOnly(l) ? '@' + roomOnly(l) : l.spot;
// that, for every thing: all the house panel (and the world device) ever gets of the robot's memory
const beliefs = () => { const b = {}; for (const o of Object.keys(OBJECTS)) b[o] = believedPlace(locOf(S.mem, o)); return b; };
let pubBusy = false;
function syncState() {
  const ho = board.hoverObject(), rn = robotNowOn() ? robotNow(S) : null;
  return { t: S.w.t, w: S.w, running: S.running, ended: S.ended, cond: S.cond, morning: S.morningId, notifs: S.notifs,
           play: document.getElementById('play').textContent, dayline: (document.getElementById('dayline') || {}).textContent || '',
           hl: ho ? { obj: ho, believed: believedPlace(locOf(S.mem, ho)) } : rn && board.robotPointed() ? { robot: true } : null, beliefs: godView() ? beliefs() : null,
           session: session.id, speed: S.speed, rn: rn ? { text: rn.text, state: rn.state } : null };      // 12/07 (U2): the "Robot now" line, for the world device
}
async function publish() {
  if (pubBusy || !S) return;
  pubBusy = true;
  try {
    const r = await fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chan: CHAN, state: syncState() }) });
    const d = await r.json();
    for (const c of d.cmds || []) applyRemote(c);
  } catch (e) { /* the server is gone for a moment: the board keeps going */ }
  finally { pubBusy = false; }
}
const REMOTE_CLICK = /^(\[data-(cond|morning|speed)="[A-Z0-9]{1,2}"\]|#reset|#autopilot)$/;
function applyRemote(c) {
  if (!c || typeof c !== 'object') return;
  if (c.type !== 'hover') ev('remote', { cmd: c.type, sel: c.sel || null });
  if (c.type === 'play') document.getElementById('play').click();
  else if (c.type === 'move' && OBJECTS[c.obj] && SPOTS[c.spot] && houseApi.canMove()) houseApi.move(c.obj, c.spot);
  else if (c.type === 'hover') board.setHoverObj(OBJECTS[c.obj] || c.obj === 'robot' ? c.obj : null);     // 12/07 (U2): or the robot
  else if (c.type === 'click' && REMOTE_CLICK.test(String(c.sel))) { const el = document.querySelector(c.sel); if (el) el.click(); }
}
window.__applyRemote = applyRemote;
function initWorld() {                         // the laptop: the house and the phone, as the board device sends them
  document.body.className = 'cond-C view-world' + (Q.has('noanim') ? ' noanim' : '');
  const cmd = c => fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chan: CHAN, cmd: c }) }).catch(() => {});
  let lastHover = null;
  initHouse(document.getElementById('house'), {
    canMove: () => !Q.has('study'),
    move: (obj, spot) => cmd({ type: 'move', obj, spot }),
    hover: obj => { if (obj !== lastHover) { lastHover = obj; cmd({ type: 'hover', obj }); } },
  });
  document.getElementById('play').onclick = () => cmd({ type: 'play' });
  document.querySelectorAll('[data-cond]').forEach(b => b.onclick = () => cmd({ type: 'click', sel: '[data-cond="' + b.dataset.cond + '"]' }));
  document.querySelectorAll('[data-morning]').forEach(b => b.onclick = () => cmd({ type: 'click', sel: '[data-morning="' + b.dataset.morning + '"]' }));
  document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => cmd({ type: 'click', sel: '[data-speed="' + b.dataset.speed + '"]' }));
  document.getElementById('reset').onclick = () => cmd({ type: 'click', sel: '#reset' });
  document.getElementById('autopilot').onclick = () => cmd({ type: 'click', sel: '#autopilot' });
  const tb = document.getElementById('topbar'), et = document.getElementById('exptoggle');
  if (et) et.onclick = () => tb.classList.toggle('open');
  const title = document.querySelector('#house .title .sub');
  let shown = -1, sess = null;
  window.__world = { ver: 0, state: null };
  const poll = async () => {
    try {
      const d = await (await fetch('/api/sync?chan=' + CHAN)).json();
      const st = d.state;
      if (title) title.textContent = !st ? 'waiting for the board (open ?view=board on the tablet)' : d.age > 3 ? 'the board has not answered for ' + Math.round(d.age) + ' s' : 'what is really there';
      if (!st) return;
      window.__world = { ver: d.ver, state: st };
      drawHouse(st.w, st.hl, Q.has('study') || Q.get('god') === '0' ? null : st.beliefs || null);     // 12/06 (D3): the marks, as the board device sends them
      setRobotNow(Q.has('study') ? null : st.rn || null);                                              // 12/07 (U2): the "Robot now" line, as sent
      document.getElementById('clock').textContent = fmt(st.t);
      document.getElementById('phoneclock').textContent = fmt(st.t);
      document.getElementById('play').textContent = st.play;
      document.getElementById('play').classList.toggle('running', st.running);
      const dl = document.getElementById('dayline'); if (dl && st.dayline) dl.textContent = st.dayline;
      document.querySelectorAll('[data-cond]').forEach(b => b.classList.toggle('on', b.dataset.cond === st.cond));
      document.querySelectorAll('[data-morning]').forEach(b => b.classList.toggle('on', +b.dataset.morning === st.morning));
      document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === st.speed));
      document.body.classList.toggle('nophone', noPhone(st.morning)); document.body.classList.toggle('freeplay', st.morning === 0 && !Q.has('study'));     // 12/06 (A6): no line about Sam where he cannot be played
      if (st.session !== sess || st.notifs.length !== shown) {     // the phone: rebuilt when a message arrives or the morning restarts
        sess = st.session; shown = st.notifs.length;
        const list = document.getElementById('notifs'); list.innerHTML = '';
        for (const n of st.notifs) {
          const el = document.createElement('div');
          el.className = 'notif' + (n.who === 'todo' ? ' todo' : '') + (n.outcome ? ' outcome-' + n.outcome : ''); el.dataset.who = n.who;
          el.innerHTML = `<span class="t">${fmt(n.t)}</span>` + (n.who === 'todo' ? '<b>Reminder</b> ' : `<b>${n.who === 'robot' ? 'Robot' : String(n.who).replace(/[<&]/g, '')}:</b> `);
          el.appendChild(document.createTextNode(n.text)); list.prepend(el);
        }
      }
    } catch (e) { if (title) title.textContent = 'cannot reach the server'; }
  };
  poll(); setInterval(poll, 150);
}

// ------------------------------------------------------------------ controls
function init() {
  if (Q.has('noanim')) document.body.classList.add('noanim');      // for figures: no animations, no transitions
  if (Q.get('clean') === '1') document.documentElement.classList.add('clean');      // 12/08: for the 5-minute demo: under the house only "Robot now" stays, and the board-vs-house line only when the board is wrong (style.css)
  // touch and pen (12/02): the first finger or pen on the screen switches to bigger targets (or touch=1 from the start)
  if (Q.get('touch') === '1') document.body.classList.add('touch');
  addEventListener('pointerdown', e => { if ((e.pointerType === 'touch' || e.pointerType === 'pen') && !document.body.classList.contains('touch')) { document.body.classList.add('touch'); ev('touch_mode', { via: e.pointerType }); } }, true);
  if (VIEW === 'world') { initWorld(); return; }
  initHouse(document.getElementById('house'), houseApi);
  board.initBoard(document.getElementById('board'), document.getElementById('tray'), document.getElementById('hint'), actions);
  chat.initChat(document.getElementById('chatlog'), document.getElementById('chatform'), document.getElementById('chatinput'), { send: chatSend });
  document.querySelectorAll('[data-cond]').forEach(b => b.onclick = () => { fresh(b.dataset.cond, S.morningId); });
  document.querySelectorAll('[data-morning]').forEach(b => b.onclick = () => { fresh(S.cond, +b.dataset.morning); });
  document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { S.speed = +b.dataset.speed; document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b)); ev('speed', { speed: S.speed }); });
  document.getElementById('play').onclick = () => {
    if (S.ended) return;
    if (Q.has('study') && S.running) return;     // participants cannot pause a measured morning
    if (Q.has('study')) document.getElementById('play').style.visibility = 'hidden';
    document.getElementById('summary').style.display = 'none';
    S.running = !S.running;
    document.getElementById('play').textContent = S.running ? 'Pause' : 'Resume';
    ev(S.running ? 'play' : 'pause');
  };
  document.getElementById('reset').onclick = () => fresh(S.cond, S.morningId);
  document.getElementById('autopilot').onclick = () => { S.autopilot = !S.autopilot; document.getElementById('autopilot').classList.toggle('on', S.autopilot); ev('autopilot', { on: S.autopilot }); };
  addEventListener('keydown', e => {
    if (e.key === ' ' && !['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT'].includes(e.target.tagName)) { e.preventDefault(); document.getElementById('play').click(); }   // also when a line has focus
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA'].includes(e.target.tagName) && S.cond !== 'A') { e.preventDefault(); undo(); }
  });
  const ub = document.getElementById('undo'); if (ub) ub.onclick = () => { if (S.cond !== 'A') undo(); };
  const hb = document.getElementById('help'), hc = document.getElementById('helpcard');      // a cheat sheet of the instruments
  if (hb && hc) hb.onclick = () => { hc.hidden = !hc.hidden; ev('help', { open: !hc.hidden }); };
  if (hc && Q.has('help')) hc.hidden = false;
  addEventListener('keydown', e => { if (e.key === '?' && !['INPUT', 'TEXTAREA'].includes(e.target.tagName) && hc && S.cond !== 'A') { hc.hidden = !hc.hidden; ev('help', { open: !hc.hidden }); } });
  if (Q.has('study')) document.body.classList.add('study');
  // the experimenter's controls live in a drawer (a button in the header, or the ` key), out of a participant's way
  const tb = document.getElementById('topbar'), et = document.getElementById('exptoggle');
  const drawer = open => { tb.classList.toggle('open', open); if (et) et.setAttribute('aria-expanded', String(open)); };
  if (et) et.onclick = () => drawer(!tb.classList.contains('open'));
  addEventListener('keydown', e => { if (e.key === '`' && !Q.has('study') && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) drawer(!tb.classList.contains('open')); });
  addEventListener('pointerdown', e => { if (tb.classList.contains('open') && !e.target.closest('#expdrawer') && !e.target.closest('#exptoggle')) drawer(false); });
  if (Q.has('drawer')) drawer(true);
  if (Q.get('hover')) setInterval(() => board.setHoverObj(Q.get('hover')), 200);      // for figures: brushing on one thing (hover=keys)
  if (Q.has('rects')) setInterval(() => {      // for cropping figures: where the board's writing surface and the panels are (CSS px)
    const r = q => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + e.clientLeft, b.top + e.clientTop, e.clientWidth, e.clientHeight]; };
    document.documentElement.dataset.rects = JSON.stringify({ vw: innerWidth, vh: innerHeight, board: r('#board'), house: r('#house'), phone: r('#phone'), tray: r('#tray'), plan: board.planRect ? board.planRect() : null });
  }, 300);
  // a clicked button gives the focus back, so that Space stays start/pause (and does not press Undo or Reset again)
  document.querySelectorAll('#topbar button, #tray button').forEach(b => b.addEventListener('click', () => b.blur()));
  fresh(Q.get('cond') || 'C', Q.get('morning') != null ? +Q.get('morning') : 1);
  document.getElementById('autopilot').classList.toggle('on', S.autopilot);
  if (Q.has('start')) document.getElementById('play').click();
  if (BATCH) return;                            // simulated-user runs drive the clock themselves
  setInterval(clockTick, 40);
  requestAnimationFrame(frame);
  if (VIEW === 'board') { publish(); setInterval(publish, 150); }
}
init();
window.__S = () => S;
window.__actions = actions;
// for the simulated-user runs (simuser.js) and the tests: start a morning, advance the clock, answer a note, type in the chat
window.__mb = { conf: e => conf(e, S.w.t), fresh: (c, m) => fresh(c, m), advance: h => advance(h), S: () => S, actions, answerSticky: (sid, o) => answerSticky(sid, o), chatSend: t => chatSend(t), undo: () => undo(), draw: () => draw(),
  // the tests read handwriting with a stub, never the model: inkStub(text, alts, delayMs) reads every ink as text (null: cannot read)
  inkStub: (read, alts = [], delay = 0) => { window.__inkStub = async () => { if (delay) await new Promise(r => setTimeout(r, delay)); return read == null ? null : { read, alts, parsed: Object.assign(parseWriteRules(read, S.w.t), { by: 'stub' }) }; }; },
  publish: () => publish(), syncState: () => syncState(),
  godView: () => godView(), beliefs: () => beliefs(),      // 12/06 (D3), for the tests
  robotNow: () => robotNow(S), robotNowOn: () => robotNowOn() };     // 12/07 (U2), for the tests
if (BATCH) import('./simuser.js').then(m => m.run(Q.get('batch')));
if (Q.has('selftest')) import('./selftest.js').then(m => m.selftest(() => S));
if (Q.get('inkstub') && window.__mb) window.__mb.inkStub(Q.get('inkstub'));     // layout work only: handwriting read by a stub that returns this text
if (Q.has('figure')) import('./selftest.js').then(m => Q.get('figure') === 'whiteboard' ? m.figureWhiteboard(() => S) : Q.get('figure') === 'video' ? m.figureVideo(() => S) : Q.get('figure') === 'ink' ? m.figureInk(() => S) : Q.get('figure') === 'show' ? m.figureShow(() => S) : Q.get('figure') === 'teaser' ? m.figureTeaser(() => S) : Q.get('figure') === 'write' ? m.figureWrite(() => S) : Q.get('figure') === 'chatmem' ? m.figureChatMem(() => S) : Q.get('figure').startsWith('drag') ? m.figureDrag(() => S, Q.get('figure')) : Q.get('figure') === 'deepen' ? m.figureDeepen(() => S) : Q.get('figure') === 'instruments' ? import('./sentencetest.js').then(t => t.figureSentences(() => S)) : m.figure(() => S));      // (stage 3: the 12/06 instrument pictures are the stage 2 ones now)
if (Q.has('situations')) import('./selftest.js').then(m => Q.get('situations') === 'words' ? m.situationsWords(() => S, actions) : m.situations(() => S, actions));
// 12/06 (Part D, agent S3): features=views (the tests of the linked views) and viewsfig=... (its screenshots) live in viewstest.js
if (Q.get('features') === 'views' || Q.has('viewsfig')) import('./viewstest.js').then(m => Q.has('viewsfig') ? m.figureViews(() => S) : m.featuresViews(() => S));
// 12/07 (Part L, stage 1): livetest=regress (the scripted mornings, before and after a change of the robot) and livetest=trace
// (each board action while the robot is busy, and what the robot does next) live in livetest.js
if (Q.has('livetest')) import('./livetest.js').then(m => m.livetest(() => S));
// 12/07 (Part M, stage 2): features=instruments (the 12/06 checks, the 12/07 way) and features=sentences live in sentencetest.js
if (['instruments', 'sentences'].includes(Q.get('features'))) import('./sentencetest.js').then(m => Q.get('features') === 'sentences' ? m.featuresSentences(() => S) : m.featuresInstruments(() => S));
if (Q.has('sentfig')) import('./sentencetest.js').then(m => m.figureSentences(() => S));      // its screenshots
// 12/07 (stage 3, Part T and U3): features=malleable (the paper slip, the robot's offers, the consistency rule, the plain
// sentences, the tray's size) and its screenshots (s3fig=...) live in malleabletest.js
if (Q.get('features') === 'malleable' || Q.has('s3fig')) import('./malleabletest.js').then(m => Q.has('s3fig') ? m.figureMalleable(() => S) : m.featuresMalleable(() => S));
// 12/07 (Stage E): features=tray (malleabletest.js): two starters; the three ways "ask Sam" joins the tray; no two alike; ?starters=3
if (Q.get('features') === 'tray') import('./malleabletest.js').then(m => m.featuresTray(() => S));
if (Q.has('features') && !['views', 'instruments', 'sentences', 'malleable', 'tray'].includes(Q.get('features'))) import('./selftest.js').then(m => Q.get('features') === 'whiteboard' ? m.featuresWhiteboard(() => S) : Q.get('features') === 'wait' ? m.featuresWait(() => S, actions) : Q.get('features') === 'late' ? m.featuresLate(() => S) : Q.get('features') === 'chat' ? m.featuresChat(() => S) : Q.get('features') === 'demo' ? m.featuresDemo(() => S) : Q.get('features') === 'questionnaire' ? m.featuresQuestionnaire(() => S) : Q.get('features') === 'keys' ? m.featuresKeys(() => S) : Q.get('features') === 'wizard' ? m.featuresWizard(() => S) : Q.get('features') === 'plan' ? m.featuresPlan(() => S) : Q.get('features') === 'look' ? m.featuresLook(() => S) : Q.get('features') === 'notes' ? m.featuresNotes(() => S) : Q.get('features') === 'ink' ? m.featuresInk(() => S) : Q.get('features') === 'show' ? m.featuresShow(() => S) : Q.get('features') === 'touch' ? m.featuresTouch(() => S) : Q.get('features') === 'sync' ? m.featuresSync(() => S) : Q.get('features') === 'deepen' ? m.featuresDeepen(() => S) : Q.get('features') === 'deepen2' ? m.featuresDeepen2(() => S) : Q.get('features') === 'magnets' ? m.featuresMagnets(() => S) : Q.get('features') === 'instruments' ? m.featuresInstruments(() => S) : m.features(() => S));
if (Q.has('magnettest')) import('./magnets.js').then(m => m.modelTest(() => S, actions));     // 12/06: ONLINE, three model calls (one with =words)
if (Q.has('stickytest')) import('./selftest.js').then(m => m.stickytest(OFFLINE));
if (Q.has('fuzz')) import('./selftest.js').then(m => m.fuzz(() => S));
if (Q.has('parsetest')) import('./selftest.js').then(m => m.parsetest(() => S, OFFLINE));
if (Q.has('wordtest')) import('./wordtest.js').then(m => m.wordtest());
if (Q.has('inktrial')) import('./selftest.js').then(m => m.inkTrial());
if (Q.has('inktiming')) import('./selftest.js').then(m => m.inkTiming());
if (Q.has('inkstress')) import('./selftest.js').then(m => m.inkStress(() => S));     // 12/03: Hershey stress test (ONLINE, one call per note)
