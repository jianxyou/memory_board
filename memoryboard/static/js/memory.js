// The robot's memory. Every entry is one line on the board (or one message in the chat condition).
//   loc:   where the robot thinks a thing is.     source robot (it saw it) | user (you told it)
//   order: something to do at a time.            source user (you wrote it) | other (someone told the robot)
// Confidence decays with time since the robot saw the thing (or was told); a magnet (pin) stops the decay.
import { OBJECTS, SPOTS, fmt } from './world.js';

export const ASK_BELOW = 0.5;          // the robot doubts an entry below this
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
export const hasWord = (e, effect) => !!(e && e.words && e.words.some(w => w.effect === effect));

export function conf(e, t) {
  if (e.pinned || hasWord(e, 'fresh')) return 1;
  if (e.kind === 'loc') {
    if (!e.spot || e.spot === 'robot') return e.spot === 'robot' ? 1 : 0;
    const tau = OBJECTS[e.obj].tau * (e.source === 'user' ? 1.5 : 1);
    return Math.exp(-Math.max(0, t - e.seenAt) / tau);
  }
  if (e.source === 'other' && !e.done && !e.cancelled) return Math.exp(-Math.max(0, t - e.toldAt) / OTHER_TAU);
  return 1;
}
export const doubtful = (e, t) => conf(e, t) < ASK_BELOW;

// what the robot sees changes its memory. Returns the entries that changed (for the chat narration and the log).
export function observe(m, obs, t) {
  const changed = [];
  for (const { obj, spot, clarity } of obs.seen) {
    const e = locOf(m, obj);
    if (!e) continue;
    const moved = e.spot !== spot, forgotten = e.erased;
    e.erased = false;                                 // seen again after you erased it: the robot writes it up again
    if (moved || forgotten) {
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
        e.notAt = [...new Set([...e.notAt, e.spot])];
        e.spot = null; e.seenAt = t; e.source = 'robot'; e.clarity = 1;
        changed.push({ e, what: 'missing' });
      }
    }
  }
  return changed;
}

// the text of a line, as the robot or you would write it
export function lineText(e) {
  if (e.kind === 'loc') {
    const name = OBJECTS[e.obj].label;
    if (e.spot === 'robot') return { txt: name + ' — with the robot', meta: '' };
    if (!e.spot) return { txt: name + ' — ?', meta: 'not on ' + e.notAt.map(s => SPOTS[s].label).join(', ') };
    const by = e.source === 'user' ? 'you, ' : ((e.how || (e.clarity < 0.9 ? 'glimpsed' : 'seen')) + ' ');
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
