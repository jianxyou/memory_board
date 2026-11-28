// The robot: works through the to-do list by the times on it, walking the house and acting on its memory.
// In conditions A and C it asks when an entry it is about to act on is doubtful (A: in the chat, C: a sticky note);
// in B it never asks and acts on what the board says, so keeping the board right is up to you.
import { SPOTS, ROOMS, ROOM_IDS, OBJECTS, roomCenter, routeLength, goTo, step, perceive, atSpot, fmt } from './world.js';
const SEARCHABLE = Object.keys(SPOTS).filter(k => k !== 'living.plants');
import { locOf, orders, observe, doubtful, conf, hasWord } from './memory.js';

const ACT_MIN = 1;                    // minutes to water the plants, or to look around a room

export function makeAgent(cond, idle) {
  return { cond, idle, task: null, phase: null, target: null, searched: [], asked: new Set(), busyUntil: 0, from: null, idleSpot: null, events: [] };
}

function emit(a, type, data) { a.events.push(Object.assign({ type }, data)); }

function travel(w, from, spot) { return routeLength(from, [SPOTS[spot].x, SPOTS[spot].y]) / w.robot.speed; }

function estimate(w, mem, e) {        // minutes the task will take from where the robot is
  const here = [w.robot.x, w.robot.y];
  if (e.verb !== 'bring') return travel(w, here, e.to) + ACT_MIN;
  const l = locOf(mem, e.obj);
  const src = l && l.spot && l.spot !== 'robot' ? l.spot : null;
  if (!src) return 25;
  const s = SPOTS[src];
  return travel(w, here, src) + routeLength([s.x, s.y], [SPOTS[e.to].x, SPOTS[e.to].y]) / w.robot.speed;
}

const pending = (e) => !e.done && !e.cancelled && !e.erased && !e.failed && !(hasWord(e, 'hold') && !e.released);   // 'wait for me': not until tapped

function pick(a, w, mem) {
  const t = w.t;
  const cands = orders(mem).filter(pending).filter(e => e.verb === 'look' || e.due == null || t >= e.due - estimate(w, mem, e) - (e.by ? 3 : 1));
  cands.sort((x, y) => (x.verb === 'look' ? -1 : 0) - (y.verb === 'look' ? -1 : 0) || (x.red ? -1 : 0) - (y.red ? -1 : 0) || (x.due ?? 0) - (y.due ?? 0));   // red marker first
  return cands[0] || null;
}

function askCtx(mem, task, t, about) {
  if (about !== 'order') {                    // the doubt is where a thing is
    const l = locOf(mem, task.obj);
    return { kind: 'loc', id: l.id, obj: l.obj, label: OBJECTS[l.obj].label, plural: !!OBJECTS[l.obj].plural, task: task.text, missing: about === 'missing' || !l.spot,
             spot: l.spot, spotLabel: l.spot ? SPOTS[l.spot].label : '', room: l.spot ? SPOTS[l.spot].room : null,
             ago: Math.round(t - l.seenAt), glimpsed: l.clarity < 0.9, notRooms: (l.notAt || []).map(s => SPOTS[s].room),
             notLabels: (l.notAt || []).map(s => SPOTS[s].label).join(', ') };
  }
  return { kind: 'order', id: task.id, text: task.text, when: fmt(task.due), source: task.source, who: task.who, told: fmt(task.toldAt), ago: Math.round(t - task.toldAt) };
}

// about: 'loc' (is the thing still where I think?), 'missing' (where is it?), 'order' (is this task still on?)
function maybeAsk(a, mem, task, t, about) {
  const target = about === 'order' ? task : locOf(mem, task.obj);
  const told = hasWord(target, 'ask') || (about !== 'order' && hasWord(task, 'ask'));   // an 'ask me first' magnet: ask, in B too
  if (a.cond === 'B' && !told) return;
  const key = (about === 'missing' ? 'missing:' : '') + target.id;
  if (a.asked.has(key)) return;
  if (about !== 'missing' && !doubtful(target, t) && !told) return;
  a.asked.add(key);
  emit(a, 'ask', { ctx: askCtx(mem, task, t, about), forTask: task.id });
}

function startTask(a, w, mem, e) {
  a.task = e.id; a.searched = []; a.target = null; a.busyUntil = 0;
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
    if (l && l.spot && l.spot !== 'robot') maybeAsk(a, mem, e, w.t, 'loc');
    else maybeAsk(a, mem, e, w.t, 'missing');
  } else {
    a.phase = 'go'; a.target = e.to; goTo(w, e.to);
  }
}

function nextSearchSpot(a, w, mem, obj) {       // the nearest place it has not looked at on this task
  const l = locOf(mem, obj), not = new Set((l.notAt || []).concat(a.searched));
  const here = [w.robot.x, w.robot.y];
  const left = SEARCHABLE.filter(k => !not.has(k));
  left.sort((x, y) => routeLength(here, [SPOTS[x].x, SPOTS[x].y]) - routeLength(here, [SPOTS[y].x, SPOTS[y].y]));
  return left[0] || null;
}

function finish(a, e, w, ok, why) {
  if (ok) { e.done = true; e.doneAt = w.t; emit(a, 'done', { id: e.id, text: e.text }); }
  else { e.failed = why; emit(a, 'failed', { id: e.id, text: e.text, why }); }
  a.task = null; a.phase = null; a.target = null;
}

export function tick(a, w, mem, dt) {
  mem.t = w.t;
  const arrived = step(w, dt);
  // the robot sees; its memory follows
  const obs = perceive(w);
  for (const c of observe(mem, obs, w.t)) emit(a, 'saw', { what: c.what, obj: c.e.obj, spot: c.e.spot });
  if (a.task) for (const k of obs.checked) if (!a.searched.includes(k)) a.searched.push(k);   // places seen while on this task

  let e = a.task ? mem.entries.find(x => x.id === a.task) : null;
  if (e && (e.cancelled || e.erased)) {
    emit(a, 'abandon', { id: e.id, text: e.text, why: e.erased ? 'erased' : 'crossed out' });
    if (w.robot.carrying && a.from) { a.phase = 'putback'; a.target = a.from; goTo(w, a.from); a.task = null; e = null; }
    else { a.task = null; a.phase = null; e = null; }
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
  if (a.phase === 'go' && atSpot(w, e.to)) { a.phase = 'act'; a.busyUntil = w.t + ACT_MIN; }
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
    let want = l && l.spot && l.spot !== 'robot' ? l.spot : null;
    if (!want) {                                // not where it thought: search place by place, and ask (A, C)
      maybeAsk(a, mem, e, w.t, 'missing');
      if (!a.target || !a.target.startsWith('search:') || a.searched.includes(a.target.slice(7))) {
        const spot = nextSearchSpot(a, w, mem, obj);
        if (!spot) return finish(a, e, w, false, 'could not find the ' + OBJECTS[obj].label);
        a.target = 'search:' + spot; goTo(w, spot);
        emit(a, 'search', { obj, room: ROOMS[SPOTS[spot].room].label.toLowerCase(), spot });
      }
      return;
    }
    if (a.target !== want) {
      if (a.target) emit(a, 'reroute', { obj, from: a.target, to: want, why: l.source === 'user' ? 'you moved it on the board' : 'saw it' });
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
