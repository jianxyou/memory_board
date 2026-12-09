// 12/07 (deepen_1207/SPEC.md, Part U2; agent stage 1): the "Robot now" line in the house panel. One or two short sentences:
// what the robot is doing and which line of the board it relies on. The robot speaks about what it believes (its memory, what
// it saw, what you changed on the board), never about where things really are. Worked out from the robot's state every frame.
// Returns {text, state, task, line}: state is one of bring, carry, wait, search, reroute, putback, chore, idle, hold, answer,
// end; task is the id of the to-do it is on (null if none); line is the id of the where line it relies on (null if none).
// Pointing at the robot (in the house or its magnet on the sketch) lights `task` and `line` on the board (board.js).
// Off under study=1, and in condition A (no board); main.js decides.
import { SPOTS, OBJECTS, ROOMS, fmt, isAre } from './world.js';
import { get, locOf, conf, ASK_BELOW, roomOnly, hasWord, magValue, wordOf } from './memory.js';
import { faceOf, sentenceOf, lineName } from './magnets.js';     // 12/07 (M5): the line names your magnet by its words

const lab = o => OBJECTS[o] ? OBJECTS[o].label : String(o);
const it = o => OBJECTS[o] && OBJECTS[o].plural ? 'them' : 'it';
const on = sp => 'the ' + (SPOTS[sp] ? SPOTS[sp].label : sp);
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const when = e => e.asap ? 'now' : e.due == null ? '' : (e.by ? 'by ' : '') + fmt(e.due);
const RECENT = 2;                                  // simulated minutes for which a change on the board is named first

// why the robot stopped a to-do (agent.js abandon), in plain words: who did what on the board
function stopped(ab) {
  const q = '"' + ab.text + '"';
  if (ab.why === 'crossed out') return 'You crossed out ' + q + '.';
  if (ab.why === 'done already') return 'You ticked ' + q + ' as done.';
  if (ab.why === 'erased') return 'You rubbed out ' + q + '.';
  if (ab.why === 'you do it') return 'You do ' + q + ' yourself.';         // 12/07: the "I do it" magnet
  const m = /^(.*) does it$/.exec(ab.why || '');
  if (m) return cap(m[1]) + ' does ' + q + '.';
  return 'Stopped ' + q + '.';
}

// 12/07 (deepen_1207/SPEC.md, M5): for about two simulated minutes after the robot acted on one of your magnets (magnets.js
// acted: S.magActed), the line names that magnet first: 'Your magnet "ask Sam": asking Sam where the mug is.'
export function robotNow(S) {
  const r = named(S, robotNow0(S));
  // 12/07 (stage 3, SPEC T2): for about two simulated minutes after the robot offers a magnet, the line says so once:
  // 'I can ask Sam next time: tap the dashed magnet on the mug's line.'
  const of = S && S.offer, t = S && S.w.t;
  if (r && of && !S.ended && t >= of.t && t - of.t <= RECENT) {
    const ln = lineName(get(S.mem, of.id) || { kind: 'loc', obj: of.obj });
    r.text += ' ' + (of.m.value === 'me' ? 'I can ask you before I act on ' + ln + ': tap the dashed magnet.' : 'I can ask ' + of.m.value + ' next time: tap the dashed magnet on ' + ln + '.');
    r.offer = { id: of.id, rule: of.rule };
  }
  return r;
}
function named(S, r) {
  const ma = S && S.magActed, t = S && S.w.t;
  if (!r || !ma || S.ended || t - ma.t > RECENT || t < ma.t) return r;
  // a sentence that already speaks of "your magnet" (wait for me, look in a room first) gets its name; else it goes first
  if (/your magnet "/i.test(r.text)) return r;
  if (/your magnet/i.test(r.text)) r.text = r.text.replace(/([Yy]our magnet)/, '$1 "' + ma.face + '"');
  else {
    // 12/07 (stage 3, U3): it starts with what the robot does, then names the magnet: 'Asking Sam where the mug is: your magnet
    // "ask Sam" says so.' An answer: 'Sam answered "It is on the bed" (your magnet "ask Sam").'
    const first = (r.text.match(/^.*?[.?!](\s|$)/) || [r.text])[0].trim(), what = cap(ma.what), ans = / answered "/.test(ma.what);
    // (Stage E) after an answer the robot turns ("Sam said where the laptop is. Going to the nightstand instead."): that first
    // sentence says the answer again, so the line keeps the answer only; the turn is said once the two minutes are over
    const again = ans && / said where the .* (is|are)\.$/.test(first);
    r.text = (ans ? what + ' (your magnet "' + ma.face + '").' : what + ': your magnet "' + ma.face + '" says so.') + (first && !again ? ' ' + first : '');
  }
  r.magnet = { id: ma.id, key: ma.key };
  return r;
}
function robotNow0(S) {
  if (!S) return null;
  const a = S.agent, w = S.w, mem = S.mem, t = w.t, ev = S.robotEv || {};
  const recent = (type, m = RECENT) => ev[type] && t - ev[type].t <= m ? ev[type] : null;
  const out = (text, state, task = null, line = null) => ({ text, state, task, line });
  if (S.ended) return out('The morning is over.', 'end');
  if (a.waitFor) {                                 // ?wait=3: it asked and stands still for the answer
    const x = get(mem, a.waitFor.id);
    return out('Waiting for your answer about ' + (x && x.kind === 'loc' ? 'the ' + lab(x.obj) : x ? '"' + x.text + '"' : 'its question') + '.', 'answer', a.task, x && x.kind === 'loc' ? x.id : null);
  }
  if (a.phase === 'putback') {                     // a to-do stopped while it had the thing in hand
    const o = w.robot.carrying, ab = recent('abandon', 10);
    return out((ab ? stopped(ab) + ' ' : '') + 'Putting the ' + lab(o) + ' back on ' + on(a.target) + '.', 'putback', null, o ? 'loc:' + o : null);
  }
  const e = a.task ? get(mem, a.task) : null;
  if (e) return taskNow(S, e, recent, out);
  // no to-do in hand: say first what you just changed, then what it does meanwhile
  const first = [];
  const ab = recent('abandon'), pp = recent('postpone', 3), hd = recent('hold', 3);
  if (ab) first.push(stopped(ab));
  if (pp) first.push('You moved "' + pp.text + '" to ' + fmt(pp.due) + '. Leaving it until then.');
  if (hd) first.push('Waiting for your tap on "' + hd.text + '": your magnet "wait for me" says so.');      // (stage 3, U3: what it does first)
  const open = mem.entries.filter(x => x.kind === 'order' && !x.erased && !x.done && !x.cancelled && !x.failed && x.due != null);
  const samQ = open.find(x => a.otherOpen && a.otherOpen[x.id]);
  // 12/09 (?nosam=1, agent.js park): a to-do put aside because its thing was not where the board said
  const pk = open.find(x => a.parked && a.parked.has(x.id) && x.verb === 'bring' && x.obj && locOf(mem, x.obj) && (!locOf(mem, x.obj).spot || locOf(mem, x.obj).erased));
  if (pk && !first.length) { const l = locOf(mem, pk.obj), p = l.prev && l.prev.spot && l.prev.by === 'robot' ? l.prev.spot : null;
    first.push((p ? 'The ' + lab(pk.obj) + ' ' + (OBJECTS[pk.obj].plural ? 'were' : 'was') + ' not on ' + on(p) + '.' : 'The board does not say where the ' + lab(pk.obj) + ' ' + isAre(pk.obj) + '.') + ' I left you a note and went on with other things.'); }
  if (samQ && !first.length) first.push('Asked ' + (a.otherOpen[samQ.id].who || 'Sam') + ' about "' + samQ.text + '". Waiting for the answer.');
  const chore = a.idleSpot ? (a.idle || []).filter(c => c[0] <= t && c[1] === a.idleSpot).pop() : null;
  const doing = chore ? cap(chore[2]) + '.' : '';
  if (first.length) return out(first.slice(0, 2).join(' ') + (doing && first.length < 2 ? ' ' + doing : ''), hd ? 'hold' : chore ? 'chore' : 'idle');
  // a to-do held by "wait for me" is not done until you tap it (agent.js pending): say so when it is the next one, or near
  const byDue = (p, q) => p.due - q.due;
  const held = open.filter(x => hasWord(x, 'hold') && !x.released).sort(byDue)[0];
  const next = open.filter(x => !(hasWord(x, 'hold') && !x.released) && !hasWord(x, 'other_does')).sort(byDue)[0];
  if (held && (!next || held.due <= next.due || held.due - t < 15))
    return out('Waiting for your tap on "' + held.text + '" before doing it.' + (doing ? ' ' + doing.replace(/\.$/, '') + ' meanwhile.' : ''), 'hold', held.id, held.obj ? 'loc:' + held.obj : null);
  const nx = next ? ' Next: ' + next.text + ', ' + when(next) + '.' : '';
  return out((chore ? 'Nothing is due yet. ' + doing : 'Nothing is due.') + nx, chore ? 'chore' : 'idle');
}

function taskNow(S, e, recent, out) {
  const a = S.agent, w = S.w, mem = S.mem, t = w.t;
  if (e.verb === 'bring' && e.obj) {
    const o = e.obj, l = locOf(mem, o), lid = l ? l.id : null, be = isAre(o);
    const head = 'Bringing the ' + lab(o) + ' to ' + on(e.to) + ' (' + when(e) + ').';
    if (w.robot.carrying === o) {
      if (a.waiting) return out('Waiting at ' + on(e.to) + ' until ' + fmt(e.due) + ', with the ' + lab(o) + '.', 'wait', e.id, lid);
      return out(head + ' Carrying ' + it(o) + ' there.', 'carry', e.id, lid);
    }
    const tg = String(a.target || '');
    if (tg.startsWith('search:')) {
      const room = magValue(e, 'look_first'), sp = tg.slice(7);
      if (room && !a.firstDone && SPOTS[sp] && SPOTS[sp].room === room)
        return out(head + ' Looking in the ' + ROOMS[room].label.toLowerCase() + ' first: your magnet "' + faceOf(sentenceOf(wordOf(e, 'look_first'))) + '" says so.', 'search', e.id, lid);
      // 12/07 (stage 2): the board has just been told where it is (Sam's answer, or yours); the robot turns that way next tick
      if (l && l.spot && l.spot !== 'robot' && !l.erased) return out('The board now says the ' + lab(o) + ' ' + be + ' on ' + on(l.spot) + '.', 'search', e.id, lid);
      let why = 'The board does not say where the ' + lab(o) + ' ' + be + '.';
      if (l && l.erased) why = 'The board no longer says where the ' + lab(o) + ' ' + be + ' (rubbed out).';
      else if (l && !l.spot && l.prev && l.prev.spot && l.prev.by === 'robot') why = 'The ' + lab(o) + ' ' + (OBJECTS[o].plural ? 'were' : 'was') + ' not on ' + on(l.prev.spot) + '.';
      else if (l && !l.spot && l.prev && l.prev.spot && l.prev.by === 'you') why = 'You crossed out where the ' + lab(o) + ' ' + be + '.';
      return out(why + ' Looking for ' + it(o) + '.', 'search', e.id, lid);
    }
    if (l && l.spot && l.spot !== 'robot' && !l.erased) {
      const rr = recent('reroute');
      if (rr && rr.obj === o && rr.to === l.spot) {
        const why = rr.why === 'you moved it on the board' ? 'You moved the ' + lab(o) + ' on the board.'
                  : rr.why === 'saw it' ? 'Saw the ' + lab(o) + ' on ' + on(rr.to) + '.' : cap(rr.why.replace(/ said where it is$/, '')) + ' said where the ' + lab(o) + ' ' + be + '.';
        return out(why + ' Going to ' + on(l.spot) + ' instead.', 'reroute', e.id, lid);
      }
      const rm = roomOnly(l), faded = conf(l, t) < ASK_BELOW;
      return out(head + ' Going to ' + on(l.spot) + ': the board says the ' + lab(o) + ' ' + be + (rm ? ' in the ' + ROOMS[rm].label.toLowerCase() : ' there') + (faded ? ', though that line has faded.' : '.'), 'bring', e.id, lid);
    }
    return out(head, 'bring', e.id, lid);
  }
  // water the plants, look in a room (a loop), check a thing (a loop round its line, or a time magnet)
  const co = e.checkObj || (e.verb === 'look' && e.obj) || null, lid = co ? 'loc:' + co : null;
  if (a.waiting) return out('Waiting at ' + on(e.to) + ' until ' + fmt(e.due) + '.', 'wait', e.id, lid);
  const acting = a.phase === 'act';
  if (e.verb === 'water') return out(acting ? 'Watering the plants.' : 'Watering the plants (' + when(e) + '). Going to the plants.', 'bring', e.id, null);
  if (co) return out(acting ? 'Looking ' + on(e.to).replace(/^the /, 'at the ') + ' for the ' + lab(co) + '.' : 'Checking the ' + lab(co) + ' (' + when(e) + '). Going to ' + on(e.to) + ': the board says the ' + lab(co) + ' ' + isAre(co) + ' there.', 'bring', e.id, lid);
  const room = SPOTS[e.to] ? ROOMS[SPOTS[e.to].room].label.toLowerCase() : '';
  return out(acting ? 'Looking around the ' + room + '.' : 'Looking in the ' + room + ', as you asked. Going there.', 'bring', e.id, null);
}
