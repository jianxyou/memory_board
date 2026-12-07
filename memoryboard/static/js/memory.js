// The robot's memory. Every entry is one line on the board (or one message in the chat condition).
//   loc:   where the robot thinks a thing is.     source robot (it saw it) | user (you told it)
//   order: something to do at a time.            source user (you wrote it) | other (someone told the robot)
// Confidence decays with time since the robot saw the thing (or was told); a magnet (pin) stops the decay.
import { OBJECTS, SPOTS, ROOMS, fmt } from './world.js';

export let ASK_BELOW = 0.5;            // the robot doubts an entry below this (settable for the simulated-user runs: ?ask=0.4)
export function setAskBelow(v) { if (v > 0 && v < 1) ASK_BELOW = v; }
const OTHER_TAU = 40;                  // an order passed on by someone else goes stale after about this long

let nextId = 1;
export function resetIds() { nextId = 1; }
export function makeMemory(t0, morning) {
  const m = { entries: [], t: t0 };
  for (const [obj, [seenAt, clarity]] of Object.entries(morning.seen))
    m.entries.push({ id: 'loc:' + obj, kind: 'loc', obj, spot: morning.objects[obj], seenAt, clarity, source: 'robot', notAt: [], pinned: false, erased: false });
  for (const o of morning.orders) addOrder(m, Object.assign({}, o));
  return m;
}

export function addOrder(m, o) {
  const e = Object.assign({ id: 'ord:' + (nextId++), kind: 'order', by: false, cancelled: false, erased: false, done: false, doneAt: null, pinned: false,
                            red: false, failed: null, toldAt: m.t }, o);
  m.entries.push(e);
  return e;
}
export const get = (m, id) => m.entries.find(e => e.id === id);
export const locOf = (m, obj) => m.entries.find(e => e.kind === 'loc' && e.obj === obj);
export const live = m => m.entries.filter(e => !e.erased);
export const orders = m => live(m).filter(e => e.kind === 'order');

// words written on a magnet stuck to a line: a standing instruction for that line (AI-Instruments: a prompt made an instrument)
//   ask: ask me before acting on this line; hold: do not act on it until I tap it; fresh: it is right, do not doubt it
// 12/06 (magnets.js): a magnet's `effect` is the key of the reading it carries; besides the three above, a person, a room or
// a time magnet may carry ask_other, moves_often, other_does, room_now, look_first, hold_until, check_at, by, at
export const hasWord = (e, effect) => !!(e && e.words && e.words.some(w => w.effect === effect));
export const wordOf = (e, effect) => (e && e.words && e.words.find(w => w.effect === effect)) || null;
// the value a content magnet holds for a reading (the room of look_first, the time of hold_until, the person of ask_other);
// for written words, what they hold ("ask Sam": Sam)
export const magValue = (e, effect) => { const w = wordOf(e, effect), c = w && w.content; return c ? (c.means ? c.means.value : c.value) : null; };
// how fast a where line fades: "Sam moves it often" halves the time
const locTau = e => OBJECTS[e.obj].tau * (e.source === 'user' ? 1.5 : 1) * (hasWord(e, 'moves_often') ? 0.5 : 1);
// "hold until 10:30": the line is not doubted before that time, and its fading starts from then
const holdFrom = e => { const h = magValue(e, 'hold_until'); return h != null && h > e.seenAt ? h : e.seenAt; };

export function conf(e, t) {
  if (e.pinned || hasWord(e, 'fresh')) return 1;
  if (e.kind === 'loc') {
    if (!e.spot || e.spot === 'robot') return e.spot === 'robot' ? 1 : 0;
    return Math.exp(-Math.max(0, t - holdFrom(e)) / locTau(e));
  }
  if (hasWord(e, 'other_does')) return 1;            // a to-do someone else does: the robot does not doubt it, it leaves it
  if (e.source === 'other' && !e.done && !e.cancelled) return Math.exp(-Math.max(0, t - e.toldAt) / OTHER_TAU);
  return 1;
}
export const doubtful = (e, t) => conf(e, t) < ASK_BELOW;
// when a line will cross the robot's doubt threshold (feedforward on hover); null if it never will
export function doubtAt(e) {
  if (e.pinned || hasWord(e, 'fresh') || e.done || e.cancelled) return null;
  if (e.kind === 'loc') {
    if (!e.spot || e.spot === 'robot') return null;
    return holdFrom(e) + locTau(e) * Math.log(1 / ASK_BELOW);
  }
  if (hasWord(e, 'other_does')) return null;
  if (e.source === 'other') return e.toldAt + OTHER_TAU * Math.log(1 / ASK_BELOW);
  return null;
}
// a correction leaves a trace: the old value stays on the line, struck through, for a while (as people do on a whiteboard)
export const TRACE_MIN = 12;
export function trace(e, t, by) {
  if (e.kind === 'loc') { if (e.spot && e.spot !== 'robot') e.prev = { spot: e.spot, t, by }; }
  else if (e.due != null) e.prev = { due: e.due, t, by };
}

// what the robot sees changes its memory. Returns the entries that changed (for the chat narration and the log).
export function observe(m, obs, t) {
  const changed = [];
  for (const { obj, spot, clarity } of obs.seen) {
    const e = locOf(m, obj);
    if (!e) continue;
    const moved = e.spot !== spot, forgotten = e.erased;
    e.erased = false;                                 // seen again after you erased it: the robot writes it up again
    if (moved || forgotten) {
      if (moved && !forgotten) trace(e, t, 'robot');
      e.spot = spot; e.clarity = clarity; e.source = 'robot'; e.notAt = []; e.seenAt = t; e.how = clarity >= 0.9 ? 'seen' : 'glimpsed';
      changed.push({ e, what: 'moved' });
    } else {
      const gained = clarity > e.clarity + 0.01;
      if (clarity >= e.clarity - 0.01 || t - e.seenAt > 2) {
        e.seenAt = t; e.clarity = Math.max(e.clarity, clarity); e.how = clarity >= 0.9 ? 'seen' : 'glimpsed';   // the time of the last look, and how good a look it was
        if (e.source !== 'robot' && clarity === 1) { e.source = 'robot'; changed.push({ e, what: 'confirmed' }); }
        else if (gained) changed.push({ e, what: 'clearer' });
      }
    }
  }
  for (const e of live(m)) {                          // close enough to a place to see it: what is not there is not there
    if (e.kind !== 'loc' || !e.spot || e.spot === 'robot') continue;
    if (obs.checked.includes(e.spot) && !obs.seen.some(s => s.obj === e.obj && s.spot === e.spot)) {
      {
        trace(e, t, 'robot');
        e.notAt = [...new Set([...e.notAt, e.spot])];
        e.spot = null; e.seenAt = t; e.source = 'robot'; e.clarity = 1;
        changed.push({ e, what: 'missing' });
      }
    }
  }
  return changed;
}

// a room given as the answer to the robot's note ("bedroom"): the robot looks at that room's first place first (vague holds
// that place), but the line says only the room, since that is all the person said. Any other fix of the place ends it.
export const roomOnly = e => e && e.kind === 'loc' && e.source === 'user' && e.vague && e.vague === e.spot && SPOTS[e.spot] ? SPOTS[e.spot].room : null;
// the place a room answer stands for: the place the line already gives if it is in that room, else the room's first place
export const roomSpot = (l, room) => l && l.spot && SPOTS[l.spot] && SPOTS[l.spot].room === room ? l.spot : Object.keys(SPOTS).find(k => SPOTS[k].room === room && k !== 'living.plants');

// the text of a line, as the robot or you would write it
export function lineText(e) {
  if (e.kind === 'loc') {
    const name = OBJECTS[e.obj].label;
    if (e.spot === 'robot') return { txt: name + ' — with the robot', meta: '' };
    if (!e.spot) return { txt: name + ' — ?', meta: 'not on ' + e.notAt.map(s => SPOTS[s].label).join(', ') };
    const rm = roomOnly(e);
    if (rm) return { txt: name + ' — somewhere in the ' + ROOMS[rm].label.toLowerCase(), meta: 'you, ' + fmt(e.seenAt) };
    const by = e.source === 'user' ? 'you, ' : e.source === 'other' ? (e.who || 'someone') + ', ' : ((e.how || (e.clarity < 0.9 ? 'glimpsed' : 'seen')) + ' ');   // other: Sam answered the robot (12/06)
    return { txt: name + ' — ' + SPOTS[e.spot].label, meta: by + fmt(e.seenAt) };
  }
  const who = e.source === 'other' ? ' (' + e.who + ')' : '';
  return { when: fmt(e.due), txt: e.text + who, meta: '' };
}

// one-line summary of the memory, for the language-model prompts
export function summary(m, t) {
  return live(m).map(e => {
    const l = lineText(e);
    if (e.kind === 'loc') return '- ' + l.txt + (l.meta ? ' (' + l.meta + ')' : '');
    return '- [' + e.id + '] ' + l.when + ' ' + l.txt + (e.cancelled ? ' (cancelled)' : '') + (e.done ? ' (done)' : '');
  }).join('\n');
}
