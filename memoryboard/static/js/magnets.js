// 12/06 (deepen_1206/SPEC.md, Part B): the magnet as an AI instrument. A magnet on a line carries a standing instruction for
// that line. It holds a content: nothing (a blank magnet: it just holds the line), a few written words, or something loaded
// from the board: a person's name, a room, a time. Stuck on a line, the robot reads what that content means there. The
// readings come from a fixed set, and each is a real change in what the robot does (memory.js conf/doubtAt; agent.js pick,
// maybeAsk, tickBring, forecast). Each reading has a consequence line computed from the robot's own plan (forecast,
// departTime, doubtAt, searchOrder), never written by the language model. The model (online only) may order the readings of a
// loaded magnet and say what free words hold when the rules find no cue in them; its answer is checked against the set the
// rules allow, and the rules stand when it fails or takes over 2.5 s. Words with a cue the rules know keep the rules' reading.
// After AI-Instruments (Riche et al., CHI 2025: reification, reflection, grounding) and FusAIn (Peng, Koch, Mackay, CHI 2025).
//
// ================================= API for the interface (main.js puts these on `actions`, also window.__actions) ===========
// content: {kind: 'blank'} | {kind: 'words', value: 'ask Sam'} | {kind: 'person', value: 'Sam'}
//        | {kind: 'room', value: 'bedroom'}   room ids: kitchen, living, bedroom, laundry, entrance ('living room' and a place
//                                             id such as 'bedroom.nightstand' are accepted)
//        | {kind: 'time', value: 630}         minutes since midnight ('10:30' is accepted)
//   A loaded content may carry `from` (any short string: the line id the name was picked from, 'sketch', 'ruler'); it is
//   kept as given, so the interface can light the source later (SPEC D1c). Only Sam is a person the robot knows.
//
// magnetReadings(id, content) -> Promise {ok, reason, content, by, readings: [{key, text, consequence, sign}]}
//     The readings of this content on line `id`, best first. Changes nothing. ok false: the magnet does not stick there, and
//     `reason` says why in plain words (show it in the hint). by: 'rules' or 'model' (who ordered them). For words, content
//     gets `means`: what the words hold ({kind: 'person', value: 'Sam'}), or null for plain instructions (ask me first...).
// stickMagnet(id, content, key?) -> Promise {ok, reason, index, applied, readings}
//     Sticks the magnet and applies the best reading (or `key`, if it is one of the readings). ONE undo step. index: its
//     place in e.words, or 'pin' for a blank magnet (a blank magnet is e.pinned, as before). It says what happened in the hint.
// switchReading(id, index, key) -> {ok, reason, applied}     another reading for a stuck magnet (one undo step)
// unstick(id, index) -> {ok, reason, note}                    takes it off and undoes its effect (one undo step). index 'pin':
//     the blank magnet. A room or time magnet that changed the line puts the old place or time back if the line has not
//     changed since (else `note` says why it stays); a "check it at" magnet takes its check to-do away if it is not done.
// moveMagnet(fromId, index, toId) -> Promise {ok, reason, index, applied, readings}   off one line and read again on the
//     other (one undo step); if nothing applies on the other line, it stays where it was and `reason` says why
// magnetsOn(id) -> [{index, mid, kind, value, means, from, label, key, text, short, sign, others, by}]   what to draw on a line, the
//     blank magnet first (index 'pin'); `others`: the other readings that applied when it was stuck (keys); `short`: a few
//     words for the board beside the magnet (readingShort; added by S2b)
// readingsOn(id, index) -> {ok, reason, label, applied, readings: [{key, text, consequence, sign}]}   (added by S2b) the readings
//     of a magnet that is already stuck, the applied one first, with consequence lines worked out now. Changes nothing.
// asksOther() -> [{id, to, about, anchor, obj, text, t, answerAt, answer, answeredAt, status, changed}]   the robot's
//     questions to Sam: the open ones, and answered ones for 3 minutes after the answer. about: 'loc' | 'missing' | 'order';
//     anchor: the line it is about (draw the note there, addressed to Sam). The whole list is S.asksOther.
//
// What e.words[i] holds (old word magnets made before 12/06 have only text and effect):
//   text      the label on the magnet ("Sam", "bedroom", "10:30", or the words)       label: the same, to draw
//   effect    the reading key (the old field name, so that old code keeps working)    reading: the reading's text
//   content   {kind, value}; for words also means (see above)                       sign: a sign name (SIGNS below)
//   others    the other readings that applied (keys); by: 'rules' | 'model'; mid: the magnet's id; at: when it was stuck
//   todo      (check_at only) the id of the check to-do it added. was, set: internal (what it changed, to take it back)
//
// Reading keys. On a where line: pin, ask, fresh, ask_other, moves_often, room_now, look_first, hold_until, check_at.
//               On a to-do:      pin, ask, hold, fresh, ask_other, other_does, look_first (bring to-dos only), by, at.
// =============================================================================================================================
import { SPOTS, ROOMS, ROOM_IDS, OBJECTS, fmt, isAre, themIt } from './world.js';
import { get, locOf, addOrder, doubtAt, roomSpot, trace, hasWord, lineText, magValue } from './memory.js';
import { forecast, departTime, searchOrder, knownSpot, SAM_WAIT } from './agent.js';
import { wordRules, parseTime, magnetModel } from './llm.js';

export const PEOPLE = ['Sam'];                 // the people the robot knows besides you (the simulation has one)
// a sign per reading, for the interface (a suggestion: speech bubble, two bars and a small magnet are the old ones)
export const SIGNS = { pin: 'magnet', ask: 'bubble', hold: 'bars', fresh: 'small-magnet', none: 'none',
  ask_other: 'bubble-to-person', moves_often: 'arrows-round', other_does: 'hand-over', room_now: 'house', look_first: 'eye',
  hold_until: 'hourglass', check_at: 'clock-eye', by: 'clock-before', at: 'clock-at' };
const LEGACY = { loc: ['ask', 'fresh'], order: ['ask', 'hold', 'fresh'] };   // the readings of plain written instructions
const SETTLES = ['pin', 'fresh', 'hold_until', 'room_now', 'other_does', 'by', 'at'];   // these answer the robot's note on the line
const LOC_KEYS = ['spot', 'source', 'seenAt', 'clarity', 'notAt', 'vague', 'prev', 'erased', 'who', 'how'];
const DUE_KEYS = ['due', 'by', 'asap', 'prev', 'toldAt'];

const lc = s => String(s == null ? '' : s).trim().toLowerCase();
const roomL = r => ROOMS[r].label.toLowerCase();
const on = sp => 'on the ' + SPOTS[sp].label;
const they = obj => OBJECTS[obj].plural ? 'they' : 'it';
const copy = x => JSON.parse(JSON.stringify(x));
const keep = (e, ks) => { const o = {}; for (const k of ks) if (e[k] !== undefined) o[k] = copy(e[k]); return o; };
const putBack = (e, was, ks) => { for (const k of ks) { if (k in was) e[k] = copy(was[k]); else delete e[k]; } };

// ------------------------------------------------------------------ contents
function roomId(v) {
  const s = lc(v); if (!s) return null;
  if (ROOM_IDS.includes(s)) return s;
  for (const r of ROOM_IDS) if (s === roomL(r) || s === r + ' room' || s === 'the ' + roomL(r)) return r;
  if (SPOTS[s]) return SPOTS[s].room;
  return null;
}
function roomIn(s) {                            // a room named in free words ("in the bedroom", "on the nightstand")
  for (const r of ROOM_IDS) {
    const re = r === 'laundry' ? /\blaundry room\b/ : r === 'living' ? /\b(living[ -]?room|lounge)\b/ : new RegExp('\\b' + r + '\\b');
    if (re.test(s)) return r;
  }
  for (const [k, sp] of Object.entries(SPOTS)) if (k !== 'living.plants' && new RegExp('\\b' + sp.label + '\\b').test(s)) return sp.room;
  return null;
}
export function normContent(c, now) {
  if (!c || !c.kind || c.kind === 'blank') return { kind: 'blank', value: null };
  // from (optional, kept as given): where a loaded magnet was loaded from, for the interface (a line id, 'sketch', 'ruler')
  const from = c.from != null ? { from: String(c.from).slice(0, 40) } : {};
  if (c.kind === 'person') { const s = String(c.value || '').trim(); return Object.assign({ kind: 'person', value: PEOPLE.find(p => lc(p) === lc(s)) || s }, from); }
  if (c.kind === 'room') return Object.assign({ kind: 'room', value: roomId(c.value) }, from);
  if (c.kind === 'time') return Object.assign({ kind: 'time', value: typeof c.value === 'number' ? Math.round(c.value) : (c.value ? parseTime(String(c.value), now) : null) }, from);
  if (c.kind === 'words') return { kind: 'words', value: String(c.value || '').replace(/\s+/g, ' ').trim().slice(0, 40) };
  return { kind: 'unknown', value: c.value };
}
export function labelOf(c) {
  if (!c) return '';
  if (c.kind === 'person') return c.value;
  if (c.kind === 'room') return c.value ? roomL(c.value) : '?';
  if (c.kind === 'time') return c.value != null ? fmt(c.value) : '?';
  if (c.kind === 'words') return c.value;
  return '';
}
// what a content stands for in the readings: written words mean what they hold ("ask Sam": the person Sam)
const meansOf = c => c && c.kind === 'words' ? (c.means || null) : c;
const contentOf = w => w.content ? (w.content.kind === 'words' ? { kind: 'words', value: w.content.value } : copy(w.content)) : { kind: 'words', value: w.text };

// Written words, read by rules: a person, a time or a room in them (with a cue for the reading), or one of the old plain
// instructions (llm.js wordRules: ask me first, wait for me, keep fresh). "ask Sam" = person Sam + ask; "until 10:30" = time +
// hold until.
const HAS_TIME = /\d{1,2}[:h.]\d{2}|\b\d{1,2}\s*(am|pm)\b|\bin \d+ ?min/i;
// times in words ("half past ten", "quarter to eleven", "ten o'clock") as digits, so that the rules read them too
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const hourOf = w => /^\d+$/.test(w) ? +w : NUMW.indexOf(w);
const pad = n => (n < 10 ? '0' : '') + n;
function wordTimes(s) {
  const H = '(\\d{1,2}|' + NUMW.slice(1).join('|') + ')';
  return s.replace(new RegExp('\\b(half|quarter) (past|to) ' + H + '\\b', 'g'), (m, q, d, h) => {
    const n = hourOf(h), mins = q === 'half' ? 30 : 15;
    return d === 'past' ? n + ':' + pad(mins) : (n === 1 ? 12 : n - 1) + ':' + pad(60 - mins);
  }).replace(new RegExp('\\b' + H + " o'?clock\\b", 'g'), (m, h) => hourOf(h) + ':00');
}
export function readWords(text, now) {
  const s = wordTimes(lc(text));
  const person = PEOPLE.find(p => new RegExp('\\b' + lc(p) + '\\b').test(s)) || null;
  if (person) {
    const cue = /\b(ask|check with|call|text|tell)\b/.test(s) ? 'ask_other'
      : /\b(takes care|will do|'ll do|does it|does this|do it|doing it|handles?|leave it|job|is on it)\b/.test(s) ? 'other_does'
      : /\b(moves?|moved|moving|often|always|borrows?|takes? (it|them)|uses? (it|them))\b/.test(s) ? 'moves_often' : null;
    return { means: { kind: 'person', value: person }, cue };
  }
  if (HAS_TIME.test(s)) {
    const cue = /\b(check|look|see|go)\b/.test(s) ? 'check_at' : /\bnot (before|until|till)\b/.test(s) ? 'at' : /\b(until|till|til|hold|keep|fresh|trust|good)\b/.test(s) ? 'hold_until'
      : /\b(by|before|latest|no later)\b/.test(s) ? 'by' : /\b(at|wait)\b/.test(s) ? 'at' : null;
    return { means: { kind: 'time', value: parseTime(s, now) }, cue };
  }
  const room = roomIn(s);
  if (room) {
    const cue = /\b(first|look|search|try|check)\b/.test(s) ? 'look_first' : /\b(is|are|now|in|on)\b/.test(s) ? 'room_now' : null;
    return { means: { kind: 'room', value: room }, cue };
  }
  const eff = wordRules(text);
  return { means: null, cue: eff === 'none' ? null : eff };
}

// ------------------------------------------------------------------ which readings apply (rules), best first
function options(S, e, c, skip = null) {
  const t = S.w.t, no = (reason, more) => Object.assign({ ok: false, reason, keys: [] }, more || {}), yes = keys => ({ ok: true, reason: null, keys });
  if (!e) return no('There is no such line.');
  if (e.erased) return no('This line is rubbed out. Write it back first.');
  const where = e.kind === 'loc', thing = where ? OBJECTS[e.obj].label : null;
  if (!where && e.done) return no('This to-do is already done.');
  if (!where && e.cancelled) return no('This to-do is crossed out. Tap it with the hand to put it back on first.');
  const others = (e.words || []).filter((w, i) => i !== skip);
  if (c.kind === 'blank') return e.pinned ? no('This line already has a magnet on it.') : yes(['pin']);
  if (c.kind === 'words') {
    if (!c.value) return no('The magnet has no words on it.');
    if (others.some(w => lc(w.text) === lc(c.value))) return no('These words are already on this line.');
    const r = readWords(c.value, t);
    if (r.means) {
      const o = options(S, e, r.means, skip);
      if (!o.ok) return o;
      const cue = r.cue === 'hold_until' && !where ? 'at' : r.cue;      // "until 10:30" on a to-do: not before 10:30
      return Object.assign(yes(o.keys.includes(cue) ? [cue, ...o.keys.filter(k => k !== cue)] : o.keys), { means: r.means, cue: o.keys.includes(cue) });
    }
    if (!r.cue) return no('I could not read "' + c.value + '" as something I can do on this line.', { unread: true });
    if (r.cue === 'hold' && where) return no('"' + c.value + '" works on to-dos: I wait for your tap before doing one. On a where line it would do nothing.');
    const set = LEGACY[e.kind].filter(k => k !== 'fresh' || where || e.source === 'other' || r.cue === 'fresh');
    return Object.assign(yes([r.cue, ...set.filter(k => k !== r.cue)]), { means: null, cue: true });
  }
  // a person, a room or a time: one magnet with the same content per line, and one time magnet per to-do
  const holds = w => { const m = w.content && (w.content.kind === 'words' ? w.content.means : w.content); return m || null; };
  if (others.some(w => { const m = holds(w); return m && m.kind === c.kind && m.value === c.value; })) return no('This line already has that magnet.');
  if (c.kind === 'person') {
    if (!c.value) return no('The magnet holds no name.');
    if (!PEOPLE.includes(c.value)) return no('I only know you and Sam, so a magnet with ' + c.value + ' on it means nothing to me.');
    if (where) return yes(['ask_other', 'moves_often']);
    return yes(e.source === 'other' && e.who === c.value ? ['ask_other', 'other_does'] : ['other_does', 'ask_other']);
  }
  if (c.kind === 'room') {
    if (!c.value) return no('I do not know that room.');
    if (where) return yes(e.spot === 'robot' ? ['look_first'] : ['room_now', 'look_first']);
    if (e.verb !== 'bring' || !e.obj) return no('A room magnet means nothing on this to-do. It only tells me where to look for a thing I have to bring.');
    const l = locOf(S.mem, e.obj);
    if ((l && l.spot === 'robot') || S.w.robot.carrying === e.obj) return no('I already have the ' + OBJECTS[e.obj].label + ' in hand, so there is nothing to look for.');
    return yes(['look_first']);
  }
  if (c.kind === 'time') {
    if (c.value == null) return no('I could not read that time.');
    if (c.value <= t) return no(fmt(c.value) + ' has already passed.');
    if (where) {
      if (e.spot === 'robot') return no('I have the ' + thing + ' in hand, so I know where ' + they(e.obj) + ' ' + isAre(e.obj) + '.');
      if (!e.spot) return no('I do not know where the ' + thing + ' ' + isAre(e.obj) + ', so there is nothing to hold or check yet. Tell me where first.');
      return yes(['hold_until', 'check_at']);
    }
    if (others.some(w => { const m = holds(w); return m && m.kind === 'time'; })) return no('This to-do already has a time magnet. Take it off first.');
    return yes(e.due == null || c.value < e.due ? ['by', 'at'] : ['at', 'by']);    // earlier than written: "by"; later: "at"
  }
  return no('I do not know this kind of magnet.');
}

// ------------------------------------------------------------------ the robot's words for a reading
export function readingText(key, e, c) {
  const where = e.kind === 'loc', m = meansOf(c) || {}, v = m.value, L = m.kind ? labelOf(m) : '';
  const obj = e.obj, thing = obj ? OBJECTS[obj].label : 'thing', be = obj ? isAre(obj) : 'is';
  switch (key) {
    case 'pin': return where ? 'I hold this line: I will not doubt it.' : 'I hold this to-do: I will not doubt it.';
    case 'ask': return where ? 'Before I act on this line, I ask you.' : 'Before I do this, I ask you.';
    case 'hold': return 'I wait for your tap before I do this.';
    case 'fresh': return where ? 'This line is right: I will not doubt it.' : 'This to-do still holds: I will not doubt it.';
    case 'ask_other': return where ? 'When I doubt this line, I ask ' + v + ', not you.' : 'Before I do this, I ask ' + v + ' if it is still on.';
    case 'moves_often': return (v === 'me' ? 'You move' : v + ' moves') + ' the ' + thing + ' often: I doubt this line twice as soon.';
    case 'other_does': return (v === 'me' ? 'You do' : v + ' does') + ' this one: I leave it.';
    case 'room_now': return 'The ' + thing + ' ' + be + ' somewhere in the ' + L + ' now.';
    case 'look_first': return where ? 'If the ' + thing + ' ' + be + ' not where the line says, I look in the ' + L + ' first.' : 'I look for the ' + thing + ' in the ' + L + ' first.';
    case 'hold_until': return 'I trust this line until ' + L + '. It fades from then.';
    case 'check_at': return 'At ' + L + ' I go and check that the ' + thing + ' ' + be + ' still there.';
    case 'by': return 'This is to be done by ' + L + '. Early is fine.';
    case 'at': return 'I do this at ' + L + ', not before.';
    case 'none': return 'I did not understand these words. The magnet does nothing.';
  }
  return '';
}
// 12/06 (agent S2b, for the interface): a few words for the board, written beside the magnet in the robot's ink. A shortening
// of readingText: the full sentence and its consequence line are in the hint and on the note with the other readings.
export function readingShort(key, e, c) {
  const where = e.kind === 'loc', m = meansOf(c) || {}, v = m.value, L = m.kind ? labelOf(m) : '';
  switch (key) {
    case 'pin': case 'fresh': return 'I will not doubt it';
    case 'ask': return where ? 'before I act on it, I ask you' : 'before I do this, I ask you';
    case 'hold': return 'I wait for your tap';
    case 'ask_other': return where ? 'when I doubt it, I ask ' + v : 'before I do this, I ask ' + v;
    case 'moves_often': return 'I doubt this line twice as soon';
    case 'other_does': return (v === 'me' ? 'you do' : v + ' does') + ' this one: I leave it';
    case 'room_now': return 'somewhere in the ' + L + ' now';
    case 'look_first': return where ? 'if not there, I look in the ' + L + ' first' : 'I look in the ' + L + ' first';
    case 'hold_until': return 'I trust this line until ' + L;
    case 'check_at': return 'at ' + L + ' I go and check';
    case 'by': return 'by ' + L + ', early is fine';
    case 'at': return 'at ' + L + ', not before';
  }
  return '';
}
function doPhrase(e) {
  if (e.verb === 'water') return 'water the plants';
  if (e.verb === 'look') return e.checkObj ? 'check the ' + OBJECTS[e.checkObj].label : 'look in the ' + roomL(SPOTS[e.to].room);
  if (e.obj && e.to) return 'bring the ' + OBJECTS[e.obj].label + ' to the ' + SPOTS[e.to].label;
  return 'do "' + e.text + '"';
}
const listOn = spots => spots.map(on).join(', then ');

// ------------------------------------------------------------------ what a reading does to the memory
function makeItem(S, e, c, key, others, by) {
  const cc = copy(c);
  return { mid: 'm' + (S.nextMag++), text: labelOf(cc), effect: key, content: cc, label: labelOf(cc), reading: readingText(key, e, cc),
           sign: SIGNS[key] || 'none', others: others || [], by: by || 'rules', at: Math.round(S.w.t * 100) / 100 };
}
const valueOf = item => { const m = meansOf(item.content); return m ? m.value : null; };
// as a room answer to the robot's note (main.js applyAnswer): the room's place, and the line says only the room
function placeRoom(l, room, t) {
  if (l.spot === 'robot') return;
  const spot = roomSpot(l, room), same = spot === l.spot;
  if (l.spot && l.spot !== spot) trace(l, t, 'you');
  l.erased = false; l.spot = spot; l.source = 'user'; l.seenAt = t; l.clarity = same ? 1 : 0.6; l.notAt = (l.notAt || []).filter(s => s !== spot);
  delete l.vague; delete l.who;
  if (!same) l.vague = spot;
}
// applies the effect a reading has beyond being on the line (most readings are standing instructions that agent.js and
// memory.js read from e.words); returns a to-do it created, or null. mk(o) creates a to-do.
function applyEffect(S, e, item, mk) {
  const t = S.w.t, v = valueOf(item);
  switch (item.effect) {
    case 'pin': e.pinned = true; return null;
    case 'room_now': item.was = keep(e, LOC_KEYS); placeRoom(e, v, t); item.set = { spot: e.spot, seenAt: e.seenAt }; return null;
    case 'by': case 'at':
      item.was = keep(e, DUE_KEYS); trace(e, t, 'you');
      e.due = v; e.by = item.effect === 'by'; e.toldAt = t; if (e.asap) e.asap = false;
      item.set = { due: e.due, by: e.by }; return null;
    case 'check_at': {
      const z = mk({ verb: 'look', obj: null, to: e.spot, due: v, text: 'check the ' + OBJECTS[e.obj].label, source: 'user', toldAt: t, mag: item.mid, checkObj: e.obj });
      item.todo = z.id; return z;
    }
  }
  return null;
}
// takes the effect back (taking the magnet off, or another reading); returns a note when part of it could not be taken back
function revertEffect(S, e, item) {
  switch (item.effect) {
    case 'pin': e.pinned = false; return null;
    case 'room_now':
      if (item.set && e.spot === item.set.spot && e.seenAt === item.set.seenAt && e.source === 'user') { putBack(e, item.was, LOC_KEYS); return null; }
      return 'the line stays as it is, since it has changed after the magnet went on.';
    case 'by': case 'at':
      if (item.set && e.due === item.set.due && !!e.by === item.set.by) { putBack(e, item.was, DUE_KEYS); return null; }
      return 'the to-do keeps its time, since it has changed after the magnet went on.';
    case 'check_at': {
      const z = get(S.mem, item.todo);
      if (z && !z.done && !z.erased) { z.erased = true; z.undone = true; return null; }       // gone without a smudge
      return z && z.done ? 'the check is already done.' : null;
    }
  }
  return null;
}
// a reading tried out on a copy of the memory (for its consequence line)
function trial(S, e, c, key) {
  const entries = copy(S.mem.entries), e2 = entries.find(x => x.id === e.id);
  const item = makeItem({ nextMag: 0, w: S.w }, e2, c, key, [], 'rules');
  let z = null;
  applyEffect(S, e2, item, o => { z = Object.assign({ id: 'ord:trial', kind: 'order', by: false, cancelled: false, erased: false, done: false, doneAt: null, pinned: false, red: false, failed: null }, o); entries.push(z); return z; });
  if (key !== 'pin') e2.words = [...(e2.words || []), item];
  return { entries, e2, z };
}
const plan = (S, entries, minutes = 30) => forecast(S.agent, S.w, S.mem, minutes, entries ? { kind: 'entries', entries } : null);

// ------------------------------------------------------------------ consequence lines: from the robot's own model
function consequence(S, e, c, key, base) {
  try { return consequenceOf(S, e, c, key, base); }
  catch (err) { console.error('magnet consequence', key, err); return ''; }
}
function consequenceOf(S, e, c, key, base) {
  const t = S.w.t, T = fmt, where = e.kind === 'loc', m = meansOf(c), v = m ? m.value : null;
  const obj = e.obj, thing = obj ? OBJECTS[obj].label : null;
  // the plan with the reading tried out; far enough ahead to reach a time magnet's time
  const alt = () => { const tr = trial(S, e, c, key); tr.fc = plan(S, tr.entries, m && m.kind === 'time' && v != null ? Math.max(30, v - t + 10) : 30); return tr; };
  const task = (fc, id) => fc.tasks[id] || {};
  switch (key) {
    case 'pin': case 'fresh': {
      if (!where && e.source !== 'other') return 'Your own to-dos do not fade, so nothing changes.';
      const d = doubtAt(e);
      if (d == null) return where && e.spot === 'robot' ? 'I have ' + themIt(obj) + ' in hand, so nothing changes now.'
        : where && !e.spot ? 'I do not know where ' + they(obj) + ' ' + isAre(obj) + ', so nothing changes now.' : 'It does not fade now anyway, so nothing changes.';
      const q = base.asks.find(a => a.id === e.id && !a.to);
      return (d <= t ? 'I would stop doubting it now.' : 'I would not doubt it. Without the magnet I would doubt it from ' + T(d) + '.') +
             (q ? ' I would not ask you about it at about ' + T(q.t) + '.' : '');
    }
    case 'ask': {
      const q = alt().fc.asks.find(a => a.id === e.id && !a.to);
      if (q) return 'I would ask you at about ' + T(q.t) + (where ? ', before I fetch ' + themIt(obj) + '.' : ', before I start it.');
      return where ? 'No to-do needs the ' + thing + ' in the next half hour, so I would not ask yet.' : 'It is not due in the next half hour, so I would not ask yet.';
    }
    case 'hold': {
      const s0 = task(base, e.id).start;
      return s0 != null ? 'I would not set off at about ' + T(s0) + '. I wait for your tap.' : 'I would not do it until you tap the line' + (e.due != null ? ' (it is due at ' + T(e.due) + ').' : '.');
    }
    case 'ask_other': {
      if (S.stickies.some(s => s.anchor === e.id)) return 'I would ask ' + v + ' now, instead of waiting for your answer to my note.';
      const tr = alt(), q = tr.fc.asks.find(a => a.id === e.id && a.to === v);
      if (where) {
        if (q) return 'I would ask ' + v + ' at about ' + T(q.t) + ', not you.';
        const need = S.mem.entries.filter(x => x.kind === 'order' && x.verb === 'bring' && x.obj === obj && !x.erased && task(tr.fc, x.id).start != null).map(x => task(tr.fc, x.id).start).sort((a, b) => a - b)[0];
        // 12/07 (Part M): the robot also asks that person when the thing is not where the line says (agent.js maybeAsk 'missing')
        const miss = ' If ' + they(obj) + ' ' + isAre(obj) + ' not there when I look, I ask ' + v + ' where ' + they(obj) + ' ' + isAre(obj) + '.';
        if (need == null) return 'No to-do needs the ' + thing + ' in the next half hour, so I would not ask yet.' + miss;
        return 'When I fetch ' + themIt(obj) + ' at about ' + T(need) + ', I will not doubt this line yet, so I would not ask then.' + miss;
      }
      if (q) { const s = task(tr.fc, e.id).start; return 'I would ask ' + v + ' at about ' + T(q.t) + (s != null ? ', and start at about ' + T(s) + ' if ' + v + ' says yes.' : ', and wait for the answer.'); }
      return 'It is not due in the next half hour. I will ask ' + v + ' before I start it.';
    }
    case 'moves_often': {
      const d0 = doubtAt(e);
      if (d0 == null) return e.pinned || hasWord(e, 'fresh') ? 'A magnet holds this line, so I would not doubt it anyway.' : 'I do not know where ' + they(obj) + ' ' + isAre(obj) + ' now, so nothing changes yet.';
      const d1 = doubtAt(trial(S, e, c, key).e2);
      if (d0 <= t) return 'I doubt it already. After each new look I would doubt it twice as soon.';
      return d1 <= t ? 'I would doubt it now, not from ' + T(d0) + '.' : 'I would doubt it from ' + T(d1) + ' instead of ' + T(d0) + '.';
    }
    case 'other_does': {
      if (S.agent.task === e.id) return 'I stop now and leave it to ' + (v === 'me' ? 'you' : v) + (S.w.robot.carrying && S.w.robot.carrying === obj ? '. I put the ' + thing + ' back first.' : '.');
      const s0 = task(base, e.id).start;
      return 'I will not ' + doPhrase(e) + '.' + (s0 != null ? ' I would have set off at about ' + T(Math.max(t, s0)) + '.' : '');
    }
    case 'room_now': {
      const sp = roomSpot(e, v);
      if (sp === e.spot) return 'The line already says the ' + SPOTS[sp].label + ', in that room. I would trust it again from now.';
      return 'The line would say "somewhere in the ' + roomL(v) + '", and I would look ' + on(sp) + ' first' + (e.spot ? ', not ' + on(e.spot) : '') + '.';
    }
    case 'look_first': {
      if (where) {
        const order = searchOrder(S.w, S.mem, obj, v).filter(k => k !== e.spot);
        if (!order.length) return 'There is nowhere left to look in the ' + roomL(v) + '.';
        if (!e.spot) return 'I would look in the ' + roomL(v) + ' before anywhere else: ' + listOn(order) + '.';
        if (e.spot === 'robot') return 'Next time ' + they(obj) + ' go missing, I look in the ' + roomL(v) + ' first: ' + listOn(order) + '.';
        return 'If the ' + thing + ' ' + isAre(obj) + ' not ' + on(e.spot) + ', I look in the ' + roomL(v) + ' first: ' + listOn(order) + '.';
      }
      const l = locOf(S.mem, obj), sp = knownSpot(l);
      if (sp && SPOTS[sp].room === v) return 'The line says ' + on(sp) + ', in that room already, so nothing changes.';
      const order = searchOrder(S.w, S.mem, obj, v), tr = alt(), d0 = task(base, e.id).done, d1 = task(tr.fc, e.id).done;
      return 'I would look ' + listOn(order) + ' first' + (sp ? ', then ' + on(sp) : '') + '.' +
             (d0 != null && d1 != null && Math.abs(d1 - d0) >= 0.5 ? ' If ' + they(obj) + ' ' + isAre(obj) + ' not there, I would be done at about ' + T(d1) + ' instead of ' + T(d0) + '.' : '');
    }
    case 'hold_until': {
      const d0 = doubtAt(e);
      if (d0 == null) return 'A magnet holds this line already, so nothing changes until it comes off.';
      const d1 = doubtAt(trial(S, e, c, key).e2);
      return 'I would not doubt it before ' + T(v) + ', and then from ' + T(d1) + (d0 <= t ? '. Without the magnet I doubt it already.' : ', not from ' + T(d0) + '.');
    }
    case 'check_at': {
      const s = task(alt().fc, 'ord:trial').start;
      // (12/07: when the robot is busy at that time it sets off later; it does not say "set off at 10:34 to look at 10:30")
      if (s != null && s > v + 0.5) return 'I would look ' + on(e.spot) + ' a little after ' + T(v) + ': I set off at about ' + T(s) + ', when the to-do before it is done.';
      return s != null ? 'I would set off at about ' + T(Math.max(t, s)) + ' to look ' + on(e.spot) + ' at ' + T(v) + '.' : 'At ' + T(v) + ' I would go and look ' + on(e.spot) + '.';
    }
    case 'by': case 'at': {
      // when it sets off: from the plan (the robot moves about meanwhile), else from where it stands now
      const tr = alt(), tk = task(tr.fc, e.id), d = tk.start != null ? tk.start : departTime(S.w, S.mem, tr.e2, v), done = tk.done;
      if (key === 'by') return 'I would set off at about ' + T(Math.max(t, d)) + (done != null ? ' and be done at about ' + T(done) + (done > v + 0.5 ? ', which is after ' + T(v) + '.' : '.') : '.');
      if (e.verb === 'bring') return 'I would set off at about ' + T(Math.max(t, d)) + ' and put ' + themIt(obj) + ' down at ' + T(v) + ', not before.';
      return 'I would ' + doPhrase(e) + ' at ' + T(v) + ', not before.';
    }
  }
  return '';
}

// ------------------------------------------------------------------ the model: orders the readings and reads free words
const GENERIC = {
  ask: 'ask you before acting on this line', hold: 'wait for your tap before doing it', fresh: 'this line is right, do not doubt it',
  ask_other_loc: 'when the robot doubts this line, it asks <person>, not you', ask_other_order: 'before doing it, the robot asks <person> if it is still on',
  moves_often: '<person> moves this thing often: doubt the line twice as soon', other_does: '<person> does this one: the robot leaves it',
  room_now: 'the thing is in <room> now', look_first_loc: 'if the thing is not where the line says, look in <room> first',
  look_first_order: 'look for the thing in <room> first', hold_until: 'trust this line until <time>, then let it fade',
  check_at: 'at <time>, go and check that the thing is still there', by: 'do it by <time>, early is fine', at: 'do it at <time>, not before' };
function generic(key, e, c) {
  const g = GENERIC[key + '_' + e.kind] || GENERIC[key] || key;
  const m = meansOf(c);
  return m && m.kind ? g.replace('<' + m.kind + '>', labelOf(m)) : g;
}
function facts(S, e, c, o) {
  const lt = lineText(e), where = e.kind === 'loc';
  const line = where ? 'a where line (where a thing is): "' + lt.txt + '"' + (lt.meta ? ' (' + lt.meta + ')' : '')
                     : 'a to-do: "' + lt.when + ' ' + e.text + '"' + (e.source === 'other' ? ' (asked by ' + e.who + ')' : ' (written by you)');
  const holds = c.kind === 'words' ? 'the words "' + c.value + '"' : 'the ' + c.kind + ' ' + labelOf(c);
  const row = (kind, keys, cc) => ' ' + kind + ': ' + keys.map(k => k + ' = ' + generic(k, e, cc)).join(' | ');
  let menu;
  if (c.kind === 'words') {
    menu = [row('person (' + PEOPLE.join(', ') + ')', where ? ['ask_other', 'moves_often'] : ['other_does', 'ask_other'], null),
            row('room (' + ROOM_IDS.join(', ') + ')', where ? ['room_now', 'look_first'] : (e.verb === 'bring' ? ['look_first'] : []), null),
            row('time', where ? ['hold_until', 'check_at'] : ['by', 'at'], null),
            row('words', LEGACY[e.kind].filter(k => where ? k !== 'hold' : true), null)].filter(r => !/: $/.test(r));
  } else menu = [row(c.kind + ' (' + labelOf(c) + ')', o.keys, c)];
  return 'Now it is ' + fmt(S.w.t) + '.\nThe line: ' + line + '.\nThe magnet holds ' + holds + '.\nReadings on this line:\n' + menu.join('\n');
}

// ================================================================== 12/07 (deepen_1207/SPEC.md, Part M): the sentence magnet
// A magnet is a short sentence: a verb and a value, {verb, value}. Its face always shows the whole sentence ("ask Sam", "look in
// the bedroom first", "check at 10:30"). The verb is fixed: a magnet keeps its verb on every line, and where the verb does not
// apply it does not stick and the board says why (SPEC M1, decision 6: the robot never swaps the verb). The verb and the line
// kind give the engine's reading key (the 12/06 keys above), so agent.js and memory.js need no change.
//   verb      value                    where line     to-do              face
//   keep      null | time              pin / hold_until  pin (no time)  keep, keep until 10:30
//   ask       'me' | 'Sam'             ask / ask_other   ask / ask_other ask me first, ask Sam
//   does      'me' | 'Sam'             refused           other_does      I do it, Sam does it
//   moves     'me' | 'Sam'             moves_often       refused         I move it often, Sam moves it often
//   wait      null                     refused           hold            wait for me
//   look      room                     look_first        look_first (a to-do that brings a thing)   look in the bedroom first
//   room_now  room                     room_now          refused         in the bedroom now
//   check     time                     check_at          refused         check at 10:30
//   by, at    time                     refused           by, at          by 10:30, at 10:30
export const VERB_KINDS = { keep: 'time?', ask: 'person', does: 'person', moves: 'person', wait: null, look: 'room', room_now: 'room', check: 'time', by: 'time', at: 'time' };
export const VERB_WHERE = { keep: 'both', ask: 'both', does: 'todo', moves: 'where', wait: 'todo', look: 'both', room_now: 'where', check: 'where', by: 'todo', at: 'todo' };
export const VERB_SIGN = { keep: 'pin', ask: 'ask', does: 'other_does', moves: 'moves_often', wait: 'hold', look: 'look_first', room_now: 'room_now', check: 'check_at', by: 'by', at: 'at' };
export function normSentence(m, now) {
  if (!m || !Object.prototype.hasOwnProperty.call(VERB_KINDS, m.verb)) return null;
  const k = VERB_KINDS[m.verb]; let v = m.value;
  if (k === 'person') v = ['me', 'you', 'i'].includes(lc(v)) ? 'me' : (PEOPLE.find(p => lc(p) === lc(v)) || String(v == null ? '' : v).trim());
  else if (k === 'room') v = roomId(v);
  else if (k === 'time' || k === 'time?') v = v == null || v === '' ? null : typeof v === 'number' ? Math.round(v) : parseTime(String(v), now);
  else v = null;
  const out = { verb: m.verb, value: v };
  if (m.from != null) out.from = String(m.from).slice(0, 40);
  return out;
}
// the face, in parts: [role, words]; role 'verb' (tap: the other sentences), 'value' (tap: a picker), 'text'
export function faceParts(m) {
  const v = m.value, tm = x => x == null ? '?' : fmt(x), rm = x => x && ROOMS[x] ? roomL(x) : '?';
  switch (m.verb) {
    case 'keep': return v == null ? [['verb', 'keep']] : [['verb', 'keep until'], ['value', tm(v)]];
    case 'ask': return v === 'me' ? [['verb', 'ask'], ['value', 'me'], ['verb', 'first']] : [['verb', 'ask'], ['value', v]];
    case 'does': return v === 'me' ? [['value', 'I'], ['verb', 'do it']] : [['value', v], ['verb', 'does it']];
    case 'moves': return v === 'me' ? [['value', 'I'], ['verb', 'move it often']] : [['value', v], ['verb', 'moves it often']];
    case 'wait': return [['verb', 'wait for me']];
    case 'look': return [['verb', 'look in the'], ['value', rm(v)], ['verb', 'first']];
    case 'room_now': return [['verb', 'in the'], ['value', rm(v)], ['verb', 'now']];
    case 'check': return [['verb', 'check at'], ['value', tm(v)]];
    case 'by': return [['verb', 'by'], ['value', tm(v)]];
    case 'at': return [['verb', 'at'], ['value', tm(v)]];
  }
  return [['text', '?']];
}
export const faceOf = m => m ? faceParts(m).map(p => p[1]).join(' ') : '';
const sameSentence = (a, b) => !!a && !!b && a.verb === b.verb && String(a.value) === String(b.value);
const keyOfSentence = m => ({ keep: m.value == null ? 'pin' : 'hold_until', ask: m.value === 'me' ? 'ask' : 'ask_other', does: 'other_does', moves: 'moves_often',
  wait: 'hold', look: 'look_first', room_now: 'room_now', check: 'check_at', by: 'by', at: 'at' })[m.verb];
function contentOfSentence(m) {
  const from = m.from != null ? { from: m.from } : {};
  switch (m.verb) {
    case 'keep': return m.value == null ? { kind: 'blank', value: null } : Object.assign({ kind: 'time', value: m.value }, from);
    case 'ask': return m.value === 'me' ? { kind: 'words', value: 'ask me first', means: null } : Object.assign({ kind: 'person', value: m.value }, from);
    case 'wait': return { kind: 'words', value: 'wait for me', means: null };
    case 'does': case 'moves': return Object.assign({ kind: 'person', value: m.value }, from);
    case 'look': case 'room_now': return Object.assign({ kind: 'room', value: m.value }, from);
    default: return Object.assign({ kind: 'time', value: m.value }, from);
  }
}
// the sentence of a magnet already on a line (also of one stuck before 12/07, from its reading and what it holds); null for
// words the robot did not understand
export function sentenceOf(item) {
  if (!item) return null;
  if (item.verb) return { verb: item.verb, value: item.value ?? null };
  const m = meansOf(item.content) || {}, v = m.value ?? null;
  switch (item.effect) {
    case 'pin': case 'fresh': return { verb: 'keep', value: null };
    case 'hold_until': return { verb: 'keep', value: v };
    case 'ask': return { verb: 'ask', value: 'me' };
    case 'ask_other': return { verb: 'ask', value: v };
    case 'other_does': return { verb: 'does', value: v };
    case 'moves_often': return { verb: 'moves', value: v };
    case 'hold': return { verb: 'wait', value: null };
    case 'look_first': return { verb: 'look', value: v };
    case 'room_now': return { verb: 'room_now', value: v };
    case 'check_at': return { verb: 'check', value: v };
    case 'by': return { verb: 'by', value: v };
    case 'at': return { verb: 'at', value: v };
  }
  return null;
}
// the magnets on a line as sentences: [{index ('pin' or a place in e.words), m, item}]
function sentencesOn(e) {
  if (!e) return [];
  const out = e.pinned ? [{ index: 'pin', m: { verb: 'keep', value: null }, item: null }] : [];
  (e.words || []).forEach((w, i) => out.push({ index: i, m: sentenceOf(w), item: w }));
  return out;
}
// Typed words (the "write a rule" label) as a sentence; line: the line it is written for (the default verb for a lone time:
// "check at" on a where line, "at" on a to-do). null: the robot cannot read them.
export function sentenceFromWords(text, e, now) {
  const s = wordTimes(lc(text));
  if (!s) return null;
  if (/^keep( it)?( fresh)?$/.test(s) || /^(trust|hold) (it|this)$/.test(s)) return { verb: 'keep', value: null };
  if (/\b(i|i'll|i will)\b.*\b(do|handle|take care)\b/.test(s)) return { verb: 'does', value: 'me' };
  if (/\bi\b.*\bmove\b/.test(s)) return { verb: 'moves', value: 'me' };
  const r = readWords(text, now), where = e ? e.kind === 'loc' : true;
  if (r.means && r.means.kind === 'person') return { verb: r.cue === 'other_does' ? 'does' : r.cue === 'moves_often' ? 'moves' : 'ask', value: r.means.value };
  if (r.means && r.means.kind === 'time') {
    if (r.means.value == null) return null;
    const verb = { check_at: 'check', hold_until: 'keep', by: 'by', at: 'at' }[r.cue] || (where ? 'check' : 'at');
    return { verb, value: r.means.value };
  }
  if (r.means && r.means.kind === 'room') return { verb: r.cue === 'room_now' ? 'room_now' : 'look', value: r.means.value };
  return { ask: { verb: 'ask', value: 'me' }, hold: { verb: 'wait', value: null }, fresh: { verb: 'keep', value: null } }[r.cue] || null;
}
// 12/07 (stage 3, T1): the paper slip. What a magnet can say, as example sentences (the SPEC's table, in its order): the slip
// lists them when it cannot read the words. And what a magnet does before it is on a line, in the robot's plain words, with
// where it works. The fixed set of verbs is the designer's boundary: the slip, the rules and the model only ever choose one.
export const EXAMPLE_SENTENCES = [{ verb: 'keep', value: null }, { verb: 'keep', value: 630 }, { verb: 'ask', value: 'me' }, { verb: 'ask', value: 'Sam' },
  { verb: 'does', value: 'Sam' }, { verb: 'does', value: 'me' }, { verb: 'wait', value: null }, { verb: 'look', value: 'bedroom' }, { verb: 'room_now', value: 'bedroom' },
  { verb: 'check', value: 630 }, { verb: 'by', value: 630 }, { verb: 'at', value: 630 }, { verb: 'moves', value: 'Sam' }];
export function sayGeneric(m) {
  const v = m.value, who = v === 'me' ? 'you' : v, tm = v == null ? '' : fmt(v), rm = v && ROOMS[v] ? 'the ' + roomL(v) : '';
  const say = {
    keep: v == null ? 'I trust the line it is on all morning.' : 'I trust the line it is on until ' + tm + '.',
    ask: v === 'me' ? 'Before I act on its line, I ask you.' : 'When I doubt its line, I ask ' + who + ', not you.',
    does: 'I leave its to-do to ' + who + '.',
    moves: 'I doubt its line sooner.',
    wait: 'I do not start its to-do until you tap it.',
    look: 'If the thing is missing, I look in ' + rm + ' first.',
    room_now: 'I take it that the thing is in ' + rm + ' now.',
    check: 'At ' + tm + ' I go and look if the thing is still there.',
    by: 'I get its to-do done by ' + tm + '.',
    at: 'I do its to-do at ' + tm + ', not before.',
  }[m.verb] || '';
  const on = m.verb === 'keep' && v != null ? 'On a where line.'      // ("keep until 10:30" trusts a where line; it does not stick on a to-do)
    : { both: 'On a where line or a to-do.', where: 'On a where line.', todo: 'On a to-do.' }[VERB_WHERE[m.verb]] || '';
  return { say, on };
}
// a sentence from outside the rules (the model): kept only if it is one of the fixed verbs with a value of the right kind
export function validSentence(m0, now) {
  const m = normSentence(m0, now); if (!m) return null;
  const k = VERB_KINDS[m.verb];
  if (k === 'person' && m.value !== 'me' && !PEOPLE.includes(m.value)) return null;
  if (k === 'room' && !(m.value && ROOMS[m.value])) return null;
  if ((k === 'time') && m.value == null) return null;
  delete m.from;
  return m;
}
// Does this sentence stick on this line? -> {ok, reason, key, content}. The reason is one plain sentence that also says where
// the magnet would work. skip: the index of a magnet on the line to leave out (the one being changed).
function verbCheck(S, e, m, skip = null) {
  const t = S.w.t, no = reason => ({ ok: false, reason }), F = '"' + faceOf(m) + '"';
  if (!e) return no('There is no such line.');
  if (e.erased) return no('This line is rubbed out. Write it back first.');
  const where = e.kind === 'loc', thing = where ? OBJECTS[e.obj].label : null, kind = VERB_KINDS[m.verb];
  if (!where && e.done) return no('This to-do is already done.');
  if (!where && e.cancelled) return no('This to-do is crossed out. Tap it with the hand to put it back on first.');
  if (kind === 'person' && !m.value) return no('The magnet holds no name.');
  if (kind === 'person' && m.value !== 'me' && !PEOPLE.includes(m.value)) return no('I only know you and Sam, so ' + F + ' means nothing to me.');
  if (kind === 'room' && !m.value) return no('I do not know that room.');
  if (kind === 'time' || (kind === 'time?' && m.value != null)) {
    if (m.value == null) return no('I could not read that time.');
    if (m.value <= t) return no(fmt(m.value) + ' has already passed.');
  }
  const todoOnly = why => where ? no(F + ' works only on a to-do: ' + why) : null, whereOnly = why => where ? null : no(F + ' works only on a where line: ' + why);
  const r = {
    keep: () => m.value != null ? whereOnly('it trusts where a thing is until then.') : null,
    does: () => todoOnly('a where line has nothing to do.'), wait: () => todoOnly('a where line has nothing to wait for.'),
    by: () => todoOnly('a where line has no time to be done by.'), at: () => todoOnly('a where line has no time to be done at.'),
    moves: () => whereOnly('it is about how often a thing moves.'), room_now: () => whereOnly('it says which room a thing is in.'),
    check: () => whereOnly('it sends the robot to look at a thing.'),
    look: () => !where && (e.verb !== 'bring' || !e.obj) ? no(F + ' works on a where line, or on a to-do that brings a thing: this to-do has nothing to look for.') : null,
    ask: () => null,
  }[m.verb]();
  if (r) return r;
  if (where && e.spot === 'robot' && (m.verb === 'room_now' || m.verb === 'check' || (m.verb === 'keep' && m.value != null)))
    return no('I have the ' + thing + ' in hand, so ' + F + ' means nothing now.');
  if (where && !e.spot && (m.verb === 'check' || (m.verb === 'keep' && m.value != null)))
    return no('I do not know where the ' + thing + ' ' + isAre(e.obj) + ', so there is nothing to ' + (m.verb === 'check' ? 'check' : 'trust') + '. Tell me where first.');
  if (!where && m.verb === 'look') {
    const l = locOf(S.mem, e.obj);
    if ((l && l.spot === 'robot') || S.w.robot.carrying === e.obj) return no('I already have the ' + OBJECTS[e.obj].label + ' in hand, so there is nothing to look for.');
  }
  const group = v => v === 'at' ? 'by' : v;          // a to-do has one time: "by" and "at" are one
  const has = sentencesOn(e).find(x => x.index !== skip && x.m && group(x.m.verb) === group(m.verb));
  if (has) return no('This line already has "' + faceOf(has.m) + '". Tap its words to change it.');
  return { ok: true, reason: null, key: keyOfSentence(m), content: contentOfSentence(m) };
}
// ================================================================== 12/07 (stage 3, SPEC U3): the robot's plain words
// What the robot will do with a sentence magnet on a line, as the preview, the list under a magnet's ▾, the time picker and the
// pointing hint say it. One sentence of at most about 14 words, in the robot's voice ("I ..."), starting with what it will do;
// a second short sentence only for "Without the magnet: ...". A time only where the plan is firm about it: a check at a set
// time, a to-do's own time, "until 10:30", the time the line's fading reaches the robot's doubt line. No forecast time that a
// glance can make wrong (the robot may see the thing early, while it does a chore). Worked out from the engine (doubtAt, the
// plan's questions, searchOrder), never by the model. e: the line as it would be without this magnet; fc: the plan with it
// (optional; worked out here when needed). The 12/06 API (consequence above) keeps its long sentences for the old checks.
const theT = obj => 'the ' + OBJECTS[obj].label;
export function lineName(e) {                   // "the mug's line", "the keys' line", or a to-do's words in quotes
  if (!e) return 'this line';
  if (e.kind === 'loc') { const l = OBJECTS[e.obj].label; return 'the ' + l + (/s$/.test(l) ? "'" : "'s") + ' line'; }
  return '"' + e.text + '"';
}
function plainOf(S, e, m, chk, fc = null) {
  const t = S.w.t, T = fmt, where = e.kind === 'loc', key = chk.key, c = chk.content, v = m.value;
  const obj = e.obj, th = obj ? theT(obj) : 'it', be = obj ? isAre(obj) : 'is', pr = obj ? they(obj) : 'it', who = v === 'me' ? 'you' : v;
  const room = r => r && ROOMS[r] ? roomL(r) : '?';
  const withIt = () => fc || (fc = plan(S, trial(S, e, c, key).entries, 75));
  switch (key) {
    case 'pin': case 'hold_until': {
      if (!where) return e.source !== 'other' ? 'I never doubt your own to-dos, so this changes nothing.' : 'I trust this to-do all morning.';
      if (e.spot === 'robot') return 'I have ' + themIt(obj) + ' in hand, so nothing changes now.';
      if (!e.spot) return 'I do not know where ' + th + ' ' + be + ', so nothing changes.';
      const d0 = doubtAt(e);
      if (d0 == null) return 'Another magnet holds this line already, so nothing changes.';
      const head = 'I trust this line ' + (d0 <= t ? 'again ' : '') + (key === 'pin' ? 'all morning.' : 'until ' + T(v) + '.');
      return head + (d0 > t && (key === 'pin' || d0 < v) ? ' Without the magnet: I doubt it from ' + T(d0) + '.' : '');
    }
    case 'ask': return where ? 'Before I act on this line, I ask you.' : 'Before I start this, I ask you.';
    case 'ask_other': {
      if (S.stickies.some(s => s.anchor === e.id)) return 'I ask ' + v + ' now; my note to you comes off.';
      if (!where) return 'Before I start this, I ask ' + v + '.';
      // the plan with the magnet has a question to that person about this line: the robot will doubt the line before it needs it
      if (withIt().asks.some(a => a.id === e.id && a.to === v)) return 'Before I fetch ' + th + ' I ask ' + v + ' if ' + pr + ' ' + be + ' still there.';
      return 'If ' + th + ' ' + be + ' not where this line says, I ask ' + v + ', not you.';
    }
    case 'moves_often': {
      const d0 = doubtAt(e);
      if (d0 == null) return e.pinned || hasWord(e, 'fresh') ? 'A "keep" magnet holds this line, so nothing changes.' : 'I do not know where ' + th + ' ' + be + ', so nothing changes yet.';
      if (d0 <= t) return 'I doubt this line already, and sooner after each look.';
      const d1 = doubtAt(trial(S, e, c, key).e2);
      return d1 <= t ? 'I doubt this line now, not from ' + T(d0) + '.' : 'I doubt this line sooner: from ' + T(d1) + ', not ' + T(d0) + '.';
    }
    case 'other_does':
      if (S.agent.task === e.id) return S.w.robot.carrying && S.w.robot.carrying === obj ? 'I put ' + th + ' back and leave this to ' + who + '.' : 'I stop now and leave this to ' + who + '.';
      return 'I leave this to ' + who + '.';
    case 'hold': return 'I do not start this until you tap it.';
    case 'room_now': return roomSpot(e, v) === e.spot ? 'I trust this line again: it says the ' + room(v) + ' already.' : 'I take it that ' + th + ' ' + be + ' in the ' + room(v) + ' now.';
    case 'look_first': {
      if (where) {
        if (e.spot === 'robot') return 'Next time ' + th + ' ' + be + ' missing, I look in the ' + room(v) + ' first.';
        if (!e.spot) return 'I look for ' + th + ' in the ' + room(v) + ' first.';
        return 'If ' + th + ' ' + be + ' missing, I look in the ' + room(v) + ' first.';
      }
      const sp = knownSpot(locOf(S.mem, obj));
      if (sp && SPOTS[sp].room === v) return 'The line says the ' + room(v) + ' already, so nothing changes.';
      return 'I look for ' + th + ' in the ' + room(v) + ' first.';
    }
    case 'check_at': {
      const s = (withIt().tasks['ord:trial'] || {}).start;        // busy at that time: it sets off when the to-do before it is done
      return (s != null && s > v + 0.5 ? 'Soon after ' : 'At ') + T(v) + ' I go and look if ' + th + ' ' + be + ' still there.';
    }
    case 'by': return 'I get this done by ' + T(v) + '.';
    case 'at': return e.verb === 'bring' && obj ? 'I bring ' + themIt(obj) + ' at ' + T(v) + ', not before.' : 'I do this at ' + T(v) + ', not before.';
  }
  return readingText(key, e, c);
}
// the marks on the time ruler, only where the time is firm: "10:30 · check the mug" (drawn as time · words)
function firmMarks(S, e, key, v) {
  const obj = e.obj, short = obj ? OBJECTS[obj].label : null;
  switch (key) {
    case 'check_at': return [{ t: v, label: 'check ' + theT(obj) }];
    case 'hold_until': return [{ t: v, label: 'the ' + short + ' line fades from here' }];
    case 'by': return [{ t: v, label: e.verb === 'bring' && obj ? 'bring ' + theT(obj) + ', at the latest' : 'done by now' }];
    case 'at': return [{ t: v, label: e.verb === 'bring' && obj ? 'bring ' + theT(obj) + ', not before' : 'start, not before' }];
    case 'moves_often': { if (e.kind !== 'loc') return []; const d = doubtAt(e); return d != null && d > S.w.t ? [{ t: d, label: 'doubt ' + theT(obj) }] : []; }
  }
  return [];
}
// a sentence's reading tried out on the plan: marks for the ruler, the to-dos whose planned time changes, a changed route
function previewOf(S, e, m, chk) {
  const t = S.w.t, c = chk.content, key = chk.key, v = m.value;
  // (75 minutes ahead, as the plan on the board: a to-do due at 10:40 is in it from 9:45)
  const mins = VERB_KINDS[m.verb] && /time/.test(VERB_KINDS[m.verb]) && v != null ? Math.max(75, v - t + 10) : 75;
  const base = plan(S, null, mins), tr = trial(S, e, c, key), fc = plan(S, tr.entries, mins);
  // 12/07 (stage 3): the robot's plain words (text and consequence are both the one sentence; readingText stays the 12/06 API's)
  const say = plainOf(S, e, m, chk, fc), text = say, cons = say;
  const marks = firmMarks(S, key === 'moves_often' ? tr.e2 : e, key, v);
  const changes = [];
  for (const x of S.mem.entries) {
    if (x.kind !== 'order' || x.erased || x.done || x.cancelled || x.failed) continue;
    const d0 = (base.tasks[x.id] || {}).done ?? null, d1 = (fc.tasks[x.id] || {}).done ?? null;
    if ((d0 == null) !== (d1 == null) || (d0 != null && Math.abs(d1 - d0) >= 0.5)) changes.push({ id: x.id, from: d0, to: d1 });
  }
  // a changed route: the robot would look somewhere else first for a thing it is about to fetch
  let route = null;
  const fetch = obj => S.mem.entries.filter(x => x.kind === 'order' && x.verb === 'bring' && x.obj === obj && !x.erased && !x.done && !x.cancelled && !x.failed && (fc.tasks[x.id] || {}).start != null && S.w.robot.carrying !== obj)
    .sort((a, b) => fc.tasks[a.id].start - fc.tasks[b.id].start)[0];
  if (key === 'look_first') {
    const obj = e.obj, l = locOf(S.mem, obj), sp = knownSpot(l), first = searchOrder(S.w, S.mem, obj, v)[0];
    const todo = e.kind === 'order' ? e : (!sp ? fetch(obj) : null);
    if (todo && first && !(sp && SPOTS[sp].room === v)) route = { todo: todo.id, via: first };
  } else if (key === 'room_now' && e.kind === 'loc') {
    const sp = roomSpot(e, v), todo = sp !== e.spot ? fetch(e.obj) : null;
    if (todo) route = { todo: todo.id, via: sp };
  }
  return { text, consequence: cons, say, marks, changes, route };
}
function defaultRoom(S, e) {
  const sp = e && e.kind === 'loc' ? e.spot : e && e.obj ? knownSpot(locOf(S.mem, e.obj)) : null;
  return sp && SPOTS[sp] && SPOTS[sp].room === 'bedroom' ? 'living' : 'bedroom';
}
function defaultTime(S, e) {
  const t = S.w.t;
  if (e && e.kind === 'order' && e.due != null && e.due > t + 1) return e.due;
  return Math.ceil((t + 15) / 5) * 5;
}
// the sentences a magnet could say on this line, for the list under its verb; cur: the magnet now there
function candidates(S, e, cur) {
  const k = cur ? VERB_KINDS[cur.verb] : null;
  const person = k === 'person' ? cur.value : 'Sam', room = k === 'room' ? cur.value : defaultRoom(S, e);
  const time = k && /time/.test(k) && cur.value != null ? cur.value : defaultTime(S, e);
  const where = !e || e.kind === 'loc', all = [{ verb: 'keep', value: null }, { verb: 'keep', value: time }, { verb: 'ask', value: 'me' }, { verb: 'ask', value: 'Sam' },
    { verb: 'does', value: person }, { verb: 'wait', value: null }, { verb: 'moves', value: person }, { verb: 'look', value: room }, { verb: 'room_now', value: room },
    { verb: 'check', value: time }, { verb: 'by', value: time }, { verb: 'at', value: time }];
  return all.filter(m => !e || VERB_WHERE[m.verb] === 'both' || VERB_WHERE[m.verb] === (where ? 'where' : 'todo'))
            .filter(m => !(m.verb === 'keep' && e && e.kind === 'order' && (m.value != null || e.source !== 'other')));
}

// ------------------------------------------------------------------ the engine, wired to main.js
// ctx: {S: () => S, snap, remember, ev, count, say, resolveStickiesFor, offline}
export function initMagnets(ctx) {
  const cache = new Map();
  let groupN = 0;
  const newGroup = () => 'mag' + (++groupN);
  const st = () => { const S = ctx.S(); if (!S.asksOther) S.asksOther = []; if (!S.nextMag) S.nextMag = 1; return S; };

  async function modelOrder(S, e, c, o, skip) {
    const k = JSON.stringify([e.id, lineText(e), e.due ?? null, c, o.keys]);
    if (cache.has(k)) return cache.get(k);
    const t0 = performance.now();
    const got = await magnetModel(facts(S, e, c, o));
    let res = null;
    if (got && Array.isArray(got.order)) {
      let allowed = o.ok ? o.keys : null, means = o.means ?? null;
      if (c.kind === 'words' && got.content && got.content.kind) {        // what the model says the words hold, checked by the rules
        const gk = String(got.content.kind);
        if (gk === 'words') { allowed = LEGACY[e.kind].filter(x => e.kind === 'loc' ? x !== 'hold' : true); means = null; }
        else if (['person', 'room', 'time'].includes(gk)) {
          const mc = normContent({ kind: gk, value: got.content.value }, S.w.t), o2 = options(S, e, mc, skip);
          allowed = o2.ok ? o2.keys : null; means = mc;
        } else allowed = null;
      }
      if (allowed) {
        const order = [...new Set(got.order.map(String))].filter(x => allowed.includes(x));      // never a reading outside the set
        if (order.length) res = { keys: [...order, ...allowed.filter(x => !order.includes(x))], means };
      }
    }
    ctx.ev('magnet_model', { id: e.id, content: c, got: got || null, used: !!res, ms: Math.round(performance.now() - t0) });
    if (res) { if (cache.size > 200) cache.clear(); cache.set(k, res); }
    return res;
  }
  // the readings that apply, best first: the rules, then (online) the model's order. Written words with a cue the rules know
  // ("ask Sam", "Sam will do it", "check at 10:40") keep the rules' reading: in the 12/06 online check the model got 5 of the
  // 9 such phrases wrong (it dropped "Sam" and took "ask Sam" as "ask me"). The model reads the words the rules cannot read.
  async function readingsFor(S, e, c, opts = {}) {
    const o = options(S, e, c, opts.skip);
    if (!o.ok && !o.unread) return o;
    let r = o.ok ? { ok: true, keys: o.keys, means: o.means || null, by: 'rules' } : o;
    if (!ctx.offline && !opts.noModel && e && (c.kind === 'words' ? !o.cue : o.keys.length > 1)) {
      const m = await modelOrder(S, e, c, o, opts.skip);
      if (m) r = { ok: true, keys: m.keys, means: m.means, by: 'model' };
    }
    return r;
  }
  function describe(S, e, c, keys) {
    const base = plan(S);
    return keys.map(k => ({ key: k, text: readingText(k, e, c), consequence: consequence(S, e, c, k, base), sign: SIGNS[k] || 'none' }));
  }
  const withMeans = (c, r) => c.kind === 'words' ? Object.assign({}, c, { means: r.means || null }) : c;

  // what follows a reading at once: a note of the robot's on the line is answered, or (ask Sam) its question goes to Sam
  function after(S, e, item) {
    if (SETTLES.includes(item.effect)) ctx.resolveStickiesFor(e.id);
    if (item.effect === 'ask_other') {
      const note = S.stickies.find(s => s.anchor === e.id), who = valueOf(item);
      if (note) {
        ctx.resolveStickiesFor(e.id, 'to_other');
        const key = 'other:' + (note.ctx.kind === 'loc' && note.ctx.missing ? 'missing:' : '') + e.id;
        if (!S.agent.asked.has(key)) {
          S.agent.asked.add(key); (S.agent.otherOpen = S.agent.otherOpen || {})[e.id] = { t: S.w.t, key, who };
          askOther({ ctx: note.ctx, forTask: note.forTask, key, who });
        }
      }
    }
  }
  // sn (12/07): the sentence {verb, value, face, via}; the magnet keeps it (its face is its text and label)
  function stickNow(S, e, c, key, r, g, kind = 'magnet', sn = null) {
    const cc = withMeans(c, r), before = ctx.snap(e);
    const item = makeItem(S, e, cc, key, r.keys.filter(k => k !== key), r.by);
    if (sn) Object.assign(item, { verb: sn.verb, value: sn.value ?? null, text: sn.face, label: sn.face });
    const z = applyEffect(S, e, item, o => addOrder(S.mem, o));
    let index = 'pin';
    if (key !== 'pin') { e.words = e.words || []; e.words.push(item); index = e.words.length - 1; }
    ctx.remember(kind, e.id, before, false, { group: g });
    if (z) ctx.remember(kind, z.id, null, true, { group: g });
    after(S, e, item);
    ctx.count('magnet');
    ctx.ev('magnet', Object.assign({ id: e.id, mid: item.mid, content: cc, reading: key, others: item.others, by: r.by, todo: z ? z.id : null, via: kind },
                                   sn ? { verb: sn.verb, value: sn.value ?? null, face: sn.face, via: sn.via || kind } : {}));
    return { index, item };
  }
  function takeOff(S, e, index, g, kind) {
    const item = e.words[index], before = ctx.snap(e);
    const z = item.effect === 'check_at' ? get(S.mem, item.todo) : null, zb = z && ctx.snap(z);
    const note = revertEffect(S, e, item);
    e.words.splice(index, 1);
    if (e.pinAt != null && index < e.pinAt) e.pinAt--;     // (stage 3, 1c: "keep" keeps its place after the magnets before it)
    ctx.remember(kind, e.id, before, false, { group: g });
    if (z) ctx.remember(kind, z.id, zb, false, { group: g });
    ctx.count('unstick'); ctx.ev('unstick', { id: e.id, mid: item.mid || null, reading: item.effect, note, via: kind });
    return note;
  }
  const refuse = (id, c, reason, type = 'magnet_refused') => { ctx.ev(type, { id, content: c, reason }); ctx.say(reason); return { ok: false, reason, readings: [] }; };
  const sayStuck = (item, chosen, n, where) => ctx.say((item.effect === 'pin' ? (item.verb ? '"keep" on this line: ' : 'A magnet on this line: ') : '"' + item.label + '" on this line: ') + chosen.text + ' ' +
    (chosen.consequence ? chosen.consequence + ' ' : '') + (n > 1 ? 'Tap the magnet for its other readings; ' : '') + 'Ctrl+Z takes it back.');

  const actions = {
    async magnetReadings(id, content) {
      const S = st(), e = get(S.mem, id), c = normContent(content, S.w.t);
      const r = await readingsFor(S, e, c);
      if (ctx.S() !== S) return { ok: false, reason: 'The morning was reset.', readings: [] };
      if (!r.ok) return { ok: false, reason: r.reason, content: c, readings: [] };
      const cc = withMeans(c, r);
      return { ok: true, reason: null, content: cc, by: r.by, readings: describe(S, e, cc, r.keys) };
    },
    async stickMagnet(id, content, key = null) {
      const S = st(), e = get(S.mem, id), c = normContent(content, S.w.t);
      const r = await readingsFor(S, e, c);
      if (ctx.S() !== S) return { ok: false, reason: 'The morning was reset.', readings: [] };
      if (!r.ok) return refuse(id, c, r.reason);
      const k = key || r.keys[0];
      if (!r.keys.includes(k)) return refuse(id, c, 'That reading does not apply here.');
      const list = describe(S, e, withMeans(c, r), r.keys);       // before it applies: what each reading would do
      const { index, item } = stickNow(S, e, c, k, r, newGroup());
      sayStuck(item, list.find(x => x.key === k), list.length);
      return { ok: true, reason: null, index, applied: k, readings: list };
    },
    switchReading(id, index, key) {
      const S = st(), e = get(S.mem, id);
      if (index === 'pin') return { ok: false, reason: 'A blank magnet has one reading: it holds the line.' };
      const item = e && e.words && e.words[index];
      if (!item) return { ok: false, reason: 'There is no magnet there.' };
      if (item.effect === key) return { ok: true, reason: null, applied: key };
      const m = meansOf(item.content);
      const o = m ? options(S, e, m, index) : { ok: true, keys: [item.effect, ...(item.others || [])] };
      if (!o.ok) return refuse(id, item.content, o.reason, 'reading_refused');
      if (!o.keys.includes(key)) return refuse(id, item.content, 'That reading does not apply here.', 'reading_refused');
      const g = newGroup(), before = ctx.snap(e);
      const zOld = item.effect === 'check_at' ? get(S.mem, item.todo) : null, zb = zOld && ctx.snap(zOld);
      const note = revertEffect(S, e, item);
      const n = makeItem(S, e, item.content, key, [item.effect, ...(item.others || [])].filter(k => k !== key), item.by);
      n.mid = item.mid; S.nextMag--;
      const z = applyEffect(S, e, n, o2 => addOrder(S.mem, o2));
      e.words[index] = n;
      ctx.remember('reading', e.id, before, false, { group: g });
      if (zOld) ctx.remember('reading', zOld.id, zb, false, { group: g });
      if (z) ctx.remember('reading', z.id, null, true, { group: g });
      after(S, e, n);
      ctx.count('magnet_reading'); ctx.ev('magnet_reading', { id, mid: n.mid, from: item.effect, to: key, note });
      const cons = consequence(S, e, n.content, key, plan(S));
      ctx.say('"' + n.label + '" now reads: ' + n.reading + ' ' + (note ? 'Before: ' + note + ' ' : '') + 'Ctrl+Z takes it back.');
      return { ok: true, reason: null, applied: key, note, consequence: cons };
    },
    unstick(id, index) {
      const S = st(), e = get(S.mem, id);
      if (!e) return { ok: false, reason: 'There is no such line.' };
      if (index === 'pin') {
        if (!e.pinned) return { ok: false, reason: 'There is no blank magnet on this line.' };
        const b = ctx.snap(e); e.pinned = false; ctx.remember('unstick', id, b, false, { group: newGroup() });
        ctx.count('unstick'); ctx.ev('unstick', { id, mid: null, reading: 'pin', note: null, via: 'unstick' });
        ctx.say('The magnet is off: the line fades again. Ctrl+Z puts it back.');
        return { ok: true, reason: null, note: null };
      }
      const item = e.words && e.words[index];
      if (!item) return { ok: false, reason: 'There is no magnet there.' };
      const note = takeOff(S, e, index, newGroup(), 'unstick');
      ctx.say('"' + item.text + '" is off this line' + (note ? ': ' + note : '.') + ' Ctrl+Z puts it back.');
      return { ok: true, reason: null, note };
    },
    async moveMagnet(fromId, index, toId) {
      const S = st(), e = get(S.mem, fromId), to = get(S.mem, toId);
      if (fromId === toId) return { ok: false, reason: 'The magnet is already on this line.', readings: [] };
      const item = index === 'pin' ? null : e && e.words && e.words[index];
      if (!e || (index === 'pin' ? !e.pinned : !item)) return { ok: false, reason: 'There is no magnet there.', readings: [] };
      // 12/07 (Part M, decision 6): a magnet keeps its verb on the other line; where the verb does not apply, it stays put
      const sn = index === 'pin' ? { verb: 'keep', value: null } : sentenceOf(item);
      if (sn) {
        const chk = verbCheck(S, to, sn);
        if (!chk.ok) { ctx.ev('magnet_move_refused', { from: fromId, to: toId, verb: sn.verb, value: sn.value, reason: chk.reason }); ctx.say(chk.reason + ' The magnet stays where it was.'); return { ok: false, reason: chk.reason, readings: [] }; }
        const g = newGroup(), face = faceOf(sn), list = describe(S, to, chk.content, [chk.key]);
        if (index === 'pin') { const b = ctx.snap(e); e.pinned = false; ctx.remember('move_mag', e.id, b, false, { group: g }); }
        else takeOff(S, e, index, g, 'move_mag');
        if (chk.key === 'pin') to.pinAt = (to.words || []).length;
        const res = stickNow(S, to, chk.content, chk.key, { keys: [chk.key], by: 'rules' }, g, 'move_mag', Object.assign({ face, via: 'move' }, sn));
        ctx.say('"' + face + '" is on ' + lineName(to) + ' now. Ctrl+Z takes it back.');      // 12/07 (stage 3, U3)
        return { ok: true, reason: null, index: res.index, applied: chk.key, readings: list };
      }
      const c = index === 'pin' ? { kind: 'blank', value: null } : contentOf(item);
      const r = await readingsFor(S, to, c);
      if (ctx.S() !== S) return { ok: false, reason: 'The morning was reset.', readings: [] };
      if (!r.ok) { ctx.ev('magnet_move_refused', { from: fromId, to: toId, content: c, reason: r.reason }); ctx.say(r.reason + ' The magnet stays where it was.'); return { ok: false, reason: r.reason, readings: [] }; }
      const i2 = index === 'pin' ? 'pin' : (e.words || []).indexOf(item);
      if (i2 === -1 || (i2 === 'pin' && !e.pinned)) return { ok: false, reason: 'The magnet came off meanwhile.', readings: [] };
      const list = describe(S, to, withMeans(c, r), r.keys), g = newGroup();
      if (i2 === 'pin') { const b = ctx.snap(e); e.pinned = false; ctx.remember('move_mag', e.id, b, false, { group: g }); }
      else takeOff(S, e, i2, g, 'move_mag');
      const res = stickNow(S, to, c, r.keys[0], r, g, 'move_mag');
      sayStuck(res.item, list[0], list.length);
      return { ok: true, reason: null, index: res.index, applied: r.keys[0], readings: list };
    },
    magnetsOn(id) {
      const S = st(), e = get(S.mem, id); if (!e) return [];
      const out = [];
      // 12/07 (Part M): each also says its sentence: m {verb, value} (null for words the robot did not understand), face, parts,
      // and actedAt (when the robot last acted on it; the board makes it pulse)
      const kp = { verb: 'keep', value: null };
      const pinItem = e.pinned ? { index: 'pin', mid: null, kind: 'blank', value: null, means: null, label: '', key: 'pin', text: readingText('pin', e, { kind: 'blank' }), short: readingShort('pin', e, { kind: 'blank' }), sign: SIGNS.pin, others: [], by: 'rules',
                               m: kp, face: 'keep', parts: faceParts(kp), actedAt: null } : null;
      // 12/07 (stage 3, 1c): "keep" sits at its own place in the row (e.pinAt; before, always first), so that changing a magnet
      // to "keep" does not move it to the front
      const pinAt = pinItem ? Math.max(0, Math.min(e.pinAt ?? 0, (e.words || []).length)) : -1;
      if (pinAt === 0) out.push(pinItem);
      (e.words || []).forEach((w, i) => {
        const c = w.content || { kind: 'words', value: w.text }, m = sentenceOf(w);
        out.push({ index: i, mid: w.mid || null, kind: c.kind, value: c.value, means: c.means || null, from: c.from || null, label: w.label || w.text, key: w.effect,
                   text: w.reading || readingText(w.effect, e, c), short: readingShort(w.effect, e, c), sign: SIGNS[w.effect] || 'none', others: w.others || [], by: w.by || 'rules',
                   m, face: m ? faceOf(m) : (w.label || w.text), parts: m ? faceParts(m) : [['text', w.label || w.text]],
                   actedAt: ((S.acts || {})[id + '|' + w.effect] || {}).t ?? null, acted: ((S.acts || {})[id + '|' + w.effect] || {}).what || null });
        if (pinAt === i + 1) out.push(pinItem);
      });
      return out;
    },
    // 12/06 (agent S2b): the readings of a magnet that is already stuck, the applied one first, each with its consequence line
    // worked out now, on the memory as it would be without this magnet (magnetReadings cannot do this: it refuses a content
    // the line already has). Changes nothing. -> {ok, reason, label, applied, readings: [{key, text, consequence, sign}]}
    readingsOn(id, index) {
      const S = st(), e = get(S.mem, id);
      const item = index === 'pin' ? null : e && e.words && e.words[index];
      if (!e || (index === 'pin' ? !e.pinned : !item)) return { ok: false, reason: 'There is no magnet there.', readings: [] };
      const entries = copy(S.mem.entries), e2 = entries.find(x => x.id === id);
      const S2 = Object.assign({}, S, { mem: { t: S.mem.t, entries } });
      if (index === 'pin') { e2.pinned = false; return { ok: true, reason: null, label: '', applied: 'pin', readings: describe(S2, e2, { kind: 'blank', value: null }, ['pin']) }; }
      const c = item.content || { kind: 'words', value: item.text, means: null };
      revertEffect(S2, e2, e2.words[index]); e2.words.splice(index, 1);
      const m = meansOf(c), o = m ? options(S2, e2, m) : null;
      const rest = (o && o.ok ? o.keys : (item.others || [])).filter(k => k !== item.effect);
      return { ok: true, reason: null, label: item.label || item.text, applied: item.effect, readings: describe(S2, e2, c, [item.effect, ...rest]) };
    },
    asksOther() {
      const S = st(), t = S.w.t;
      return S.asksOther.filter(q => q.status === 'open' || t - q.answeredAt < 3).map(q => Object.assign({}, q));
    },

    // ---------------------------------------------------------------- 12/07 (Part M): the sentence magnet
    // previewSentence(id, m) -> {ok, reason, face, key, text, consequence, marks: [{t, label}], changes: [{id, from, to}], route}
    //     What the robot would do with this magnet on this line, worked out on a copy (feedforward, M4). Rules only, no model,
    //     nothing logged, nothing changed. route: {todo, via} (the to-do whose way on the sketch changes, and the place it would
    //     go to first), or null.
    previewSentence(id, m0) {
      const S = st(), e = get(S.mem, id), m = normSentence(m0, S.w.t);
      if (!m) return { ok: false, reason: 'I do not know this magnet.', face: '' };
      const face = faceOf(m), k = [id, face, S.w.t, (S.undo || []).length, S.mem.entries.length, e && JSON.stringify([e.words, e.pinned, e.spot, e.due, e.done, e.cancelled, e.erased])].join('|');
      if (pvCache.k === k) return pvCache.v;
      const chk = verbCheck(S, e, m);
      let v;
      if (!chk.ok) v = { ok: false, reason: chk.reason, face, m };
      else { let p; try { p = previewOf(S, e, m, chk); } catch (err) { console.error('preview', err); p = { text: readingText(chk.key, e, chk.content), consequence: '', marks: [], changes: [], route: null }; }
             v = Object.assign({ ok: true, reason: null, face, m, key: chk.key }, p); }
      pvCache.k = k; pvCache.v = v;
      return v;
    },
    // previewChange(id, index, m) -> as previewSentence, for a stuck magnet changed to m (worked out on the line without it)
    previewChange(id, index, m0) {
      const S = st(), e = get(S.mem, id), m = normSentence(m0, S.w.t), cur = sentencesOn(e).find(x => x.index === index);
      if (!m || !cur) return { ok: false, reason: 'There is no magnet there.', face: m ? faceOf(m) : '' };
      const entries = copy(S.mem.entries), e2 = entries.find(x => x.id === id), S2 = Object.assign({}, S, { mem: { t: S.mem.t, entries } });
      if (index === 'pin') e2.pinned = false; else { revertEffect(S2, e2, e2.words[index]); e2.words.splice(index, 1); }
      const chk = verbCheck(S2, e2, m);
      if (!chk.ok) return { ok: false, reason: chk.reason, face: faceOf(m), m };
      try { return Object.assign({ ok: true, reason: null, face: faceOf(m), m, key: chk.key }, previewOf(S2, e2, m, chk)); }
      catch (err) { console.error('preview', err); return { ok: true, face: faceOf(m), m, key: chk.key, text: readingText(chk.key, e2, chk.content), consequence: '', marks: [], changes: [], route: null }; }
    },
    // stickSentence(id, m, via) -> {ok, reason, index, applied, face, text, consequence}   one undo step; logged 'magnet' (with
    //     verb, value, face, via) or 'magnet_refused'. via: how it got there (drag, click, key, typed, sketch).
    stickSentence(id, m0, via = 'click') {
      const S = st(), e = get(S.mem, id), m = normSentence(m0, S.w.t);
      if (!m) { ctx.say('I do not know this magnet.'); return { ok: false, reason: 'I do not know this magnet.' }; }
      const face = faceOf(m), chk = verbCheck(S, e, m);
      if (!chk.ok) {
        ctx.ev('magnet_refused', { id, verb: m.verb, value: m.value, face, reason: chk.reason, via }); ctx.count('magnet_refused'); ctx.say(chk.reason);
        return { ok: false, reason: chk.reason, face };
      }
      let say = '';                                                   // before it applies: what it will do (the plain words)
      try { say = plainOf(S, e, m, chk); } catch (err) { console.error('plain', err); say = readingText(chk.key, e, chk.content); }
      if (m.verb === 'keep' && m.value == null) e.pinAt = (e.words || []).length;      // (stage 3, 1c: "keep" goes after the last magnet in the row)
      const res = stickNow(S, e, chk.content, chk.key, { keys: [chk.key], by: 'rules' }, newGroup(), 'magnet', Object.assign({ face, via }, m));
      // 12/07 (stage 3, U3): the line after sticking says only where it went (what it does was in the preview, beside the line)
      ctx.say('"' + face + '" is on ' + lineName(e) + '. Ctrl+Z takes it back.');
      return { ok: true, reason: null, index: res.index, applied: chk.key, face, text: say, consequence: say };
    },
    // changeSentence(id, index, m, via) -> {ok, reason, index, applied, note}   a stuck magnet says something else (its value
    //     from a picker, or another sentence from the list under its verb). One undo step; logged 'magnet_changed'.
    changeSentence(id, index, m0, via = 'picker') {
      const S = st(), e = get(S.mem, id), m = normSentence(m0, S.w.t);
      const cur = sentencesOn(e).find(x => x.index === index);
      if (!e || !cur) return { ok: false, reason: 'There is no magnet there.' };
      if (!m) return { ok: false, reason: 'I do not know this magnet.' };
      if (sameSentence(cur.m, m)) return { ok: true, same: true, index, applied: cur.item ? cur.item.effect : 'pin' };
      const face = faceOf(m), chk = verbCheck(S, e, m, index);
      if (!chk.ok) { ctx.ev('magnet_change_refused', { id, from: cur.m, to: m, reason: chk.reason }); ctx.say(chk.reason); return { ok: false, reason: chk.reason }; }
      const g = newGroup(), before = ctx.snap(e), old = cur.item;
      const zOld = old && old.effect === 'check_at' ? get(S.mem, old.todo) : null, zb = zOld && ctx.snap(zOld);
      let note = null;
      if (index === 'pin') e.pinned = false;
      else { note = revertEffect(S, e, old); e.words.splice(index, 1); }
      let item, z = null, at = 'pin';
      // 12/07 (stage 3, 1c): the magnet keeps its place in the row. "keep" is drawn at e.pinAt (magnetsOn), so a change to "keep"
      // stays where the magnet was, and a change from "keep" goes back into the row where "keep" was
      if (chk.key === 'pin') { e.pinned = true; e.pinAt = index === 'pin' ? (e.pinAt ?? 0) : index; item = { effect: 'pin' }; }
      else {
        item = makeItem(S, e, chk.content, chk.key, [], 'rules');
        Object.assign(item, { verb: m.verb, value: m.value, text: face, label: face });
        if (old && old.mid) { item.mid = old.mid; S.nextMag--; }
        z = applyEffect(S, e, item, o => addOrder(S.mem, o));
        e.words = e.words || [];
        at = index === 'pin' ? Math.min(e.pinAt ?? 0, e.words.length) : Math.min(index, e.words.length);
        e.words.splice(at, 0, item);
      }
      ctx.remember('magnet_change', e.id, before, false, { group: g });
      if (zOld) ctx.remember('magnet_change', zOld.id, zb, false, { group: g });
      if (z) ctx.remember('magnet_change', z.id, null, true, { group: g });
      after(S, e, item);
      ctx.count('magnet_changed');
      ctx.ev('magnet_changed', { id, mid: (old && old.mid) || null, from: cur.m, to: { verb: m.verb, value: m.value }, face, key: chk.key, note, via });
      ctx.say('The magnet now says "' + face + '".' + (note ? ' Before: ' + note : '') + ' Ctrl+Z takes it back.');
      return { ok: true, reason: null, index: at, applied: chk.key, note };
    },
    // otherSentences(id, index) -> {ok, list: [{m, face, key, text, consequence, on}]}   what else a stuck magnet could say on its
    //     line, the one it says first (on: true), each with what the robot would then do, worked out on the line without this
    //     magnet. Changes nothing.
    otherSentences(id, index) {
      const S = st(), e = get(S.mem, id), cur = sentencesOn(e).find(x => x.index === index);
      if (!e || !cur || !cur.m) return { ok: false, list: [] };
      const entries = copy(S.mem.entries), e2 = entries.find(x => x.id === id), S2 = Object.assign({}, S, { mem: { t: S.mem.t, entries } });
      if (index === 'pin') e2.pinned = false; else { revertEffect(S2, e2, e2.words[index]); e2.words.splice(index, 1); }
      const list = [];
      for (const m of [cur.m, ...candidates(S, e, cur.m).filter(x => !sameSentence(x, cur.m))]) {
        const chk = verbCheck(S2, e2, m);
        if (!chk.ok) continue;
        // 12/07 (stage 3, U3): each with the robot's one plain sentence (plainOf), worked out on the line without this magnet
        let say; try { say = plainOf(S2, e2, m, chk); } catch (err) { console.error('plain', err); say = readingText(chk.key, e2, chk.content); }
        list.push({ m, face: faceOf(m), key: chk.key, text: say, consequence: say, on: sameSentence(m, cur.m) });
      }
      return { ok: true, list };
    },
    // magnetSay(id, index) -> {ok, face, say}   what a stuck magnet makes the robot do, in its plain words (the hint when you
    //     point at it, and a tap on "keep"), worked out on the line without it. Changes nothing.
    magnetSay(id, index) {
      const S = st(), e = get(S.mem, id), cur = sentencesOn(e).find(x => String(x.index) === String(index));
      if (!e || !cur || !cur.m) return { ok: false, face: cur && cur.item ? cur.item.label || cur.item.text : '', say: '' };
      const k = [id, index, faceOf(cur.m), Math.floor(S.w.t * 4), (S.undo || []).length].join('|');
      if (sayCache.k === k) return sayCache.v;
      const entries = copy(S.mem.entries), e2 = entries.find(x => x.id === id), S2 = Object.assign({}, S, { mem: { t: S.mem.t, entries } });
      if (index === 'pin') e2.pinned = false; else { revertEffect(S2, e2, e2.words[index]); e2.words.splice(index, 1); }
      const chk = verbCheck(S2, e2, cur.m);
      let say = '';
      try { say = chk.ok ? plainOf(S2, e2, cur.m, chk) : readingText(cur.item ? cur.item.effect : 'pin', e, cur.item ? cur.item.content : { kind: 'blank' }); } catch (err) { console.error('plain', err); }
      sayCache.k = k; sayCache.v = { ok: true, face: faceOf(cur.m), say };
      return sayCache.v;
    },
    // magnetEffects(id, index) -> {lines: [ids], obj, marks: [{t, label}]}   what a stuck magnet touches (pointing at it lights
    //     these, M5): its line, the to-dos it bears on, the thing's magnet on the sketch, times on the ruler
    magnetEffects(id, index) {
      const S = st(), e = get(S.mem, id), cur = sentencesOn(e).find(x => x.index === index);
      if (!e || !cur) return { lines: [], obj: null, marks: [] };
      const key = cur.item ? cur.item.effect : 'pin', v = cur.m ? cur.m.value : null, lines = [id], marks = [];
      const open = x => x.kind === 'order' && !x.erased && !x.done && !x.cancelled && !x.failed;
      if (e.kind === 'loc') { for (const x of S.mem.entries) if (open(x) && (x.obj === e.obj || x.checkObj === e.obj)) lines.push(x.id); }
      else if (key === 'look_first' && e.obj) lines.push('loc:' + e.obj);
      if (key === 'check_at' && cur.item.todo && !lines.includes(cur.item.todo)) lines.push(cur.item.todo);
      // 12/07 (stage 3, U3): a mark only where the time is firm (a set check, "until", a to-do's own time, the doubt time of
      // "moves it often"); the forecast times of a question are no longer marked (the robot may see the thing earlier)
      if (v != null || key === 'moves_often') marks.push(...firmMarks(S, e, key, v));
      return { lines: [...new Set(lines)], obj: e.obj || null, marks };
    },
  };
  const pvCache = { k: null, v: null }, sayCache = { k: null, v: null };

  // 12/07 (Part M5): the robot acted on a magnet: it pulses on the board for about two simulated minutes, the robot's bubble
  // names it, the "Robot now" line names it (S.magActed), and it is logged (magnet_acted). key: the reading it acted on.
  function acted(lineId, key, what, bubble) {
    const S = st(), e = get(S.mem, lineId), t = S.w.t;
    const item = key === 'pin' ? null : e && (e.words || []).find(w => w.effect === key);
    if (!e || (!item && key !== 'pin')) return null;
    const m = item ? sentenceOf(item) : { verb: 'keep', value: null }, face = m ? faceOf(m) : item.label;
    // kept beside the memory, not on the magnet: the line itself does not change (undo still works on it)
    (S.acts = S.acts || {})[lineId + '|' + key] = { t, what };      // (not rounded: rounded up, it would start after the clock)
    S.magActed = { t, id: lineId, key, mid: item ? item.mid || null : null, face, what };
    if (bubble && S.cond !== 'A') { S.w.robot.say = bubble + ' (your magnet)'; S.sayUntil = t + 2; S.sayMagUntil = t + 2; }
    ctx.count('magnet_acted');
    ctx.ev('magnet_acted', { id: lineId, key, mid: item ? item.mid || null : null, verb: m ? m.verb : null, value: m ? m.value : null, face, what });
    return face;
  }

  // ---------------------------------------------------------------- "ask Sam": the question goes to Sam, who answers ~2 min later
  function askOther(a) {
    const S = st(), t = S.w.t, c = a.ctx, who = a.who || 'Sam';
    const about = c.kind === 'loc' ? (c.missing ? 'missing' : 'loc') : 'order';
    const text = about === 'missing' ? who + ', where ' + (c.plural ? 'are' : 'is') + ' the ' + c.label + '?'
      : about === 'loc' ? who + ', ' + (c.plural ? 'are' : 'is') + ' the ' + c.label + ' still on the ' + c.spotLabel + '?'
      : c.source === 'other' && c.who === who ? who + ', do you still want "' + c.text + '" at ' + c.when + '?' : who + ', is "' + c.text + '" at ' + c.when + ' still on?';
    const q = { id: 'q' + (S.asksOther.length + 1), to: who, about, anchor: c.id, obj: c.obj || null, forTask: a.forTask, key: a.key, text,
                t: Math.round(t * 100) / 100, answerAt: t + SAM_WAIT, answer: null, answeredAt: null, status: 'open', changed: false };
    S.asksOther.push(q);
    S.w.robot.say = 'asking ' + who; S.sayUntil = t + 2;
    // 12/07 (M5): the "ask Sam" magnet on that line is what made the robot ask (the bubble says "asking Sam (your magnet)")
    if (hasWord(get(S.mem, c.id), 'ask_other'))
      acted(c.id, 'ask_other', about === 'missing' ? 'asking ' + who + ' where the ' + c.label + ' ' + (c.plural ? 'are' : 'is')
        : about === 'loc' ? 'asking ' + who + ' if the ' + c.label + ' ' + (c.plural ? 'are' : 'is') + ' still on the ' + c.spotLabel : 'asking ' + who + ' if "' + c.text + '" is still on', 'asking ' + who);
    ctx.count('ask_other');
    ctx.ev('ask_other', { qid: q.id, to: who, about, anchor: q.anchor, text, forTask: a.forTask });
  }
  // Sam's answer: the truth about a place; for a to-do, what the script says (the stale to-do after Sam's message: no need;
  // the one Sam moved: at the new time; otherwise, and in free play: yes, still on). Written as "someone told the robot".
  function answer(S, q) {
    const t = S.w.t, M = S.morning, who = q.to;
    let changed = false;
    if (q.about !== 'order') {
      const l = locOf(S.mem, q.obj), truth = S.w.objects[q.obj], pl = !!OBJECTS[q.obj].plural;
      if (!l || !SPOTS[truth]) q.answer = 'The robot has ' + (pl ? 'them' : 'it') + '.';
      else {
        const same = l.spot === truth;
        if (!same) trace(l, t, who);
        l.erased = false; l.spot = truth; l.source = 'other'; l.who = who; l.seenAt = t; l.clarity = 1;
        l.notAt = (l.notAt || []).filter(s => s !== truth); delete l.vague;
        // (Stage D, 12/07 night: to "where is the mug?" Sam says where it is, even when the robot has just seen it there itself;
        // "Yes, still on the bed." answered a question that was not asked)
        q.answer = same && q.about !== 'missing' ? 'Yes, still on the ' + SPOTS[truth].label + '.' : (pl ? 'They are' : 'It is') + ' on the ' + SPOTS[truth].label + '.';
        changed = !same;
        ctx.resolveStickiesFor(l.id, 'other');
      }
    } else {
      const e = get(S.mem, q.anchor), scripted = S.mem.entries.filter(x => x.kind === 'order').slice(0, M.orders.length), i = e ? scripted.indexOf(e) : -1;
      if (!e) q.answer = 'Yes, still on.';
      else if (i === M.stale.order && t >= M.stale.t) { e.cancelled = true; e.toldAt = t; q.answer = 'No need.'; changed = true; }
      else if (i === M.resched.order && t >= M.resched.t && (M.resched.who || 'Sam') === who && M.resched.due > t && e.due !== M.resched.due) {
        trace(e, t, who); e.due = M.resched.due; e.by = false; e.toldAt = t; q.answer = 'Yes, but at ' + fmt(M.resched.due) + ', not before.'; changed = true;
      } else { e.toldAt = t; q.answer = 'Yes, still on.'; }
      if (e) ctx.resolveStickiesFor(e.id, 'other');
    }
    q.status = 'answered'; q.answeredAt = Math.round(t * 100) / 100; q.changed = changed;
    if (S.agent.otherOpen) delete S.agent.otherOpen[q.anchor];
    // 12/07 (M5): the answer came because of your "ask Sam" magnet: it pulses again, and the "Robot now" line says the answer
    if (hasWord(get(S.mem, q.anchor), 'ask_other')) acted(q.anchor, 'ask_other', who + ' answered "' + String(q.answer).replace(/[.!]+$/, '') + '"', null);
    ctx.count('other_answer');
    ctx.ev('other_answer', { qid: q.id, to: who, about: q.about, anchor: q.anchor, answer: q.answer, changed });
    if (S.cond !== 'A') ctx.say(who + ' answered the robot: "' + q.answer + '"' + (changed ? ' The line is rewritten in teal ink, as someone told the robot.' : ''));
  }
  // once per step of the clock: Sam's answers that are due; a room magnet read as "it is there now" comes off when the line
  // has since been rewritten to a place in another room (the robot saw it, or Sam said so)
  function tick() {
    const S = ctx.S(); if (!S) return;
    for (const q of S.asksOther || []) if (q.status === 'open' && S.w.t >= q.answerAt) answer(st(), q);
    // 12/07 (M5): "Sam does it" and "wait for me" act when the robot would have set off for the to-do: it does not go
    for (const e of S.mem.entries) {
      if (e.kind !== 'order' || e.erased || e.done || e.cancelled || e.failed || !e.words || !e.words.length || e.due == null) continue;
      const key = hasWord(e, 'other_does') ? 'other_does' : hasWord(e, 'hold') && !e.released ? 'hold' : null;
      if (!key || (S.acts || {})[e.id + '|' + key]) continue;
      const d = departTime(S.w, S.mem, e);
      if (d == null || S.w.t < d) continue;
      const v = magValue(e, 'other_does');
      if (key === 'other_does') acted(e.id, key, 'leaving "' + e.text + '" to ' + (v === 'me' ? 'you' : v || 'Sam'), 'leaving it to ' + (v === 'me' ? 'you' : v || 'Sam'));
      else acted(e.id, key, 'waiting for your tap on "' + e.text + '"', 'waiting for you');
    }
    for (const l of S.mem.entries) {
      if (l.kind !== 'loc' || !l.words || !l.words.length || !l.spot) continue;
      const i = l.words.findIndex(w => w.effect === 'room_now' && w.set && (l.spot !== w.set.spot || l.seenAt !== w.set.seenAt) &&
                                       (l.spot === 'robot' || SPOTS[l.spot].room !== valueOf(w)));
      if (i < 0) continue;
      const w = l.words.splice(i, 1)[0];
      ctx.ev('magnet_dropped', { id: l.id, mid: w.mid, reading: 'room_now', spot: l.spot });
      if (S.cond !== 'A') ctx.say('The "' + w.label + '" magnet came off the ' + OBJECTS[l.obj].label + ' line: ' + (l.spot === 'robot' ? 'the robot has ' + themIt(l.obj) + ' now.' : 'the line now says the ' + SPOTS[l.spot].label + '.'));
    }
  }
  // the old word tool (main.js actions.word): its magnets get the same fields; words holding a person, a room or a time go here
  function legacyItem(e, text, effect, by) {
    const S = st(), c = { kind: 'words', value: text, means: null };
    return Object.assign(makeItem(S, e, c, effect, [], by), { text });
  }
  const wordsMean = (text, now) => !!readWords(text, now).means;
  return { actions, askOther, tick, legacyItem, wordsMean, acted };
}

// ?magnettest=1&cond=B&morning=1&nobrief=1 (ONLINE): how the engine reads free words on a magnet, next to the rules alone.
// Prints one line per phrase. Since 12/06 only words without a cue the rules know go to the model (one call here), plus the
// two loaded Sam magnets (two calls); ?magnettest=words skips those two.
export async function modelTest(S, A) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(300);
  while (S().w.t < 10 * 60 + 2) window.__mb.advance(0.05);
  const find = f => S().mem.entries.find(f);
  const water = find(e => e.verb === 'water'), trash = find(e => e.kind === 'order' && e.obj === 'trash'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry');
  const cases = [
    ['loc:keys', 'ask Sam', 'ask_other'], ['loc:keys', 'Sam keeps moving these', 'moves_often'], [laundry.id, 'Sam will handle it', 'other_does'],
    [water.id, 'check with Sam first', 'ask_other'], ['loc:mug', 'good until half past ten', 'hold_until'], ['loc:laptop', 'have a look at 10:40', 'check_at'],
    [trash.id, 'no later than 10:25', 'by'], [laundry.id, 'not before 10:50', 'at'], ['loc:glasses', 'probably in the bedroom', 'room_now'],
    [trash.id, 'try the kitchen first', 'look_first'],
  ];
  const out = [];
  let m = 0, r = 0;
  for (const [id, text, want] of cases) {
    const got = await A.magnetReadings(id, { kind: 'words', value: text });
    const e = find(x => x.id === id), rules = options(S(), e, normContent({ kind: 'words', value: text }, S().w.t));
    const mk = got.ok ? got.readings[0].key : 'none', rk = rules.ok ? rules.keys[0] : 'none';
    m += mk === want; r += rk === want;
    out.push(`${mk === want ? 'PASS' : 'FAIL'} engine ${mk} (${got.by || '-'}; ${got.ok ? got.readings.map(x => x.key).join(' > ') : got.reason}) | ${rk === want ? 'PASS' : 'FAIL'} rules ${rk} | "${text}" on ${id} -> ${want}`);
  }
  if (new URLSearchParams(location.search).get('magnettest') !== 'words') {
    const lo = await A.magnetReadings(water.id, { kind: 'person', value: 'Sam' }), lr = await A.magnetReadings(laundry.id, { kind: 'person', value: 'Sam' });
    out.push(`loaded Sam on Sam's "water the plants": ${lo.by} ${lo.readings.map(x => x.key).join(' > ')}; on your laundry: ${lr.by} ${lr.readings.map(x => x.key).join(' > ')}`);
  }
  out.unshift(`engine ${m}/${cases.length}, rules alone ${r}/${cases.length}`);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}
