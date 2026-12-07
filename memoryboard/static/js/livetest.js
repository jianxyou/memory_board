// ?livetest=... (12/07, Part L; agent stage 1): the live loop between the board and the robot. Offline: no model call.
//   ?livetest=regress   the scripted mornings, three conditions by three mornings, played three ways: by the simulated ideal
//                       user (simuser.js, the batch=ideal settings), by nobody (no fix on the board, no note answered) and by
//                       the demo autopilot (main.js). One line per morning with its four outcomes. Used before and after the
//                       scheduling fix of L2 (deepen_1207/CHANGELOG_system.md, Stage 1).
//   ?livetest=trace     (with cond=B|C&morning=0) each board action of L1 done while the robot is in the middle of a to-do,
//                       through the same actions the interface calls (window.__actions); one row per case: what the robot was
//                       doing, what it did next, after how many simulated minutes (deepen_1207/live_table.md).
//   ?livetest=now       (with cond=A|B|C&morning=0, and study=1) Part U: the board's caption (U1), the "Robot now" line in its
//                       states, the to-do in progress marked on the board, and pointing at the robot (U2). PASS/FAIL checks;
//                       in run_tests.sh (now-B, now-C, now-A, now-study).
// The trace and the regression are not in run_tests.sh: their results are tables, not checks.
import { runOne } from './simuser.js';
import { setLogging, session } from './llm.js';
import { fmt, SPOTS, OBJECTS, ROOMS } from './world.js';
import { doubtful } from './memory.js';
import { AGENT } from './agent.js';

const QS = new URLSearchParams(location.search);
const wait = ms => new Promise(r => setTimeout(r, ms));
const result = (out, name) => { const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res); document.title = name + ' done'; };

export async function livetest(S) {
  setLogging(false);                             // no log files from these runs
  await wait(300);
  if (QS.get('livetest') === 'pose') return pose(S);
  const out = [];
  try {
    if (QS.get('livetest') === 'regress') regress(S, out);
    else if (QS.get('livetest') === 'events') events(S, out);
    else if (QS.get('livetest') === 'trace') await trace(S, out);
    else if (QS.get('livetest') === 'now') await nowLine(S, out);
  } catch (err) { out.push('FAIL script error: ' + String((err && err.stack) || err).slice(0, 600)); }
  result(out, 'livetest');
}

// ?livetest=events&cond=..&morning=..[&autopilot=1][&swap=0]: one morning to its end, and what the robot did, minute by minute
// (its task starts, waits, pick-ups, put-downs, questions). The events are read from the log in memory and dropped (no file).
function events(S, out) {
  const mb = window.__mb;
  S().autopilot = QS.has('autopilot'); mb.fresh(S().cond, S().morningId);
  const fc = window.__actions.forecast(null, 80);                 // the robot's plan at 9:45 (what the now magnet shows), for comparison
  out.push('plan at ' + fmt(S().w.t) + ': ' + S().mem.entries.filter(e => e.kind === 'order').map(e => e.text + ' ' + (fc.tasks[e.id] && fc.tasks[e.id].done != null ? fmt(fc.tasks[e.id].done) : '-')).join(', '));
  setLogging(true); session.events.length = 0;
  let guard = 0;
  while (!S().ended && guard++ < 4000) mb.advance(0.05);
  const evs = session.events.splice(0); setLogging(false);
  for (const e of evs) {
    if (!/^robot_(task_start|done|failed|wait|picked|placed|abandon|reroute|search)$|^(ask|script|write|strike|reschedule|move_magnet|sticky_answer)$/.test(e.type)) continue;
    const d = Object.assign({}, e); for (const k of ['type', 'cond', 'sim', 'real', 'ctx', 'sticky', 'parsed']) delete d[k];
    out.push(fmt(e.sim) + ' ' + e.type + ' ' + JSON.stringify(d).slice(0, 160));
  }
  out.push('outcomes: ' + JSON.stringify(((window.__result || {}).outcomes || []).map(o => o[1][0])));
}

// ------------------------------------------------------------------ the scripted mornings, before and after a change of the robot
function regress(S, out) {
  const mb = window.__mb;
  const line = (who, cond, m, ok, why) => out.push(`${who.padEnd(9)} ${cond} m${m}  ${ok.reduce((a, b) => a + b, 0)}/4  ` + why.map((w, k) => (ok[k] ? '+' : '-') + w).join(' | '));
  const tally = {};
  for (const [who, cfg] of [['ideal', { strategy: 'proactive', pNotice: 1, latency: 0.2, pAnswer: 1 }], ['nobody', { strategy: 'proactive', pNotice: 0, latency: 4, pAnswer: 0 }]]) {
    for (const cond of ['A', 'B', 'C']) for (const m of [1, 2, 3]) {
      const c = Object.assign({ cond, morning: m, rep: 0 }, cfg);
      const seed = 1000003 * (c.rep + 1) + 7919 * c.morning + Math.round(1000 * c.pNotice) + 17 * c.latency;     // as simuser.run
      const r = runOne(c, seed);
      line(who, cond, m, r.ok, r.why);
      tally[who] = (tally[who] || 0) + r.ok.reduce((a, b) => a + b, 0);
    }
  }
  // the demo autopilot (main.js autopilotPlan): its scripted corrections, and it answers every note about a minute after
  const was = S().autopilot;
  for (const cond of ['A', 'B', 'C']) for (const m of [1, 2, 3]) {
    S().autopilot = true; mb.fresh(cond, m);
    let guard = 0;
    while (!S().ended && guard++ < 4000) mb.advance(0.05);
    const res = (window.__result || {}).outcomes || [];
    line('autopilot', cond, m, res.map(o => o[1][1] ? 1 : 0), res.map(o => o[1][0]));
    tally.autopilot = (tally.autopilot || 0) + res.filter(o => o[1][1]).length;
  }
  S().autopilot = was;
  out.push('mean outcomes of 4: ' + Object.entries(tally).map(([k, v]) => k + ' ' + (v / 9).toFixed(2)).join(', '));
}

// ------------------------------------------------------------------ L1: the live loop. Each board action while the robot is busy
// Free play (morning 0). The to-do in progress is "laptop to the bed" (10:30): the robot sets off for the sofa at about 10:20
// (after the mug), picks the laptop up at about 10:26 and carries it to the bed. "before pick-up": the action at 10:22, on the
// way to the sofa; "after pick-up": at 10:28, carrying it. For each case: what the robot was doing, what it did next and after
// how many simulated minutes (the first reaction, then the next few), and whether that is what the action means (ok).
const H = (h, m) => h * 60 + m;
const lab = o => OBJECTS[o] ? OBJECTS[o].label : o;
const spotL = s => SPOTS[s] ? SPOTS[s].label : s;
function doing(S) {
  const a = S().agent, w = S().w, e = a.task ? S().mem.entries.find(x => x.id === a.task) : null;
  if (a.phase === 'putback') return 'putting the ' + lab(w.robot.carrying) + ' back on the ' + spotL(a.target);
  if (!e) return a.idleSpot ? 'no to-do: idle chore at the ' + spotL(a.idleSpot) : 'no to-do';
  const what = '"' + e.text + '" (' + fmt(e.due) + ')';
  if (e.verb === 'bring' && w.robot.carrying === e.obj) return what + ': carrying the ' + lab(e.obj) + (a.waiting ? ', waiting until ' + fmt(e.due) : ' to the ' + spotL(e.to));
  if (a.target && String(a.target).startsWith('search:')) return what + ': looking for the ' + lab(e.obj) + ' at the ' + spotL(a.target.slice(7));
  return what + ': on the way to the ' + spotL(a.target);
}
function said(e) {                               // one robot event in plain words
  const d = e;
  switch (e.type) {
    case 'robot_task_start': return 'started "' + d.text + '"';
    case 'robot_abandon': return 'stopped "' + d.text + '" (' + d.why + ')';
    case 'robot_reroute': return 'changed course to the ' + spotL(d.to) + ' (' + d.why + ')';
    case 'robot_search': return 'looked for the ' + lab(d.obj) + ' at the ' + spotL(d.spot) + (d.first ? ' (your room magnet)' : '');
    case 'robot_picked': return 'picked up the ' + lab(d.obj) + ' at the ' + spotL(d.spot);
    case 'robot_placed': return 'put the ' + lab(d.obj) + ' on the ' + spotL(d.spot);
    case 'robot_done': return 'done "' + d.text + '"';
    case 'robot_failed': return 'gave up "' + d.text + '" (' + d.why + ')';
    case 'robot_wait': return 'waited for ' + fmt(d.until);
    case 'robot_idle': return 'idle chore: ' + d.what;
    case 'robot_postpone': return 'left "' + d.text + '" for later (now ' + fmt(d.due) + ')';
    case 'robot_hold': return 'stopped "' + d.text + '" to wait for your tap';
    case 'robot_watered': return 'watered the plants';
    case 'robot_saw': return d.what === 'missing' ? 'did not see the ' + lab(d.obj) + ' where its line said' : d.what === 'moved' ? 'saw the ' + lab(d.obj) + ' on the ' + spotL(d.spot) + ' (line rewritten)' : 'saw the ' + lab(d.obj) + ' (line refreshed)';
    case 'ask': return 'asked you (a note)';
    case 'ask_other': return 'asked ' + (d.who || 'Sam');
    default: return e.type.replace(/^robot_/, '');
  }
}
async function trace(S, out) {
  const mb = window.__mb, A = window.__actions, cond = S().cond;
  const lap = () => S().mem.entries.find(e => e.kind === 'order' && e.obj === 'laptop' && !e.shown);
  const ordOf = f => S().mem.entries.find(e => e.kind === 'order' && f(e));
  const runUntil = (f, max = 90) => { const t1 = S().w.t + max; while (S().w.t < t1 && !f()) mb.advance(0.05); return f(); };
  const at = {
    before: () => S().agent.task === lap().id && S().agent.phase === 'fetch' && S().w.t >= H(10, 22),
    after: () => S().w.robot.carrying === 'laptop' && S().w.t >= H(10, 28),
  };
  const rows = [];
  // name, when, action (returns a short text of what was done), check(log, t0) -> [ok, note], watch minutes, during(dt) (optional)
  const C = (name, when, act, check, watch = 25, during = null) => ({ name, when, act, check, watch, during });
  const first = (log, re) => log.find(x => re.test(x.type));
  const quick = x => !!x && x.dt <= 0.11;                            // the next step of the clock (0.05 simulated minutes)
  const lapPick = log => log.find(x => x.type === 'robot_picked' && x.obj === 'laptop'), lapPut = log => log.find(x => x.type === 'robot_placed' && x.obj === 'laptop');
  const cases = [
    C('errand shown with the marker (keys to the front door)', 'before', () => { A.demonstrate('keys', 'entrance.door'); return 'marker drag of the keys magnet to the front door'; },
      (log) => { const k = ordOf(e => e.shown && e.obj === 'keys'), ab = first(log, /abandon/), dn = log.find(x => x.type === 'robot_done' && /laptop/.test(x.text)), st = log.find(x => x.type === 'robot_task_start' && x.id === (k && k.id));
        return [!ab && !!dn && !!st && st.dt >= dn.dt, 'finishes the laptop first, then the shown errand'] ; }),
    C('hand drag of the fetched thing’s magnet (laptop to the nightstand)', 'before', () => { A.moveObject('laptop', 'bedroom.nightstand'); return 'hand drag of the laptop magnet to the nightstand'; },
      (log) => { const r = first(log, /reroute/); return [quick(r) && r.to === 'bedroom.nightstand', 'goes where the board now says']; }),
    C('hand drag of the fetched thing’s magnet', 'after', () => { A.moveObject('laptop', 'bedroom.nightstand'); return 'hand drag of the laptop magnet (refused: "the robot is carrying the laptop")'; },
      (log) => [!first(log, /abandon|reroute/) && !!lapPut(log) && lapPut(log).spot === 'bedroom.bed', 'refused on the board (the line says "with the robot"); the robot goes on']),
    C('cross out the to-do in progress', 'before', () => { A.strike(lap().id); return 'swipe across "laptop to the bed"'; },
      (log) => { const ab = first(log, /abandon/); return [quick(ab) && !lapPick(log), 'stops at once, does not fetch the laptop']; }),
    C('cross out the to-do in progress', 'after', () => { A.strike(lap().id); return 'swipe across "laptop to the bed"'; },
      (log) => { const ab = first(log, /abandon/); return [quick(ab) && S().w.objects.laptop === 'living.sofa' && !lapPut(log), 'stops at once and puts the laptop back where it took it']; }),
    C('tick the to-do in progress (done already)', 'before', () => { A.tick(lap().id); return 'tick on "laptop to the bed"'; },
      (log) => { const ab = first(log, /abandon/); return [quick(ab) && !lapPick(log), 'stops at once']; }),
    C('tick the to-do in progress (done already)', 'after', () => { A.tick(lap().id); return 'tick on "laptop to the bed"'; },
      (log) => { const ab = first(log, /abandon/); return [quick(ab), 'stops at once, puts the laptop back on the sofa (judgement call)']; }),
    C('slide the to-do in progress later (10:30 to 10:50)', 'before', () => { A.reschedule(lap().id, H(10, 50)); return 'strip dragged from 10:30 to 10:50'; },
      (log) => { const p = first(log, /postpone|abandon/), pl = log.find(x => x.type === 'robot_placed' && x.obj === 'laptop');
        return [quick(p) && !(lapPick(log) && lapPick(log).t < H(10, 40)) && !!pl && pl.t >= H(10, 49.5), 'leaves it at once, takes it up again for 10:50']; }, 32),
    C('slide the to-do in progress later (10:30 to 10:50)', 'after', () => { A.reschedule(lap().id, H(10, 50)); return 'strip dragged from 10:30 to 10:50'; },
      (log) => { const pl = log.find(x => x.type === 'robot_placed' && x.obj === 'laptop'); return [!!pl && pl.t >= H(10, 49.5), 'puts it on the bed at 10:50, not before (judgement call: it holds the laptop meanwhile)']; }),
    C('slide a later to-do to now (laundry 10:45 to now)', 'before', () => { A.reschedule(ordOf(e => e.obj === 'laundry').id, Math.ceil(S().w.t)); return 'laundry strip dragged to ' + fmt(Math.ceil(S().w.t)); },
      (log) => { const dn = log.find(x => x.type === 'robot_done' && /laptop/.test(x.text)), st = log.find(x => x.type === 'robot_task_start' && /laundry/.test(x.text)); return [!first(log, /abandon/) && !!dn && !!st && st.dt >= dn.dt, 'finishes the laptop first, then the laundry (judgement call)']; }),
    C('rub out the where line of the thing being fetched', 'before', () => { A.erase('loc:laptop'); return 'eraser on "laptop — sofa"'; },
      (log) => { const s = first(log, /search|ask/); return [quick(s), 'no longer knows where it is: looks for it at once' + (cond === 'C' ? ' and asks you' : '')]; }),
    C('write a new place for the fetched thing', 'before', async () => { await A.write('the laptop is on the shelf', false); return 'written: "the laptop is on the shelf"'; },
      (log) => { const r = first(log, /reroute/); return [quick(r) && r.to === 'living.shelf', 'goes to the shelf, where the board now says']; }),
    C('loop round a room while busy (the entrance)', 'before', () => { A.circle('entrance'); return 'loop round the entrance on the sketch'; },
      (log) => { const dn = log.find(x => x.type === 'robot_done' && /laptop/.test(x.text)), st = log.find(x => x.type === 'robot_task_start' && /look in the entrance/.test(x.text)); return [!first(log, /abandon/) && !!dn && !!st && st.dt >= dn.dt, 'finishes the laptop first, then looks (judgement call)']; }),
    C('"Sam does it" on the to-do in progress', 'before', async () => { const r = await A.stickMagnet(lap().id, { kind: 'person', value: 'Sam' }, 'other_does'); return 'person magnet "Sam" stuck on it, read as "Sam does it"' + (r.ok ? '' : ' (refused: ' + r.reason + ')'); },
      (log) => { const ab = first(log, /abandon/); return [quick(ab) && !lapPick(log), 'stops at once and leaves it to Sam']; }),
    C('"Sam does it" on the to-do in progress', 'after', async () => { const r = await A.stickMagnet(lap().id, { kind: 'person', value: 'Sam' }, 'other_does'); return 'person magnet "Sam" stuck on it, read as "Sam does it"' + (r.ok ? '' : ' (refused: ' + r.reason + ')'); },
      (log) => { const ab = first(log, /abandon/); return [quick(ab) && S().w.objects.laptop === 'living.sofa', 'stops at once, puts the laptop back on the sofa (judgement call)']; }),
    C('"wait for me" on the to-do in progress', 'before', async () => { const r = await A.stickMagnet(lap().id, { kind: 'words', value: 'wait for me' }, 'hold'); return 'label magnet "wait for me" stuck on it' + (r.ok ? '' : ' (refused: ' + r.reason + ')'); },
      (log) => { const h = first(log, /hold|abandon|postpone/), tap = log.find(x => x.type === 'tap'), re = tap && log.find(x => x.type === 'robot_task_start' && /laptop/.test(x.text) && x.dt >= tap.dt);
        return [quick(h) && !(lapPick(log) && (!tap || lapPick(log).dt < tap.dt)) && !!re && re.dt - tap.dt <= 0.11,'stops at once; starts again at once when you tap the line (tapped after 5 min)']; }, 25,
      (dt, log) => { if (dt >= 5 && !log.some(x => x.type === 'tap')) { A.confirm(lap().id); log.push({ type: 'tap', dt: S().w.t - log.t0, t: S().w.t }); } }),
    C('"wait for me" on the to-do in progress', 'after', async () => { const r = await A.stickMagnet(lap().id, { kind: 'words', value: 'wait for me' }, 'hold'); return 'label magnet "wait for me" stuck on it' + (r.ok ? '' : ' (refused: ' + r.reason + ')'); },
      (log) => { const pl = log.find(x => x.type === 'robot_placed' && x.obj === 'laptop'); return [true, pl ? 'puts the laptop on the bed anyway (judgement call)' : 'does not put the laptop down']; }),
    C('"look in the bedroom first" on the to-do in progress', 'before', async () => { const r = await A.stickMagnet(lap().id, { kind: 'room', value: 'bedroom' }, 'look_first'); return 'room magnet "bedroom" stuck on it, read as "look in the bedroom first"' + (r.ok ? '' : ' (refused: ' + r.reason + ')'); },
      (log) => { const s = first(log, /search/); return [quick(s) && s.first === true && SPOTS[s.spot].room === 'bedroom', 'goes to look in the bedroom at once']; }),
    // the marker drag on the very thing being fetched: a second errand for the same thing, to another place
    C('errand shown with the marker on the fetched thing (laptop to the kitchen table)', 'before', () => { const id = A.demonstrate('laptop', 'kitchen.table'); return 'marker drag of the laptop magnet to the kitchen table' + (id ? '' : ' (refused)'); },
      (log) => { const dn = log.find(x => x.type === 'robot_done' && /bed/.test(x.text)), st = log.find(x => x.type === 'robot_task_start' && /kitchen table/.test(x.text));
        return [!first(log, /abandon/) && !!dn && !!st && st.dt >= dn.dt && S().w.objects.laptop === 'kitchen.table', 'takes it to the bed first, then to the kitchen table (judgement call)']; }),
    C('errand shown with the marker on the fetched thing (laptop to the kitchen table)', 'after', () => { const id = A.demonstrate('laptop', 'kitchen.table'); return 'marker drag of the laptop magnet to the kitchen table' + (id ? '' : ' (refused)'); },
      (log) => { const dn = log.find(x => x.type === 'robot_done' && /bed/.test(x.text)), st = log.find(x => x.type === 'robot_task_start' && /kitchen table/.test(x.text));
        return [!first(log, /abandon/) && !!dn && !!st && st.dt >= dn.dt && S().w.objects.laptop === 'kitchen.table', 'takes it to the bed first, then to the kitchen table (judgement call)']; }),
  ];
  const only = QS.get('case');
  for (let k = 0; k < cases.length; k++) {
    const cs = cases[k];
    if (only != null && +only !== k) continue;
    mb.fresh(cond, 0);
    if (!runUntil(at[cs.when])) { rows.push({ k, cs, err: 'did not reach the state "' + cs.when + '"' }); continue; }
    const t0 = S().w.t, before = doing(S);
    setLogging(true); session.events.length = 0;
    const log = []; log.t0 = t0;
    const collect = () => { for (const e of session.events.splice(0)) if (/^robot_|^ask$|^ask_other$/.test(e.type)) log.push(Object.assign({}, e, { dt: Math.max(0, (e.sim ?? S().w.t) - t0), t: e.sim ?? S().w.t })); };
    let did;
    try { did = await cs.act(); } catch (err) { did = 'script error: ' + err; }
    collect();
    let carry = S().w.robot.carrying;
    while (S().w.t < t0 + Math.max(cs.watch, +(QS.get('watch') || 0)) && !S().ended) {      // watch=: a longer look (for the table)
      mb.advance(0.05);
      const n0 = log.length; collect();
      if (carry && !S().w.robot.carrying && !log.slice(n0).some(x => x.type === 'robot_placed'))
        log.push({ type: 'robot_putback', dt: S().w.t - t0, t: S().w.t, obj: carry, spot: S().w.objects[carry] });
      carry = S().w.robot.carrying;
      if (cs.during) cs.during(S().w.t - t0, log);
    }
    setLogging(false); session.events.length = 0;
    const [ok, note] = cs.check(log, t0);
    rows.push({ k, cs, t0, before, did, log, ok, note });
  }
  for (const r of rows) {
    if (r.err) { out.push(`FAIL ${r.k} ${r.cs.name} (${r.cs.when} pick-up): ${r.err}`); continue; }
    const steps = r.log.filter(x => x.type !== 'tap').slice(0, +(QS.get('steps') || 5)).map(x => (x.type === 'robot_putback' ? 'put the ' + lab(x.obj) + ' back on the ' + spotL(x.spot) : said(x)) + ' +' + x.dt.toFixed(1) + ' min');
    const tap = r.log.find(x => x.type === 'tap');
    out.push([(r.ok ? 'PASS' : 'FAIL') + ' ' + r.k, r.cs.name + ' (' + r.cs.when + ' pick-up)', fmt(r.t0), r.before, r.did, (tap ? '[tapped at +' + tap.dt.toFixed(1) + '] ' : '') + (steps.join('; ') || 'nothing within ' + r.cs.watch + ' min'), r.note].join(' || '));
  }
}

// ?livetest=pose&until=10:22[&point=house|sketch][&moved=1] (screenshots, deepen_1207/shots/): free play played to a time, then
// left as it is (no result block on the page). moved=1: the laptop magnet dragged to the nightstand just before.
async function pose(S) {
  const mb = window.__mb, [h, m] = (QS.get('until') || '10:22').split(':').map(Number);
  const t1 = H(h, m); let mv = QS.has('moved') ? t1 - 0.5 : null;
  while (S().w.t < t1 && !S().ended) { mb.advance(0.05); if (mv != null && S().w.t >= mv) { window.__actions.moveObject('laptop', 'bedroom.nightstand'); mv = null; } }
  mb.draw();
  if (QS.get('point') === 'house') { const r = document.querySelector('#house .hp-robot'); if (r) r.firstElementChild.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); }
  if (QS.get('point') === 'sketch') { const g = document.querySelector('#board .magnet.robotmag'), r = g.getBoundingClientRect(); g.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); }
  mb.draw();
  document.title = 'pose done';
}

// ------------------------------------------------------------------ Part U: the caption and the "Robot now" line
// Free play (morning 0): mug to the kitchen table 10:20, laptop to the bed 10:30, laundry into the dryer 10:45; the idle
// chores are loading the washer (9:45) and wiping the kitchen (10:00). Each state is reached by playing the morning, never
// by setting the robot's state by hand (one exception, said where it is: Sam moving the laptop in the real house).
async function nowLine(S, out) {
  const mb = window.__mb, A = window.__actions, cond = S().cond, study = QS.has('study');
  const check = (c, name, got) => out.push((c ? 'PASS ' : 'FAIL ') + name + (c || got == null ? '' : '  [got: ' + got + ']'));
  const rn = () => { mb.draw(); return S().rn || null; };
  const shown = () => { const el = document.querySelector('#house .robotnow'); return el && !el.hidden ? el.querySelector('.rn-text').textContent : null; };
  const lit = () => [...document.querySelectorAll('#board .line.hl')].map(el => el.dataset.id).sort().join(',');
  const litMags = () => [...document.querySelectorAll('#board .magnet.hl')].map(el => el.dataset.obj || (el.classList.contains('robotmag') ? 'robot' : '?')).sort().join(',');
  const ring = () => !!document.querySelector('#house .hp-robotring');
  const step = (m = 0.05) => { const t1 = S().w.t + m - 1e-9; while (S().w.t < t1 && !S().ended) mb.advance(0.05); };
  const runUntil = (f, max = 90) => { const t1 = S().w.t + max; while (S().w.t < t1 && !f() && !S().ended) mb.advance(0.05); return f(); };
  const ord = obj => S().mem.entries.find(e => e.kind === 'order' && e.obj === obj && !e.shown);
  const a = () => S().agent, w = () => S().w;
  const fetching = obj => () => a().task === ord(obj).id && a().phase === 'fetch' && !String(a().target || '').startsWith('search:');
  const pointHouse = () => { const r = document.querySelector('#house .hp-robot'); if (r) (r.firstElementChild || r).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); return !!r; };
  const leaveHouse = () => document.querySelector('#house svg').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  const pointSketch = () => { const m = document.querySelector('#board .magnet.robotmag'), r = m.getBoundingClientRect();
    m.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); };
  const leaveSketch = () => document.getElementById('board').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));

  // U1: the caption above the board, in the house title's style; not in condition A (no board)
  const cap = document.getElementById('boardtitle'), ht = document.querySelector('#house .title');
  if (cond === 'A') check(!!cap && !cap.offsetParent, 'U1: no board caption in condition A');
  else {
    const cs = getComputedStyle(cap), hs = getComputedStyle(ht), sub = cap.querySelector('.sub');
    check(!!cap.offsetParent && cap.firstChild.textContent.trim() === 'The board' && sub && sub.textContent === 'what the robot believes', 'U1: the caption reads "The board · what the robot believes"', cap.textContent);
    check(cap.getBoundingClientRect().bottom <= document.getElementById('board').getBoundingClientRect().top + 0.5, 'U1: the caption sits above the board');
    check(cs.fontSize === hs.fontSize && cs.fontWeight === hs.fontWeight && getComputedStyle(sub).fontSize === getComputedStyle(ht.querySelector('.sub')).fontSize &&
          getComputedStyle(sub).color === getComputedStyle(ht.querySelector('.sub')).color, 'U1: in the style of the house title (size, weight, the muted second part)', cs.fontSize + '/' + cs.fontWeight);
  }

  mb.fresh(cond, 0);
  if (cond === 'A' || study) {                   // off: no line, and pointing at the robot lights nothing
    runUntil(fetching('laptop'), 60);
    const r = rn();
    check(r === null && shown() === null && !mb.robotNowOn(), 'U2: no "Robot now" line ' + (study ? 'under study=1' : 'in condition A'), r && r.text);
    check(mb.syncState().rn === null, 'U2: nothing about it sent to the world device');
    if (study) check(a().task === ord('laptop').id && !document.querySelector('#board .line.active-task'), 'U2: under study=1 the to-do in progress is not marked on the board (SPEC decision 5)');
    if (cond !== 'A') {
      const found = pointHouse(); mb.draw();
      check(found && lit() === '' && !ring() && litMags() === '', 'U2: under study=1, pointing at the robot in the house lights nothing', found + ' ' + lit() + ' / ' + litMags());
      leaveHouse(); pointSketch(); mb.draw();
      check(lit() === '' && !ring() && litMags() === '', 'U2: under study=1, pointing at the robot on the sketch lights nothing', lit() + ' / ' + litMags());
      leaveSketch();
    }
    return;
  }

  // L2 (the scheduling fix), as a check: the untouched free play, with the fix and without it (?swap=0). Times the things
  // reach their places: the mug (10:20) is no longer brought after the laptop (10:30).
  const placed = () => { const got = {}, dest = { mug: 'kitchen.table', laptop: 'bedroom.bed', laundry: 'laundry.dryer' };
    mb.fresh(cond, 0);
    while (!S().ended && w().t < H(11, 0)) { mb.advance(0.05); for (const o in dest) if (got[o] == null && w().objects[o] === dest[o]) got[o] = w().t; }
    return got; };
  const was = AGENT.swap;
  AGENT.swap = false; const p0 = placed();
  AGENT.swap = true; const p1 = placed();
  AGENT.swap = was;
  const tm = p => ['mug', 'laptop', 'laundry'].map(o => o + ' ' + (p[o] != null ? fmt(p[o]) : '-')).join(', ');
  check(p0.mug > H(10, 30) && p0.laptop <= H(10, 30.01), 'L2 without the fix (swap=0): the laptop first, the mug late (' + tm(p0) + ')', tm(p0));
  check(p1.mug <= H(10, 20.01) && p1.laptop <= H(10, 35) && p1.laundry <= H(10, 45.01), 'L2 with the fix: the mug by 10:20, the laptop at most 5 minutes late, the laundry on time (' + tm(p1) + ')', tm(p1));

  // 1. an idle chore, nothing due yet
  mb.fresh(cond, 0);
  runUntil(() => w().t >= H(10, 5));
  let r = rn();
  check(r && r.state === 'chore' && r.text === 'Nothing is due yet. Wiping the kitchen. Next: mug to the kitchen table, 10:20.' && r.task === null, 'U2 idle chore: "Nothing is due yet. Wiping the kitchen. Next: …"', r && r.state + ': ' + r.text);
  check(shown() === r.text && document.getElementById('house').classList.contains('rnow'), 'U2: the house panel shows the same sentence', shown());
  // 2. carrying the mug, then waiting at the kitchen table until 10:20
  runUntil(() => w().robot.carrying === 'mug' && !a().waiting);
  r = rn();
  check(r && r.state === 'carry' && r.text === 'Bringing the mug to the kitchen table (10:20). Carrying it there.' && r.task === ord('mug').id, 'U2 carrying: "Bringing the mug to the kitchen table (10:20). Carrying it there."', r && r.state + ': ' + r.text);
  runUntil(() => w().robot.carrying === 'mug' && a().waiting);
  r = rn();
  check(r && r.state === 'wait' && r.text === 'Waiting at the kitchen table until 10:20, with the mug.', 'U2 waiting until a time: "Waiting at the kitchen table until 10:20, with the mug."', r && r.state + ': ' + r.text);
  // 3. bringing the laptop: on the way to where the board says it is
  runUntil(fetching('laptop'));
  r = rn();
  const lap = ord('laptop').id;
  const fadedNow = () => doubtful(S().mem.entries.find(e => e.id === 'loc:laptop'), w().t);     // the line "laptop — sofa" was written at 9:35
  check(r && r.state === 'bring' && r.text === 'Bringing the laptop to the bed (10:30). Going to the sofa: the board says the laptop is there' + (fadedNow() ? ', though that line has faded.' : '.') && r.task === lap && r.line === 'loc:laptop',
        'U2 bringing: "Bringing the laptop to the bed (10:30). Going to the sofa: the board says the laptop is there[, though that line has faded]." (relies on "laptop — sofa"; faded now: ' + fadedNow() + ')', r && r.state + ': ' + r.text + ' / ' + r.task + ' / ' + r.line);
  const act = [...document.querySelectorAll('#board .line.active-task')].map(el => el.dataset.id);
  check(act.length === 1 && act[0] === lap, 'U2: the to-do in progress is marked on the board (and only that one)', act.join(','));
  // pointing at the robot: in the house, then on the sketch; the to-do and its where line light up, and the laptop's magnet
  const want = [lap, 'loc:laptop'].sort().join(',');
  check(lit() === '' && !ring(), 'U2: nothing lit before pointing', lit());
  check(pointHouse(), 'U2: the robot is in the house panel, to point at'); mb.draw();
  check(lit() === want && litMags() === 'laptop,robot' && ring(), 'U2 pointing at the robot in the house lights its to-do and the where line it relies on (and the laptop magnet, the robot magnet, a ring in the house)', lit() + ' / ' + litMags() + ' / ring ' + ring());
  const sy = mb.syncState();
  check(sy.rn && sy.rn.text === r.text && sy.rn.state === 'bring' && sy.hl && sy.hl.robot === true, 'U2: the world device gets the sentence and the pointing', JSON.stringify(sy.rn) + ' ' + JSON.stringify(sy.hl));
  leaveHouse(); mb.draw();
  check(lit() === '' && litMags() === '' && !ring(), 'U2: pointing away from the house robot: nothing stays lit', lit() + ' / ' + litMags());
  pointSketch(); mb.draw();
  check(lit() === want && litMags() === 'laptop,robot' && ring(), 'U2 pointing at the robot’s magnet on the sketch lights the same, and rings the robot in the house', lit() + ' / ' + litMags() + ' / ring ' + ring());
  leaveSketch(); mb.draw();
  check(lit() === '' && litMags() === '' && !ring(), 'U2: the pointer leaves the board: nothing stays lit', lit() + ' / ' + litMags());
  // 4. changed course after a board edit (hand drag of the laptop magnet to the nightstand), then on the new way
  A.moveObject('laptop', 'bedroom.nightstand'); step();
  r = rn();
  check(r && r.state === 'reroute' && r.text === 'You moved the laptop on the board. Going to the nightstand instead.' && r.line === 'loc:laptop', 'U2 changed course after a board edit: "You moved the laptop on the board. Going to the nightstand instead."', r && r.state + ': ' + r.text);
  check(!/sofa/.test(r.text), 'U2: it speaks of what the board says, not of where the laptop really is (the sofa)', r.text);
  step(2.1);
  r = rn();
  check(r && r.state === 'bring' && r.text === 'Bringing the laptop to the bed (10:30). Going to the nightstand: the board says the laptop is there.', 'U2: two minutes on, back to the plain sentence, now with the nightstand', r && r.state + ': ' + r.text);
  // 5. searching after a miss: the laptop is not on the nightstand
  runUntil(() => String(a().target || '').startsWith('search:'), 20);
  r = rn();
  check(r && r.state === 'search' && r.text === 'The laptop was not on the nightstand. Looking for it.' && r.line === 'loc:laptop', 'U2 searching after a miss: "The laptop was not on the nightstand. Looking for it."', r && r.state + ': ' + r.text);
  // (12/07 stage 3, new: T2 S1 only where the line held the robot's own sighting; you moved the laptop on the board, so no "ask Sam")
  check(!(A.offer && A.offer() && A.offer().rule === 'S1'), 'T2 S1: the nightstand was your move on the board, not the robot\'s sighting: no "ask Sam" offer (it was not Sam who moved it)', A.offer && JSON.stringify(A.offer()));
  // 6. it sees it on the sofa: a change of course from what it saw
  runUntil(() => { const x = mb.robotNow(); return !!x && x.state === 'reroute'; }, 20);
  r = rn();
  check(r && r.state === 'reroute' && r.text === 'Saw the laptop on the sofa. Going to the sofa instead.', 'U2 changed course after seeing it: "Saw the laptop on the sofa. Going to the sofa instead."', r && r.state + ': ' + r.text);
  // 7. the end of the morning
  runUntil(() => S().ended, 200);
  r = rn();
  check(S().ended ? r && r.state === 'end' && r.text === 'The morning is over.' : true, 'U2 at the end: "The morning is over."' + (S().ended ? '' : ' (free play did not end: not checked)'), r && r.text);

  // 8. Sam moved the laptop in the real house (the board was not told): it goes by the board, and finds out at the sofa
  mb.fresh(cond, 0);
  w().objects.laptop = 'bedroom.nightstand';
  runUntil(() => a().task === ord('laptop').id);
  r = rn();
  const missEarly = String(a().target || '').startsWith('search:');
  check(r && (missEarly ? r.state === 'search' : r.state === 'bring' && /Going to the sofa: the board says the laptop is there(, though that line has faded)?\.$/.test(r.text)) && !/nightstand/.test(r.text),
        'U2: the laptop really is on the nightstand; the robot speaks only of the sofa, where the board has it', r && r.state + ': ' + r.text);
  runUntil(() => String(a().target || '').startsWith('search:'), 20);
  r = rn();
  // (12/07 stage 3, changed on purpose (T2 S1): the sofa was the robot's own sighting, so where offers are on (B, C, not in a
  // study) the robot also offers "ask Sam" for the laptop's line and says so once on this line)
  const offerS1 = !!A.offer && !!A.offer() && A.offer().id === 'loc:laptop' && A.offer().rule === 'S1';
  check(r && r.state === 'search' && r.text === 'The laptop was not on the sofa. Looking for it.' + (offerS1 ? ' I can ask Sam next time: tap the dashed magnet on the laptop\'s line.' : '') && (offerS1 === (cond !== 'A' && !study)),
        'U2 searching after a miss (Sam moved it): "The laptop was not on the sofa. Looking for it."' + (cond !== 'A' && !study ? ' and, once, "I can ask Sam next time: tap the dashed magnet on the laptop\'s line."' : ''), r && r.state + ': ' + r.text);

  // 9. crossed out after pick-up: putting it back
  mb.fresh(cond, 0);
  runUntil(() => w().robot.carrying === 'laptop' && !a().waiting);
  A.strike(ord('laptop').id); step();
  r = rn();
  check(r && r.state === 'putback' && r.text === 'You crossed out "laptop to the bed". Putting the laptop back on the sofa.' && r.line === 'loc:laptop', 'U2 putting back: "You crossed out "laptop to the bed". Putting the laptop back on the sofa."', r && r.state + ': ' + r.text);

  // 10. "wait for me" on the to-do in progress: stops, then waits for the tap
  mb.fresh(cond, 0);
  runUntil(fetching('laptop'));
  await A.stickMagnet(ord('laptop').id, { kind: 'words', value: 'wait for me' }, 'hold'); step();
  r = rn();
  // (12/07 stage 2, M5: the line names the magnet by its words)
  check(r && r.state === 'hold' && /^Waiting for your tap on "laptop to the bed": your magnet "wait for me" says so\./.test(r.text), 'U2 hold (stage 3: what it does first): "Waiting for your tap on "laptop to the bed": your magnet "wait for me" says so."', r && r.state + ': ' + r.text);
  step(3.1);
  r = rn();
  check(r && r.state === 'hold' && r.text === 'Waiting for your tap on "laptop to the bed" before doing it. Wiping the kitchen meanwhile.' && r.task === ord('laptop').id, 'U2 hold, later: "Waiting for your tap on "laptop to the bed" before doing it. Wiping the kitchen meanwhile."', r && r.state + ': ' + r.text);
  A.confirm(ord('laptop').id); step();
  r = rn();
  check(r && r.task === ord('laptop').id && r.state === 'bring', 'U2: tapped, it is on the laptop again', r && r.state + ': ' + r.text);

  // 11. the to-do slid later while it was on the way: says so, then its chore
  mb.fresh(cond, 0);
  runUntil(fetching('laptop'));
  A.reschedule(ord('laptop').id, H(10, 50)); step();
  r = rn();
  check(r && /^You moved "laptop to the bed" to 10:50\. Leaving it until then\./.test(r.text) && r.task === null, 'U2 slid later: "You moved "laptop to the bed" to 10:50. Leaving it until then."', r && r.state + ': ' + r.text);

  // 12. the where line rubbed out while it was on the way
  mb.fresh(cond, 0);
  runUntil(fetching('laptop'));
  A.erase('loc:laptop'); step();
  r = rn();
  check(r && r.state === 'search' && r.text === 'The board no longer says where the laptop is (rubbed out). Looking for it.', 'U2 rubbed out: "The board no longer says where the laptop is (rubbed out). Looking for it."', r && r.state + ': ' + r.text);

  // 13. a room magnet "look in the bedroom first"
  mb.fresh(cond, 0);
  runUntil(fetching('laptop'));
  await A.stickMagnet(ord('laptop').id, { kind: 'room', value: 'bedroom' }, 'look_first'); step();
  r = rn();
  check(r && r.state === 'search' && r.text === 'Bringing the laptop to the bed (10:30). Looking in the bedroom first: your magnet "look in the bedroom first" says so.', 'U2 room magnet: "… Looking in the bedroom first: your magnet "look in the bedroom first" says so."', r && r.state + ': ' + r.text);
}
