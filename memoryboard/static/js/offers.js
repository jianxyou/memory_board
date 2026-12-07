// 12/07 (deepen_1207/SPEC.md, Part T2, stage 3): the robot offers a magnet. The AI suggests, the person decides.
// Two rules, computed by the robot (no model):
//   S1 (context: what the robot saw): it found a thing away from where its where line said, or did not find it there, and the
//      line has no magnet: it offers "ask Sam": "It was moved since I looked. Ask Sam next time?"
//   S2 (usage: what the person did twice): the person fixed the same where line twice this morning (moved the thing's magnet
//      on the sketch, wrote a new place for it, went back to an old place, or answered a note about it): it offers "ask me
//      first": "You fixed this line twice. Ask you before I act on it?"
// The offer is a dashed magnet at the end of its line with one short line of reason (board.js drawOffer). A tap or Enter
// accepts it: the magnet sticks on that line (one undo step, magnets.js stickSentence) and is lit in the tray. The eraser, or
// ten simulated minutes, takes it away. One offer at a time. A line is offered the same magnet at most once a morning (after
// it was erased, timed out, refused or accepted). An offer changes nothing on the board until it is accepted; it moves
// nothing. Off under study=1, in condition A, with ?look=classic and with ?suggest=0 (main.js decides: ctx.on).
// Logged: magnet_suggested, magnet_suggestion_accepted, magnet_suggestion_gone (each with the rule, the line and why).
//
// initOffers(ctx) -> {saw(ev), fixed(id, how), tick(), accept(via), gone(why), current(), on()}
//   ctx: {S, ev, preview(id, m) -> {ok}, stick(id, m, via) -> {ok}, on() -> bool}
import { OBJECTS } from './world.js';
import { get } from './memory.js';
import { faceOf } from './magnets.js';

export const OFFER_MINUTES = 10;
export const OFFERS = {
  S1: { m: { verb: 'ask', value: 'Sam' }, reason: 'It was moved since I looked. Ask Sam next time?', trigger: 'context' },
  S2: { m: { verb: 'ask', value: 'me' }, reason: 'You fixed this line twice. Ask you before I act on it?', trigger: 'usage' },
};
const hasMagnet = e => !!e && (!!e.pinned || (e.words || []).length > 0);

export function initOffers(ctx) {
  const st = () => { const S = ctx.S(); if (!S.offerSeen) S.offerSeen = {}; if (!S.fixes) S.fixes = {}; return S; };
  const keyOf = (id, m) => id + '|' + faceOf(m);
  const log = (type, o, extra) => ctx.ev(type, Object.assign({ id: o.id, rule: o.rule, trigger: o.trigger, face: o.face, verb: o.m.verb, value: o.m.value, why: o.why }, extra || {}));

  function offer(rule, id, why) {
    const S = st(), R = OFFERS[rule];
    if (!ctx.on() || S.ended || S.offer) return false;            // one at a time
    const e = get(S.mem, id);
    if (!e || e.erased || e.kind !== 'loc' || e.spot === 'robot') return false;
    const k = keyOf(id, R.m);
    if (S.offerSeen[k]) return false;                             // once a morning per line and magnet
    const pv = ctx.preview(id, R.m);
    if (!pv || !pv.ok) return false;                              // only a magnet that would stick there
    S.offer = { id, rule, trigger: R.trigger, m: Object.assign({}, R.m), face: faceOf(R.m), reason: R.reason, why, t: S.w.t, obj: e.obj };
    S.offerSeen[k] = 'shown';
    log('magnet_suggested', S.offer, { reason: R.reason, say: pv.say || pv.text || '' });
    return true;
  }
  function gone(why) {
    const S = st(), o = S.offer; if (!o) return false;
    S.offer = null; S.offerSeen[keyOf(o.id, o.m)] = why;
    log('magnet_suggestion_gone', o, { gone: why, after: Math.round((S.w.t - o.t) * 100) / 100 });
    return true;
  }
  return {
    on: () => ctx.on(),
    current: () => { const S = ctx.S(); return S && S.offer && ctx.on() ? Object.assign({}, S.offer) : null; },
    // a robot event (agent.js 'saw'): S1 when the thing was not where its line said
    saw(ev) {
      if (ev.what !== 'moved' && ev.what !== 'missing') return false;
      const S = st(), id = 'loc:' + ev.obj, e = get(S.mem, id), t = S.w.t;
      if (!e || hasMagnet(e) || !OBJECTS[ev.obj]) return false;
      // the line said a place, and the robot has just found the thing elsewhere or not there (observe() traced it now): not a
      // line that was rubbed out, and not the thing found again after it was missing (that miss was the moment to offer)
      if (!(e.prev && e.prev.by === 'robot' && e.prev.spot && Math.abs(e.prev.t - t) < 0.01)) return false;
      // and the place on the line was the robot's own sighting (so "It was moved since I looked" is true): a place you wrote or
      // moved on the board that turns out wrong is not Sam's doing (the source before this look, kept by tick())
      if ((S.locSrc || {})[id] !== 'robot') return false;
      return offer('S1', id, ev.what === 'missing' ? 'not where its line said' : 'seen elsewhere than its line said');
    },
    // the person fixed a where line (main.js): S2 after the second fix this morning
    fixed(id, how) {
      const S = st(), e = get(S.mem, id); if (!e || e.kind !== 'loc') return false;
      const f = S.fixes[id] = S.fixes[id] || [];
      f.push({ how, t: Math.round(S.w.t * 100) / 100 });
      if (f.length < 2) return false;
      return offer('S2', id, 'fixed twice: ' + f.slice(-2).map(x => x.how).join(', then '));
    },
    // once a tick: ten simulated minutes, or the line no longer takes it (rubbed out, or it has that magnet now)
    tick() {
      const S = ctx.S(); if (!S) return;
      S.locSrc = {}; for (const x of S.mem.entries) if (x.kind === 'loc' && !x.erased) S.locSrc[x.id] = x.source;      // (for saw(): who put the place on each line)
      if (!S.offer) return;
      if (!ctx.on()) { gone('off'); return; }
      const o = S.offer, e = get(S.mem, o.id);
      if (S.w.t - o.t >= OFFER_MINUTES) gone('ten minutes');
      else if (!e || e.erased) gone('line rubbed out');
      else if ((e.words || []).some(w => w.verb === o.m.verb && String(w.value) === String(o.m.value))) gone('on the line already');      // (stuck by hand meanwhile)
    },
    accept(via = 'tap') {
      const S = st(), o = S.offer; if (!o) return { ok: false };
      const r = ctx.stick(o.id, o.m, 'offer');
      if (!r || !r.ok) { gone('refused'); return { ok: false, reason: r && r.reason }; }
      S.offer = null; S.offerSeen[keyOf(o.id, o.m)] = 'accepted';
      log('magnet_suggestion_accepted', o, { via, after: Math.round((S.w.t - o.t) * 100) / 100 });
      return { ok: true, m: o.m, id: o.id, rule: o.rule };
    },
    gone,
  };
}
