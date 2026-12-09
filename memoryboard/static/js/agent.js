// The robot: works through the to-do list by the times on it, walking the house and acting on its memory.
// In conditions A and C it asks when an entry it is about to act on is doubtful (A: in the chat, C: a sticky note);
// in B it never asks and acts on what the board says, so keeping the board right is up to you.
import { SPOTS, ROOMS, ROOM_IDS, OBJECTS, roomCenter, routeLength, goTo, step, perceive, atSpot, fmt } from './world.js';
const SEARCHABLE = Object.keys(SPOTS).filter(k => k !== 'living.plants');
import { locOf, orders, observe, doubtful, conf, hasWord, wordOf, magValue } from './memory.js';

const ACT_MIN = 1;                    // minutes to water the plants, or to look around a room
// 12/06: how long Sam takes to answer a question the robot sends to Sam (an "ask Sam" magnet), in simulated minutes. Before a
// to-do with "ask Sam" on it, the robot asks this long (plus a minute) before it would set off, so the answer is back in time.
export const SAM_WAIT = 2;
// after asking about a line, how many minutes the robot stands still waiting for the answer before it acts on what it has
// (0, the default, is the prototype's behaviour: it asks and carries on). Set with ?wait=3; a design parameter of the simulation.
// waitOn: 'all' (every question) or 'order' (only "is this task still on?": the robot does not wait before going to look for
// a thing, since walking there is itself a way to check)
export const AGENT = { wait: 0, waitOn: 'all', swap: true, askMissing: false, park: false };     // park (12/09, ?nosam=1): a thing is not where the board says: the robot leaves its note, puts that to-do aside and goes on with other things, until the board says where the thing is again (you, or what the robot sees)     // swap (12/07, L2): earliest due first when needed (pick); ?swap=0 turns it off, for comparisons

export function makeAgent(cond, idle) {
  return { cond, idle, task: null, phase: null, target: null, searched: [], asked: new Set(), busyUntil: 0, from: null, idleSpot: null, events: [],
           otherOpen: {} };              // 12/06: questions sent to Sam and not answered yet, by line id ({t, key, who})
}

function emit(a, type, data) { a.events.push(Object.assign({ type }, data)); }

function travel(w, from, spot) { return routeLength(from, [SPOTS[spot].x, SPOTS[spot].y]) / w.robot.speed; }

// where the robot believes a thing is, or null if it does not know: no place, in its hand, or rubbed out on the board
// (a rubbed-out where line is forgotten: the robot searches until it sees the thing again, and then the line comes back)
export const knownSpot = l => l && !l.erased && l.spot && l.spot !== 'robot' ? l.spot : null;

function estimate(w, mem, e) {        // minutes the task will take from where the robot is
  const here = [w.robot.x, w.robot.y];
  if (e.verb !== 'bring') return travel(w, here, e.to) + ACT_MIN;
  const l = locOf(mem, e.obj);
  const src = knownSpot(l);
  if (!src) return 25;
  const s = SPOTS[src];
  return travel(w, here, src) + routeLength([s.x, s.y], [SPOTS[e.to].x, SPOTS[e.to].y]) / w.robot.speed;
}

// 'wait for me': not until tapped; 'Sam does it' (a person magnet): the robot leaves it to Sam
const pending = (e) => !e.done && !e.cancelled && !e.erased && !e.failed && !(hasWord(e, 'hold') && !e.released) && !hasWord(e, 'other_does');
// a to-do with "ask Sam" on it waits until the robot has asked Sam and Sam has answered
const waitsForOther = (a, e) => hasWord(e, 'ask_other') && (!a.asked.has('other:' + e.id) || !!(a.otherOpen && a.otherOpen[e.id]));

// "ask Sam" on a to-do: the robot asks Sam a little before it would set off (even while busy with something else), so that
// the answer is back in time
function askOthersAhead(a, w, mem) {
  const t = w.t;
  for (const e of orders(mem)) {
    if (!hasWord(e, 'ask_other') || !pending(e) || a.asked.has('other:' + e.id) || a.task === e.id) continue;
    if (e.due == null || t >= e.due - estimate(w, mem, e) - (e.by ? 3 : 1) - SAM_WAIT - 1) maybeAsk(a, mem, e, t, 'order');
  }
}

// 12/07 (L2): how long a to-do takes from a given point (estimate() is the same from where the robot stands)
function estimateFrom(w, mem, e, from) {
  if (e.verb !== 'bring') return travel(w, from, e.to) + ACT_MIN;
  if (w.robot.carrying && w.robot.carrying === e.obj) return travel(w, from, e.to);
  const src = knownSpot(locOf(mem, e.obj));
  if (!src) return 25;
  const s = SPOTS[src];
  return travel(w, from, src) + routeLength([s.x, s.y], [SPOTS[e.to].x, SPOTS[e.to].y]) / w.robot.speed;
}
// a to-do the robot finishes at its time and not before: a bring without "by" waits at the place (tickBring), and so does a
// to-do with an "at" time magnet, or a check a time magnet set
const waitsForDue = e => e.due != null && (e.verb === 'bring' ? !e.by : (hasWord(e, 'at') || (e.mag && e.verb === 'look')));

function pick(a, w, mem) {
  const t = w.t;
  // a look to-do is done at once (a loop round a room), unless a time magnet set it ("go and check it at 10:30": e.mag)
  const aside = e => AGENT.park && a.parked && a.parked.has(e.id) && e.verb === 'bring' && w.robot.carrying !== e.obj && !knownSpot(locOf(mem, e.obj));     // 12/09: put aside until the board says where the thing is
  const open = orders(mem).filter(pending).filter(e => !waitsForOther(a, e)).filter(e => !aside(e));
  const cands = open.filter(e => (e.verb === 'look' && !e.mag) || e.due == null || t >= e.due - estimate(w, mem, e) - (e.by ? 3 : 1));
  cands.sort((x, y) => (x.verb === 'look' ? -1 : 0) - (y.verb === 'look' ? -1 : 0) || (x.red ? -1 : 0) - (y.red ? -1 : 0) || (x.due ?? 0) - (y.due ?? 0));   // red marker first
  const c = cands[0] || null;
  // 12/07 (L2): the earliest due first when the later one would make it late. Before starting c, if another open to-do is due
  // earlier and could not be done in time once c is finished (c's errand, and its wait for its time, then the way from c's
  // place), the robot does that one first, even though its own time to set off has not come. (Before this, a robot near the
  // kitchen at 10:14 took the 10:30 laptop, waited at the bed until 10:30, and brought the 10:20 mug at 10:36.)
  // Not when c is a look done at once, and not for a to-do of a lower rank than c (c red, the other not). And only when c, done
  // after it, is still no more than SWAP_SLACK minutes late: otherwise the swap only moves the lateness from one to-do to the
  // other (morning 3 untouched: the 10:35 laundry first would make the 10:40 trash 8 minutes late; it keeps its old order).
  // A "by" time is a deadline: then c must still be done a minute before it (morning 1: Sam's 10:15 plants do not go before
  // "keys to the front door by 10:20").
  if (!AGENT.swap || !c || c.due == null || (c.verb === 'look' && !c.mag)) return c;
  const here = [w.robot.x, w.robot.y], at = sp => [SPOTS[sp].x, SPOTS[sp].y];
  const done = (e, from, t0) => Math.max(t0 + estimateFrom(w, mem, e, from), waitsForDue(e) ? e.due : -Infinity);
  const cDone = done(c, here, t);
  const late = open.filter(e => e !== c && e.due != null && e.due < c.due && !(e.verb === 'look' && !e.mag) && (e.red || !c.red) && SPOTS[e.to] && SPOTS[c.to] &&
                                cDone + estimateFrom(w, mem, e, at(c.to)) > e.due && done(c, at(e.to), done(e, here, t)) <= c.due + (c.by ? -1 : SWAP_SLACK))
                   .sort((x, y) => x.due - y.due);
  return late[0] || c;
}
const SWAP_SLACK = 5;      // minutes; the same margin the scripted mornings give the to-do that stays as written (scenarios.js steady.by)

function askCtx(mem, task, t, about) {
  if (about !== 'order') {                    // the doubt is where a thing is
    const l = locOf(mem, task.obj), sp = knownSpot(l);
    return { kind: 'loc', id: l.id, obj: l.obj, label: OBJECTS[l.obj].label, plural: !!OBJECTS[l.obj].plural, task: task.text, missing: about === 'missing' || !sp,
             spot: sp, spotLabel: sp ? SPOTS[sp].label : '', room: sp ? SPOTS[sp].room : null,
             ago: Math.round(t - l.seenAt), glimpsed: l.clarity < 0.9, notRooms: (l.notAt || []).map(s => SPOTS[s].room),
             notLabels: (l.notAt || []).map(s => SPOTS[s].label).join(', ') };
  }
  return { kind: 'order', id: task.id, text: task.text, when: fmt(task.due), source: task.source, who: task.who, told: fmt(task.toldAt), ago: Math.round(t - task.toldAt) };
}

// about: 'loc' (is the thing still where I think?), 'missing' (where is it?), 'order' (is this task still on?)
function maybeAsk(a, mem, task, t, about) {
  const target = about === 'order' ? task : locOf(mem, task.obj);
  const told = hasWord(target, 'ask') || (about !== 'order' && hasWord(task, 'ask'));   // an 'ask me first' magnet: ask, in B too
  // 12/06: an "ask Sam" magnet on the line: the question goes to Sam, not to you (in B too). On a where line, when the robot
  // doubts it (or the thing is missing); on a to-do, always before doing it (askOthersAhead)
  const other = wordOf(target, 'ask_other');
  if (a.cond === 'B' && !told && !other && !(AGENT.askMissing && about === 'missing')) return;      // 12/08: ?nosam=1: on the board, the robot asks you only when a thing is not where the board says
  const key = (other ? 'other:' : '') + (about === 'missing' ? 'missing:' : '') + target.id;
  if (a.asked.has(key)) return;
  if (about !== 'missing' && !doubtful(target, t) && !told && !(other && about === 'order')) return;
  a.asked.add(key);
  if (other) {
    const who = magValue(target, 'ask_other') || 'Sam';
    (a.otherOpen = a.otherOpen || {})[target.id] = { t, key, who };
    emit(a, 'ask_other', { ctx: askCtx(mem, task, t, about), forTask: task.id, key, who });
    return;
  }
  emit(a, 'ask', { ctx: askCtx(mem, task, t, about), forTask: task.id, key });     // key: undoing the answer lets it ask again
  if (AGENT.wait > 0 && (AGENT.waitOn === 'all' || about === 'order')) a.waitFor = { id: target.id, until: t + AGENT.wait, toldAt: target.toldAt, seenAt: target.seenAt, source: target.source, spot: target.spot };
}

// feedforward: when the robot will set off for a to-do (if its time were 'due'), from where it stands now
export function departTime(w, mem, e, due = e.due) {
  if (due == null || e.done || e.cancelled) return null;
  return due - estimate(w, mem, e) - (e.by ? 3 : 1);
}

function startTask(a, w, mem, e) {
  a.task = e.id; a.searched = []; a.target = null; a.busyUntil = 0; a.firstDone = false;
  if (a.parked) a.parked.delete(e.id);
  a.taskDue = e.due;                     // 12/07 (L1): the time the to-do had when the robot took it on (tick: slid later since?)
  emit(a, 'task_start', { id: e.id, text: e.text, due: e.due });
  const before = a.asked.size;
  if (e.verb === 'bring' && !locOf(mem, e.obj)) return;          // nothing to fetch; tickBring gives up on it
  if (e.source === 'other' || hasWord(e, 'ask')) maybeAsk(a, mem, e, w.t, 'order');   // a stale request from someone else, or 'ask me first'
  const askedOrder = a.asked.size > before;                          // one question at a time: whether, then where
  if (e.verb === 'bring') {
    const l = locOf(mem, e.obj);
    if (w.robot.carrying === e.obj) { a.phase = 'deliver'; a.target = e.to; goTo(w, e.to); return; }
    a.phase = 'fetch';
    if (askedOrder) return;
    if (knownSpot(l)) maybeAsk(a, mem, e, w.t, 'loc');
    else maybeAsk(a, mem, e, w.t, 'missing');
  } else {
    // "go and check it at 10:30" (a time magnet on a where line): look where the line says the thing is now
    const co = e.checkObj || (e.verb === 'look' && e.obj);       // (a loop round a where line, Part A, sets obj on its look to-do)
    if (co && locOf(mem, co)) { const sp = knownSpot(locOf(mem, co)); if (sp && sp !== e.to) e.to = sp; }
    a.phase = 'go'; a.target = e.to; goTo(w, e.to);
  }
}

// the nearest place it has not looked at on this task; a room magnet read as "look there first" (on the to-do, then on the
// where line) puts that room's places first
function nextSearchSpot(a, w, mem, obj, task) {
  const l = locOf(mem, obj), not = new Set((l.notAt || []).concat(a.searched));
  const here = [w.robot.x, w.robot.y];
  const first = [magValue(task, 'look_first'), magValue(l, 'look_first')].filter(Boolean);
  const rank = k => { const i = first.indexOf(SPOTS[k].room); return i < 0 ? first.length : i; };
  const left = SEARCHABLE.filter(k => !not.has(k));
  left.sort((x, y) => rank(x) - rank(y) || routeLength(here, [SPOTS[x].x, SPOTS[x].y]) - routeLength(here, [SPOTS[y].x, SPOTS[y].y]));
  return left[0] || null;
}
// the order in which the robot would look in a room for a thing, from where it stands (for the magnets' consequence lines)
export function searchOrder(w, mem, obj, room, searched = []) {
  const l = locOf(mem, obj), not = new Set(((l && l.notAt) || []).concat(searched)), here = [w.robot.x, w.robot.y];
  return SEARCHABLE.filter(k => SPOTS[k].room === room && !not.has(k))
    .sort((x, y) => routeLength(here, [SPOTS[x].x, SPOTS[x].y]) - routeLength(here, [SPOTS[y].x, SPOTS[y].y]));
}

function finish(a, e, w, ok, why) {
  if (ok) { e.done = true; e.doneAt = w.t; emit(a, 'done', { id: e.id, text: e.text }); }
  else { e.failed = why; emit(a, 'failed', { id: e.id, text: e.text, why }); }
  a.task = null; a.phase = null; a.target = null;
}

export function tick(a, w, mem, dt) {
  mem.t = w.t;
  if (a.waitFor) {                            // waiting for an answer to its question (AGENT.wait > 0)
    const x = mem.entries.find(z => z.id === a.waitFor.id);
    const answered = !x || x.cancelled || x.erased || x.toldAt !== a.waitFor.toldAt || x.seenAt !== a.waitFor.seenAt || x.source !== a.waitFor.source || x.spot !== a.waitFor.spot;
    if (!answered && w.t < a.waitFor.until) { if (!a.waitFor.said) { a.waitFor.said = true; emit(a, 'wait_answer', { id: a.waitFor.id }); } return; }
    emit(a, 'wait_over', { id: a.waitFor.id, answered });
    a.waitFor = null;
  }
  const arrived = step(w, dt);
  // the robot sees; its memory follows
  const obs = perceive(w);
  for (const c of observe(mem, obs, w.t)) emit(a, 'saw', { what: c.what, obj: c.e.obj, spot: c.e.spot });
  if (a.task) for (const k of obs.checked) if (!a.searched.includes(k)) a.searched.push(k);   // places seen while on this task

  askOthersAhead(a, w, mem);
  let e = a.task ? mem.entries.find(x => x.id === a.task) : null;
  if (e && (e.cancelled || e.erased || hasWord(e, 'other_does') || e.done)) {      // 12/06: "Sam does it" stuck on the to-do it is doing: it stops; e.done here (S1): you ticked it done already
    const od = magValue(e, 'other_does');          // 12/07 (Part M): "I do it" is the same magnet with you as the person
    emit(a, 'abandon', { id: e.id, text: e.text, why: e.erased ? 'erased' : e.cancelled ? 'crossed out' : e.done ? 'done already' : od === 'me' ? 'you do it' : (od || 'someone else') + ' does it' });
    if (w.robot.carrying && a.from) { a.phase = 'putback'; a.target = a.from; goTo(w, a.from); a.task = null; e = null; }
    else { a.task = null; a.phase = null; e = null; }
  }
  // 12/07 (L1, the live loop): the to-do in progress was changed on the board before the robot has its thing in hand (or has
  // started at its place). "Wait for me" stuck on it: the robot stops and leaves it until you tap the line. Slid to a later
  // time: the robot leaves it for later if, for the new time, it would not have set off yet (and nothing else makes it pick
  // the same to-do again now). Once the thing is in its hand it goes on as before: deepen_1207/live_table.md, judgement calls.
  if (e && a.phase !== 'act' && !(e.verb === 'bring' && w.robot.carrying === e.obj)) {
    const release = type => { emit(a, type, { id: e.id, text: e.text, due: e.due }); a.task = null; a.phase = null; a.target = null; a.waiting = false; e = null; };
    if (hasWord(e, 'hold') && !e.released) release('hold');
    else if (e.due != null && a.taskDue != null && e.due > a.taskDue && w.t < departTime(w, mem, e) && pick(a, w, mem) !== e) release('postpone');
    else if (e.due !== a.taskDue) a.taskDue = e.due;
  }
  if (a.phase === 'putback') {
    if (atSpot(w, a.target)) { const o = w.robot.carrying; w.objects[o] = a.target; w.robot.carrying = null; locOf(mem, o).spot = a.target; locOf(mem, o).seenAt = w.t; locOf(mem, o).how = 'seen'; a.phase = null; a.target = null; }
    return;
  }
  if (!e) {
    const next = pick(a, w, mem);
    if (next) { startTask(a, w, mem, next); e = next; }
  }
  if (!e) {                                   // idle chores
    const chore = a.idle.filter(c => c[0] <= w.t).pop();
    if (chore && a.idleSpot !== chore[1]) { a.idleSpot = chore[1]; goTo(w, chore[1]); emit(a, 'idle', { what: chore[2] }); }
    return;
  }
  a.idleSpot = null;
  if (e.verb === 'bring') return tickBring(a, w, mem, e);
  // water / look: go there, spend a minute, done
  if (a.phase === 'go' && atSpot(w, e.to)) {
    // 12/06: a time magnet read as "at 10:30, not before", or a check a time magnet set ("go and check it at 10:30")
    if ((hasWord(e, 'at') || (e.mag && e.verb === 'look')) && e.due != null && w.t < e.due - 0.5) {
      if (!a.waiting) { a.waiting = true; emit(a, 'wait', { id: e.id, until: e.due }); }
      return;
    }
    a.waiting = false; a.phase = 'act'; a.busyUntil = w.t + ACT_MIN;
  }
  if (a.phase === 'act' && w.t >= a.busyUntil) {
    if (e.verb === 'water') { w.plants.wateredByRobot++; emit(a, 'watered', { overwatered: w.plants.wateredBySam }); }
    finish(a, e, w, true);
  }
}

function tickBring(a, w, mem, e) {
  const obj = e.obj, l = locOf(mem, obj);
  if (!obj || !l) return finish(a, e, w, false, 'there is no such thing in the house');   // never reached from the board; a guard
  if (a.phase === 'fetch') {
    if (w.robot.carrying === obj) { a.phase = 'deliver'; a.target = e.to; goTo(w, e.to); return; }
    let want = knownSpot(l);
    // 12/06: a room magnet on the to-do, read as "look there first": the robot looks in that room before going to the place
    // the where line gives (unless that place is in the room); once it has looked at every place there, it goes on as usual
    const first = magValue(e, 'look_first');
    if (first && !a.firstDone && !(want && SPOTS[want].room === first)) {
      const spot = searchOrder(w, mem, obj, first, a.searched)[0];
      if (spot) {
        if (a.target !== 'search:' + spot) { a.target = 'search:' + spot; goTo(w, spot); emit(a, 'search', { obj, room: ROOMS[first].label.toLowerCase(), spot, first: true }); }
        return;
      }
      a.firstDone = true; a.target = null;
    }
    if (!want) {                                // not where it thought: search place by place, and ask (A, C)
      maybeAsk(a, mem, e, w.t, 'missing');
      if (AGENT.park) {                         // 12/09: no search: the note is on the board; this to-do waits, and the robot goes on with other things
        (a.parked = a.parked || new Set()).add(e.id);
        emit(a, 'park', { id: e.id, text: e.text, obj });
        a.task = null; a.phase = null; a.target = null; a.waiting = false;
        return;
      }
      if (!a.target || !a.target.startsWith('search:') || a.searched.includes(a.target.slice(7))) {
        const spot = nextSearchSpot(a, w, mem, obj, e);
        if (!spot) return finish(a, e, w, false, 'could not find the ' + OBJECTS[obj].label);
        a.target = 'search:' + spot; goTo(w, spot);
        emit(a, 'search', { obj, room: ROOMS[SPOTS[spot].room].label.toLowerCase(), spot });
      }
      return;
    }
    if (a.target !== want) {
      if (a.target) emit(a, 'reroute', { obj, from: a.target, to: want, why: l.source === 'user' ? 'you moved it on the board' : l.source === 'other' ? (l.who || 'someone') + ' said where it is' : 'saw it' });
      a.target = want; goTo(w, want);
    }
    if (atSpot(w, want)) {
      if (w.objects[obj] === want) {
        w.objects[obj] = 'robot'; w.robot.carrying = obj; a.from = want;
        l.spot = 'robot'; l.seenAt = w.t; l.source = 'robot'; l.clarity = 1;
        emit(a, 'picked', { obj, spot: want });
        a.phase = 'deliver'; a.target = e.to; goTo(w, e.to);
      }
      // otherwise observe() has already marked it missing; the next tick starts the search
    }
    return;
  }
  if (a.phase === 'deliver' && atSpot(w, e.to)) {
    if (!e.by && e.due != null && w.t < e.due - 0.5) {     // an "at" task: wait for its time
      if (!a.waiting) { a.waiting = true; emit(a, 'wait', { id: e.id, until: e.due }); }
      return;
    }
    a.waiting = false;
    w.objects[obj] = e.to; w.robot.carrying = null;
    (w.placed[obj] = w.placed[obj] || []).push({ spot: e.to, t: w.t });
    l.spot = e.to; l.seenAt = w.t; l.source = 'robot'; l.clarity = 1; l.notAt = []; l.how = 'seen';
    emit(a, 'placed', { obj, spot: e.to });
    finish(a, e, w, true);
  }
}

// Feedforward of the whole plan: what the robot intends to do over the next minutes, given what it remembers. The robot
// is run forward on a copy of its memory, in a copy of the house in which every thing is where the robot believes it is
// (so the forecast shows its intentions, not what will really happen), with an optional hypothetical edit applied first.
// Returns, per to-do id, when the robot expects to start and finish it, and when it would ask.
// 12/06: edit {kind: 'entries', entries} runs the plan on a whole changed copy of the memory (a magnet's reading, tried out);
// a question sent to Sam is taken as answered "still as the board says" SAM_WAIT minutes later; asks carry to: who was asked.
export function forecast(a, w, mem, minutes = 30, edit = null) {
  const m2 = { t: mem.t, entries: JSON.parse(JSON.stringify(edit && edit.kind === 'entries' ? edit.entries : mem.entries)) };
  if (edit && edit.kind === 'move') { const l = locOf(m2, edit.obj); if (l && l.spot !== 'robot') { l.spot = edit.spot; l.source = 'user'; l.seenAt = w.t; l.clarity = 1; l.erased = false; } }
  if (edit && edit.kind === 'due') { const e = m2.entries.find(x => x.id === edit.id); if (e) e.due = edit.due; }
  const w2 = JSON.parse(JSON.stringify(w));
  w2.objects = {};
  for (const e of m2.entries) if (e.kind === 'loc' && !e.erased && e.spot) w2.objects[e.obj] = e.spot;
  if (w.robot.carrying) w2.objects[w.robot.carrying] = 'robot';
  w2.sam = null;
  const a2 = Object.assign({}, a, { asked: new Set(a.asked), parked: new Set(a.parked || []), searched: [...a.searched], events: [], waitFor: null, otherOpen: Object.assign({}, a.otherOpen || {}) });
  const out = {}, asks = [], end = Math.min(w.t + minutes, 11 * 60);
  const rec = id => (out[id] = out[id] || {});
  for (let guard = 0; w2.t < end && guard < 4000; guard++) {
    w2.t += 0.1;
    for (const [id, q] of Object.entries(a2.otherOpen)) if (w2.t >= q.t + SAM_WAIT) delete a2.otherOpen[id];   // Sam's answer, assumed "as the board says"
    tick(a2, w2, m2, 0.1);
    for (const ev of a2.events.splice(0)) {
      if (ev.type === 'task_start') rec(ev.id).start = rec(ev.id).start ?? w2.t;
      else if (ev.type === 'done') rec(ev.id).done = w2.t;
      else if (ev.type === 'failed') rec(ev.id).failed = w2.t;
      else if (ev.type === 'ask') asks.push({ t: w2.t, id: ev.ctx.id, to: null });
      else if (ev.type === 'ask_other') asks.push({ t: w2.t, id: ev.ctx.id, to: ev.who });
    }
  }
  return { tasks: out, asks, until: end };
}
