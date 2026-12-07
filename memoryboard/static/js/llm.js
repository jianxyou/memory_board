// Language-model calls (through server.py, which holds the key) and the interaction log.
// Every call has a rule-based fallback, so the board keeps working when the model is slow or offline.
import { OBJECTS, SPOTS, ROOM_IDS, ROOMS, fmt } from './world.js';

export const session = { id: '', cond: 'C', events: [], off: false };
export function setLogging(on) { session.off = !on; }     // off for the simulated-user runs: no log files
export function newSession(cond) {
  const d = new Date();
  session.id = cond + '-' + d.toISOString().slice(0, 19).replace(/[-:T]/g, '') + '-' + Math.random().toString(36).slice(2, 6);
  session.cond = cond; session.events = [];
}
export function log(type, data = {}) {
  if (session.off) return;
  session.events.push(Object.assign({ type, cond: session.cond, sim: data.sim ?? null, real: session.clock ? session.clock() : performance.now() / 1000 }, data));
}
export async function flush() {
  if (!session.events.length || !session.id) return;
  const events = session.events.splice(0);
  try { await fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: session.id, events }) }); }
  catch (e) { session.events.unshift(...events); }
}
setInterval(flush, 2000);
addEventListener('beforeunload', flush);

export const stats = { calls: 0, fails: 0, cost: 0 };
async function ask(prompt, system, maxTokens = 300, timeoutMs = 7000, image = null) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch('/api/llm', { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ prompt, system, max_tokens: maxTokens, json: true }, image ? { image } : {})) });
    const d = await r.json();
    stats.calls++; stats.cost = d.cost || stats.cost;
    if (!d.text) { stats.fails++; return null; }
    const m = d.text.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) { stats.fails++; return null; }
  finally { clearTimeout(timer); }
}

const spotList = () => Object.entries(SPOTS).map(([k, s]) => `${k} (${s.label}, ${ROOMS[s.room].label})`).join('; ');
const objList = () => Object.entries(OBJECTS).map(([k, o]) => `${k} (${o.label})`).join('; ');

// ---------------------------------------------------------------- what you write with the marker
const WRITE_SYS = `You turn a note written on a household whiteboard into JSON for a home robot.
Objects: ${objList()}. Places: ${spotList()}.
The note is either a task or a statement about where a thing is.
Task: {"type":"order","verb":"bring"|"water"|"look","obj":<object id or null>,"to":<place id>,"due":"H:MM" or null,"text":<short task in the user's words>}
  bring = carry obj to the place; water = water the plants (to = living.plants); look = go and look at a room (to = any place in it).
  "out" or "outside" (trash out, take it out) means the front door (entrance.door). Use only the objects listed; a thing not in the list means {"type":"none"}.
Location: {"type":"location","obj":<object id>,"spot":<place id>}
If the note is neither, answer {"type":"none"}. Answer with JSON only.`;

export function parseTime(s, now) {
  const m = s.match(/(\d{1,2})[:h.](\d{2})/) || s.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (!m) { const k = s.match(/in (\d+) ?min/); return k ? now + +k[1] : null; }
  let h = +m[1], mm = m[2] && /^\d+$/.test(m[2]) ? +m[2] : 0;
  if (/pm/i.test(m[2] || '') && h < 12) h += 12;
  if (h < 7) h += 12;
  return h * 60 + mm;
}
// the model may only name a thing that the words name (it once turned "my wallet" into the keys)
const SYN = { keys: /\bkeys?\b/, mug: /\bmug|cup\b/, laptop: /\blaptop|computer\b/, remote: /\bremote\b/, glasses: /\bglasses|specs\b/,
              laundry: /\blaundry|washing|clothes\b/, trash: /\btrash|garbage|rubbish|bin bag|bag\b/ };
export const mentions = (text, obj) => !obj || (SYN[obj] ? SYN[obj].test(text.toLowerCase()) : text.toLowerCase().includes(obj));
function findObj(s) {
  s = s.toLowerCase();
  for (const [k, o] of Object.entries(OBJECTS)) if (s.includes(k) || s.includes(o.label)) return k;
  if (/\btrash|garbage|rubbish/.test(s)) return 'trash';
  if (/\bkey/.test(s)) return 'keys';
  return null;
}
function findSpot(s, preferRoomOnly = false) {
  s = s.toLowerCase();
  let best = null;
  for (const [k, sp] of Object.entries(SPOTS)) if (s.includes(sp.label) || s.includes(k.split('.')[1])) best = best || k;
  if (best) return best;
  if (/\bdoor|leave|leaving|out\b/.test(s)) return 'entrance.door';
  if (/dryer/.test(s)) return 'laundry.dryer';
  for (const id of ROOM_IDS) if (s.includes(id) || s.includes(ROOMS[id].label.toLowerCase()))
    return Object.keys(SPOTS).find(k => SPOTS[k].room === id);
  return null;
}
export function parseWriteRules(text, now) {
  const s = text.toLowerCase(), obj = findObj(s), spot = findSpot(s), due = parseTime(s, now);
  if (/water/.test(s) && /plant/.test(s)) return { type: 'order', verb: 'water', obj: null, to: 'living.plants', due, text };
  if (/\b(look|check)\b/.test(s) && spot) return { type: 'order', verb: 'look', obj: null, to: spot, due: due ?? now, text };
  if (obj && /\b(is|are|r|s)\b|\bon the\b|\bin the\b|\bin\b/.test(s) && !/\b(bring|take|put|move|carry|by|to)\b/.test(s) && spot)
    return { type: 'location', obj, spot };
  if (obj && spot) return { type: 'order', verb: 'bring', obj, to: spot, due, text };
  return { type: 'none' };
}
export async function parseWrite(text, now) {
  const got = await ask(`Now it is ${fmt(now)}. The note: "${text}"`, WRITE_SYS, 160);
  if (got && got.obj && !mentions(text, got.obj)) return Object.assign(parseWriteRules(text, now), { by: 'rules', modelSaid: got.obj });
  if (got && got.type && (got.type === 'none' || got.type === 'location' ? (got.type === 'none' || (OBJECTS[got.obj] && SPOTS[got.spot])) :
      (SPOTS[got.to] && (!got.obj || OBJECTS[got.obj])))) {
    if (got.type === 'order') got.due = got.due ? parseTime(String(got.due), now) : null;
    if (got.type === 'order' && !got.text) got.text = text;
    return Object.assign(got, { by: 'model' });
  }
  return Object.assign(parseWriteRules(text, now), { by: 'rules' });
}

// ---------------------------------------------------------------- handwriting (12/02): marker ink on the board, read by the model
// One call reads the strokes (a PNG) and interprets them, so the person waits once. The reading is checked as a typed
// note would be; the alternative readings are interpreted by the rules (no extra call) and offered as one-tap corrections.
const INK_SYS = `You read a short note handwritten with a marker on a household whiteboard (the image; it was often written with a
mouse or a finger, so the letters are rough), and turn it into JSON for a home robot.
Objects: ${objList()}. Places: ${spotList()}.
First write down what is written, word for word, as "read" (keep times like 10:20 as written; an arrow means "to").
Give up to two other plausible readings of the same strokes as "alts" (different words, not paraphrases), or [].
Then interpret "read" as a task or as where a thing is:
Task: {"type":"order","verb":"bring"|"water"|"look","obj":<object id or null>,"to":<place id>,"due":"H:MM" or null}
  bring = carry obj to the place; water = water the plants (to = living.plants); look = go and look at a room.
  "out" or "door" means the front door (entrance.door). Use only the objects listed.
Location: {"type":"location","obj":<object id>,"spot":<place id>}
Neither: {"type":"none"}
A note with a time in it is a task. A note that cancels or negates something ("cancel ...", "no need to ...", "don't ...", "skip ...")
is neither: answer {"type":"none"} (on this board a task is cancelled by crossing out its line). A word with a line drawn
through it is crossed out: leave it out of "read" and of the meaning.
Answer with JSON only: {"read": "...", "alts": [...], "type": ..., and the fields of that type}`;
export const BY_RE = /\bby\b|before|latest/i;      // "by 10:20": may be done early (the same test as for typed notes)
export const NEGATION_RE = /\b(cancel|no need|don'?t|do not|skip|never mind|not needed)\b/i;   // a written cancel is not a task (cross the line out)
export async function readHandwriting(png, now) {
  const got = await ask(`Now it is ${fmt(now)}. Read the handwriting in the image.`, INK_SYS, 200, 12000, png);
  if (!got || typeof got.read !== 'string' || !got.read.trim()) return null;
  const read = got.read.trim().slice(0, 80);
  const alts = (Array.isArray(got.alts) ? got.alts : []).map(a => String(a).trim()).filter(a => a && a.toLowerCase() !== read.toLowerCase()).slice(0, 2);
  let parsed;
  const okModel = got.type === 'none' || (got.type === 'location' && OBJECTS[got.obj] && SPOTS[got.spot] && mentions(read, got.obj)) ||
                  (got.type === 'order' && SPOTS[got.to] && (!got.obj || (OBJECTS[got.obj] && mentions(read, got.obj))));
  if (okModel && got.type !== 'none') {
    parsed = { type: got.type, by: 'model' };
    if (got.type === 'order') Object.assign(parsed, { verb: ['bring', 'water', 'look'].includes(got.verb) ? got.verb : 'bring', obj: got.obj || null, to: got.to, due: got.due ? parseTime(String(got.due), now) : null, text: read, byTime: BY_RE.test(read) });
    else if (/\d{1,2}[:h.]\d{2}/.test(read) && !/\b(is|are)\b/i.test(read))   // 12/03: "laundry in dryer 10:50" has a time, so it is a task
      Object.assign(parsed, { type: 'order', verb: 'bring', obj: got.obj, to: got.spot, due: parseTime(read, now), text: read, byTime: BY_RE.test(read) });
    else Object.assign(parsed, { obj: got.obj, spot: got.spot });
  } else if (got.type === 'none') parsed = { type: 'none', by: 'model' };     // 12/03: the model's "neither" stands (the rules
  // used to take over and turned "no need to water plants" into a watering task; the ink now stays, with what was read)
  else parsed = NEGATION_RE.test(read) ? { type: 'none', by: 'rules' } : Object.assign(parseWriteRules(read, now), { by: 'rules', byTime: BY_RE.test(read) });
  if (parsed.type === 'order' && NEGATION_RE.test(read)) parsed = { type: 'none', by: parsed.by, negated: true };   // never add a task the note cancels
  return { read, alts, parsed };
}

// ---------------------------------------------------------------- the robot's sticky note: a question with its own controls
const STICKY_SYS = `You are a home robot. A line in your memory has become doubtful and you will put a sticky note on it for the person you work for.
Write ONE short question (at most 12 words, plain and friendly) that names the doubt, and choose the control that lets the person answer with one tap:
 "room":  the person picks where the thing is. The question must ask where the thing is now (e.g. "Are the keys still on the kitchen table?" or "Where is the laptop now?").
          options = room ids to offer, most likely first, from: ${ROOM_IDS.join(', ')}
 "yesno": options = 2 or 3 buttons, each {"label": <2-4 words>, "means": "keep"|"cancel"|"ask"}; there must be one "keep" and one "cancel"
          (keep = do it as planned, cancel = do not do it, ask = ask the person who gave the task)
 "time":  the person picks a new time. options = 3 or 4 times "H:MM" after now
Answer with JSON only: {"question": "...", "control": "room"|"yesno"|"time", "options": [...]}`;

const MEANS = ['keep', 'cancel', 'ask'];
export function stickyRules(ctx) {
  if (ctx.kind === 'loc') {
    const rooms = ROOM_IDS.filter(r => !(ctx.notRooms || []).includes(r));
    const be = ctx.plural ? 'are' : 'is';
    return { question: ctx.missing ? `Where ${be} the ${ctx.label} now?` : `${be[0].toUpperCase() + be.slice(1)} the ${ctx.label} still on the ${ctx.spotLabel}?`,
             control: 'room', options: (ctx.missing ? rooms : [ctx.room, ...rooms.filter(r => r !== ctx.room)]).concat(["don't know"]) };
  }
  if (ctx.source === 'other') return { question: `${ctx.who} asked for "${ctx.text}" at ${ctx.told}. Still wanted?`, control: 'yesno',
                                       options: [{ label: 'still on', means: 'keep' }, { label: 'skip it', means: 'cancel' }] };
  return { question: `Still "${ctx.text}" at ${ctx.when}?`, control: 'yesno', options: [{ label: 'yes', means: 'keep' }, { label: 'skip it', means: 'cancel' }] };
}
export async function stickyFor(ctx) {
  const facts = ctx.kind === 'loc'
    ? `I need the ${ctx.label} for "${ctx.task}". ` + (ctx.missing ? `The ${ctx.label} ${ctx.plural ? 'were' : 'was'} not where I thought (${ctx.notLabels}).` : `I last ${ctx.glimpsed ? 'glimpsed' : 'saw'} ${ctx.plural ? 'them' : 'it'} on the ${ctx.spotLabel} (${ROOMS[ctx.room].label}) ${ctx.ago} minutes ago, and ${ctx.plural ? 'they get' : 'it gets'} moved often.`)
    : `"${ctx.text}" is due at ${ctx.when}. ${ctx.source === 'other' ? ctx.who + ' told me this at ' + ctx.told + ', ' + ctx.ago + ' minutes ago, and I have not heard since, so I am not sure it is still wanted.' : 'You wrote it at ' + ctx.told + '.'}`;
  const got = await ask(facts, STICKY_SYS, 160);
  const rules = Object.assign(stickyRules(ctx), { by: 'rules' });
  if (!got || !got.question || !Array.isArray(got.options)) return rules;
  if (ctx.kind === 'loc') {
    if (got.control !== 'room') return rules;
    const opts = got.options.map(o => String(o.label || o).toLowerCase().replace('living room', 'living')).filter(o => ROOM_IDS.includes(o));
    const rooms = [...new Set(opts.concat(ROOM_IDS))].filter(r => !(ctx.notRooms || []).includes(r)).slice(0, 5);
    return { question: got.question, control: 'room', options: rooms.concat(["don't know"]), by: 'model' };
  }
  if (got.control === 'yesno') {
    const opts = got.options.filter(o => o && o.label && MEANS.includes(o.means)).slice(0, 3);
    if (!opts.some(o => o.means === 'keep') || !opts.some(o => o.means === 'cancel')) return rules;
    return { question: got.question, control: 'yesno', options: opts, by: 'model' };
  }
  if (got.control === 'time') {
    const opts = got.options.map(String).filter(o => /^\d{1,2}:\d{2}$/.test(o)).slice(0, 4);
    if (opts.length < 2) return rules;
    return { question: got.question, control: 'time', options: opts.concat([{ label: 'skip it', means: 'cancel' }]), by: 'model' };
  }
  return rules;
}

// ---------------------------------------------------------------- the chat condition: what you type changes the memory
const CHAT_SYS = `You read a message a person sends to their home robot and turn it into changes to the robot's memory.
Objects: ${objList()}. Places: ${spotList()}.
Possible changes (a list, often just one):
 {"op":"cancel","id":<task id>}                      the task should not be done
 {"op":"reschedule","id":<task id>,"due":"H:MM"}
 {"op":"location","obj":<object id>,"spot":<place id>} the thing is there
 {"op":"confirm","id":<task id or "loc:<object id>">}  yes, still true
 {"op":"order","verb":"bring"|"water"|"look","obj":<object id or null>,"to":<place id>,"due":"H:MM" or null,"text":<short task>}
Answer with JSON only: {"changes":[...], "reply": <one short sentence the robot says back>}`;

export function parseChatRules(text, mem, now, lastAsk) {
  const s = text.toLowerCase(), changes = [];
  const tasks = mem.entries.filter(e => e.kind === 'order' && !e.erased && !e.done);
  const taskFor = () => tasks.find(e => (e.obj && s.includes(OBJECTS[e.obj].label.split(' ')[0])) || (e.verb === 'water' && /plant|water/.test(s)));
  if (/\b(cancel|skip|forget|don't|do not|no need|already|never mind)\b/.test(s)) { const e = taskFor() || (lastAsk && mem.entries.find(x => x.id === lastAsk)); if (e && e.kind === 'order') changes.push({ op: 'cancel', id: e.id }); }
  else if (/\b(instead|later|move|change|wait|until|at \d)/.test(s) && taskFor() && parseTime(s, now)) changes.push({ op: 'reschedule', id: taskFor().id, due: fmt(parseTime(s, now)) });
  else {
    const w = parseWriteRules(text, now), spot = findSpot(s);
    if (w.type === 'location') changes.push({ op: 'location', obj: w.obj, spot: w.spot });
    else if (!findObj(s) && spot && lastAsk && lastAsk.startsWith('loc:')) changes.push({ op: 'location', obj: lastAsk.slice(4), spot });   // "no, on the nightstand"
    else if (w.type === 'order') changes.push(Object.assign({ op: 'order' }, w, { due: w.due ? fmt(w.due) : null }));
    else if (/\b(yes|yeah|still|right|correct)\b/.test(s) && lastAsk) changes.push({ op: 'confirm', id: lastAsk });
  }
  return { changes, reply: changes.length ? 'OK, noted.' : 'Sorry, I did not get that.' };
}
export async function parseChat(text, mem, now, lastAsk, summaryText) {
  const got = await ask(`Now it is ${fmt(now)}.${lastAsk ? ' Your last question was about ' + lastAsk + '.' : ''}\nThe robot's memory:\n${summaryText}\n\nThe person writes: "${text}"`, CHAT_SYS, 260);
  if (got && Array.isArray(got.changes)) {
    got.changes = got.changes.filter(c => !(c.op === 'order' || c.op === 'location') || mentions(text, c.obj) || (c.op === 'location' && lastAsk === 'loc:' + c.obj));
    for (const c of got.changes) if (c.id != null && /^\d+$/.test(String(c.id))) c.id = 'ord:' + c.id;   // "1" for "ord:1"
    return Object.assign(got, { by: 'model' });
  }
  return Object.assign(parseChatRules(text, mem, now, lastAsk), { by: 'rules' });
}

// ---------------------------------------------------------------- words on a magnet
const WORD_SYS = `A person wrote a few words on a magnet and stuck it on one line of a home robot's memory (a task or where a thing is).
Which standing instruction for that line do the words give?
 "ask":   ask me before you act on this line
 "hold":  do not act on this line until I say so
 "fresh": this line is right, do not doubt it
 "none":  none of these
Answer with JSON only: {"effect": "ask"|"hold"|"fresh"|"none"}`;
export function wordRules(text) {
  const s = text.toLowerCase();
  if (/\b(ask|check with me|confirm|tell me)\b/.test(s)) return 'ask';
  if (/\b(wait|hold|not yet|until i|my go|later)\b/.test(s)) return 'hold';
  if (/\b(keep|fresh|trust|sure|correct|right|true)\b/.test(s)) return 'fresh';
  return 'none';
}
export async function wordEffect(text, offline) {
  if (offline) return { effect: wordRules(text), by: 'rules' };
  const got = await ask(`The words on the magnet: "${text}"`, WORD_SYS, 40);
  if (got && ['ask', 'hold', 'fresh', 'none'].includes(got.effect)) return { effect: got.effect, by: 'model' };
  return { effect: wordRules(text), by: 'rules' };
}

// ---------------------------------------------------------------- 12/06: a magnet's readings (magnets.js)
// The model only orders the readings the rules allow on this line, and says what free words on a magnet hold. magnets.js
// checks the answer against the allowed set and drops anything else; on no answer within timeoutMs the rules stand.
const MAGNET_SYS = `You stuck a magnet on one line of your home robot's memory board (a whiteboard); "you" below is always you, the robot's owner. Sam is the other person in the house. The magnet holds words, a person, a room or a time.
On this line the robot can read the magnet only in the ways listed below, each with its key. Choose the readings that fit what you most likely mean, best first; leave out the ones that do not fit.
If the magnet holds words, first say what the words hold, as "content": {"kind":"person","value":<name>} or {"kind":"room","value":<room id>} or {"kind":"time","value":"H:MM"} or {"kind":"words"} (an instruction with no person, room or time in it); then choose keys only from that kind's list.
Answer with JSON only: {"content": {...} (only for words), "order": [<keys, best first>]}`;
export async function magnetModel(facts, timeoutMs = 2500) {
  return ask(facts, MAGNET_SYS, 90, timeoutMs);
}

// ---------------------------------------------------------------- 12/07 (stage 3, T1): words on the paper slip
// Only when online, and only for words the rules cannot read. The model chooses one sentence of the fixed set; the caller
// (board.js, through magnets.js validSentence) drops any answer that is not one of them. It never adds a verb.
const SLIP_SYS = `A person typed a few words to make a magnet for their home robot's memory board. A magnet is exactly one sentence from this fixed list (verb, value: the sentence):
 keep, null: "keep" (trust this line)
 keep, "H:MM": "keep until H:MM"
 ask, "me": "ask me first"
 ask, "Sam": "ask Sam"
 does, "Sam" or "me": "Sam does it" / "I do it" (someone else does the task)
 moves, "Sam" or "me": "Sam moves it often"
 wait, null: "wait for me" (do not start until I say so)
 look, <room>: "look in the <room> first"
 room_now, <room>: "in the <room> now"
 check, "H:MM": "check at H:MM" (go and look then)
 by, "H:MM": "by H:MM"
 at, "H:MM": "at H:MM" (not before)
Rooms: ${ROOM_IDS.join(', ')}. Sam is the only other person. Choose the one sentence the words mean. If none fits, answer {"verb":"none"}. Never use another verb.
Answer with JSON only: {"verb": <verb>, "value": <value or null>}`;
export async function slipModel(text, timeoutMs = 3000) {
  return ask('The words: "' + String(text).slice(0, 60) + '"', SLIP_SYS, 40, timeoutMs);
}
