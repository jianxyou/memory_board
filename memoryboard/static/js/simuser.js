// Simulated participants (?batch=<experiment>). Many mornings run headless, each played by a rule-based user model.
// This is NOT a user study: the model encodes our assumptions (how often a person notices a message on the phone, how
// long they take to act, whether they answer the robot), and the runs show how the three designs behave under those
// assumptions. The board and the robot are the real ones (offline rules, no language model, no log files).
//
// One simulated person, per morning:
//   notices each of the four phone messages (moved / stale request / deadline / reschedule) with probability pNotice;
//   acts on a noticed message after a delay of 0.3 + Exp(mean = latency) simulated minutes;
//   tells the robot where the moved thing is right after writing the deadline task (if they noticed the move);
//   answers each robot question with probability pAnswer, after the same kind of delay; a question about a place is
//   answered from the house they can see; "is Sam's request still on?" is answered right if they read Sam's message,
//   otherwise the note makes them check the phone with probability pCheck, and else they say "still on".
// Strategy 'proactive': fixes everything noticed on the board (or in the chat). 'reliant' (A and C only): leaves the
// stale request and the moved thing to the robot's questions, as the demo autopilot does in C.
import { SPOTS, OBJECTS, isAre } from './world.js';
import { setAskBelow } from './memory.js';
import { AGENT } from './agent.js';

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const locSentence = (obj, spot) => `${OBJECTS[obj].label} ${isAre(obj)} on the ${SPOTS[spot].label}`;

export function runOne(cfg, seed) {
  const mb = window.__mb, r = mulberry32(seed);
  setAskBelow(cfg.ask ?? 0.5); AGENT.wait = cfg.wait ?? 0; AGENT.waitOn = cfg.waitOn || 'all';
  mb.fresh(cfg.cond, cfg.morning);
  const S = mb.S(), M = S.morning, A = mb.actions, cond = cfg.cond;
  const first = S.mem.entries.filter(e => e.kind === 'order').slice(0, M.orders.length);
  const stale = first[M.stale.order], resched = first[M.resched.order];
  const pN = cfg.pNotice;
  // delay before acting: exponential by default; for the sensitivity runs also log-normal (sigma 0.8) or fixed, same mean
  const lat = cfg.latShape === 'fixed' ? () => 0.3 + cfg.latency
            : cfg.latShape === 'lognorm' ? () => { const z = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); return 0.3 + cfg.latency * Math.exp(0.8 * z - 0.32); }
            : () => 0.3 - Math.log(1 - r()) * cfg.latency;
  const notice = { moved: r() < pN, stale: r() < pN, deadline: r() < pN, resched: r() < pN };
  const reliant = cfg.strategy === 'reliant' && cond !== 'B';
  const plan = [];
  // (a person does not cross out a line that is already crossed out; in an earlier version a second swipe silently undid it)
  if (notice.stale && !reliant) plan.push([M.stale.t + lat(), () => cond === 'A' ? mb.chatSend(M.stale.chat) : (stale.cancelled || A.strike(stale.id))]);
  if (notice.deadline) {
    const td = M.deadline.t + lat();
    plan.push([td, () => cond === 'A' ? mb.chatSend(M.deadline.chat) : A.write(M.deadline.write, false)]);
    if (notice.moved && !reliant) plan.push([td + 0.3 + 0.3 * lat(), () => cond === 'A' ? mb.chatSend(locSentence(M.moved.obj, M.moved.to)) : A.moveObject(M.moved.obj, M.moved.to)]);
  }
  if (notice.resched) plan.push([M.resched.t + lat(), () => cond === 'A' ? mb.chatSend(M.resched.chat) : A.reschedule(resched.id, M.resched.due)]);
  plan.sort((a, b) => a[0] - b[0]);
  const answers = [];
  let seen = 0, wrongAnswers = 0;
  const answer = q => {
    const c = q.ctx;
    if (c.kind === 'loc') {
      const real = S.w.objects[c.obj];
      if (!real || real === 'robot') return;
      if (cond === 'A') { S.lastAsk = c.id; mb.chatSend(locSentence(c.obj, real)); return; }
      const s = S.stickies.filter(x => x.anchor === c.id).pop(); if (!s) return;      // already settled on the board
      const room = SPOTS[real].room;
      mb.answerSticky(s.id, s.options.find(o => o === room) || s.options[s.options.length - 1]);
      return;
    }
    const knows = c.id !== stale.id || notice.stale || r() < (cfg.pCheck ?? 0.7);
    const cancel = c.id === stale.id && knows;
    if (c.id === stale.id && !knows) wrongAnswers++;
    if (cond === 'A') { S.lastAsk = c.id; mb.chatSend(cancel ? M.stale.chat : 'yes, still on'); return; }
    const s = S.stickies.filter(x => x.anchor === c.id).pop(); if (!s) return;
    mb.answerSticky(s.id, s.options.find(o => o && o.means === (cancel ? 'cancel' : 'keep')) || s.options[0]);
  };
  let guard = 0;
  while (!S.ended && guard++ < 4000) {
    mb.advance(0.05);
    while (plan.length && plan[0][0] <= S.w.t) plan.shift()[1]();
    while (seen < S.asks.length) { const q = S.asks[seen++]; if (r() < cfg.pAnswer) answers.push([S.w.t + lat(), q]); }
    answers.sort((a, b) => a[0] - b[0]);
    while (answers.length && answers[0][0] <= S.w.t) answer(answers.shift()[1]);
    if (window.__dryHover && cond !== 'A' && r() < 0.05) {          // about once a simulated minute
      const lines = S.mem.entries.filter(e => !e.erased && !(e.kind === 'order' && (e.done || e.cancelled)));
      const w8 = lines.map(e => (window.__mb.conf(e) < 0.5 ? 2 : 1)), tot = w8.reduce((a, b) => a + b, 0);
      let x = r() * tot, k = 0; while (k < lines.length - 1 && (x -= w8[k]) > 0) k++;
      const e = lines[k];
      if (e) A.log('inspect', { sim: S.w.t, id: e.id, via: 'line', tool: 'hand', ms: 400, conf: Math.round(window.__mb.conf(e) * 100) / 100, clarity: e.clarity ?? null, note: S.stickies.some(s => s.anchor === e.id) });
    }
  }
  const res = window.__result || {};
  const c = S.counts;
  return { latShape: cfg.latShape || 'exp', pAnswer: cfg.pAnswer, pCheck: cfg.pCheck ?? 0.7, cond, morning: cfg.morning, pNotice: pN, latency: cfg.latency, strategy: cfg.strategy || 'proactive', ask: cfg.ask ?? 0.5, wait: cfg.wait ?? 0, waitOn: cfg.waitOn || 'all',
           seed, ok: (res.outcomes || []).map(o => o[1][1] ? 1 : 0), why: (res.outcomes || []).map(o => o[1][0]),
           asks: c.robot_asks || 0, answered: (c.sticky_answer || 0), chat_msgs: c.chat_msgs || 0, chat_chars: c.chat_chars || 0,
           write: c.write || 0, write_chars: c.write_chars || 0, strike: c.strike || 0, move_magnet: c.move_magnet || 0, reschedule: c.reschedule || 0,
           wrong_answers: wrongAnswers, noticed: Object.values(notice).filter(Boolean).length };
}

// the experiments
function grid(name) {
  const cfgs = [], M = [1, 2, 3];
  if (name === 'main' || name === 'smoke') {
    const reps = name === 'smoke' ? 2 : 100;
    for (const cond of ['A', 'B', 'C']) for (const strategy of cond === 'B' ? ['proactive'] : ['proactive', 'reliant'])
      for (const pNotice of [1, 0.9, 0.75, 0.5]) for (const latency of [1, 4, 8]) for (const morning of M)
        for (let k = 0; k < reps; k++) cfgs.push({ cond, strategy, pNotice, latency, morning, pAnswer: 0.9, rep: k });
  }
  if (name === 'threshold') {
    for (const ask of [0.3, 0.4, 0.5, 0.6, 0.7]) for (const strategy of ['proactive', 'reliant']) for (const morning of M)
      for (let k = 0; k < 100; k++) cfgs.push({ cond: 'C', strategy, ask, pNotice: 0.75, latency: 4, morning, pAnswer: 0.9, rep: k });
  }
  if (name === 'wait') {
    for (const waitOn of ['all', 'order']) for (const strategy of ['proactive', 'reliant']) for (const wait of [0, 2, 4]) for (const latency of [1, 4, 8]) for (const morning of M)
      for (let k = 0; k < 100; k++) cfgs.push({ cond: 'C', strategy, wait, waitOn, pNotice: 0.75, latency, morning, pAnswer: 0.9, rep: k });
  }
  if (name === 'sensitivity') {               // do the main comparisons survive other assumptions about people?
    for (const latShape of ['exp', 'lognorm', 'fixed']) for (const pAnswer of [0.6, 0.9, 1]) for (const pCheck of [0.3, 0.7, 1])
      for (const [cond, strategy] of [['B', 'proactive'], ['C', 'proactive'], ['C', 'reliant']]) for (const morning of M)
        for (let k = 0; k < 60; k++) cfgs.push({ cond, strategy, latShape, pAnswer, pCheck, pNotice: 0.75, latency: 4, morning, rep: k });
  }
  if (name === 'ideal') {                       // the regression: a person who notices everything and acts within a minute
    for (const cond of ['A', 'B', 'C']) for (const morning of M) cfgs.push({ cond, strategy: 'proactive', pNotice: 1, latency: 0.2, morning, pAnswer: 1, rep: 0 });
  }
  return cfgs;
}

// ?batch=dryrun: six made-up participants (DRY01..DRY06) each play the three conditions in a Latin-square order with
// logging ON, so that study/analyze_study.py can be checked end to end on real log files. These are not data.
async function dryrun() {
  const { setLogging, flush, session } = await import('./llm.js');
  setLogging(true);
  // 'real' time in the logs follows the simulated clock at the study's speed (one simulated minute = 7.5 s), so that the
  // reaction and fix times come out in a realistic range; and the made-up person rests the pointer on lines now and then,
  // twice as often on doubtful ones, so that the H2 pipeline has something to read. None of this is data.
  session.clock = () => window.__mb.S().w.t * 7.5;
  window.__dryHover = true;
  const orders = [['A', 'B', 'C'], ['B', 'C', 'A'], ['C', 'A', 'B']], mornings = [[1, 2, 3], [2, 3, 1], [3, 1, 2]];
  let n = 0;
  for (let p = 0; p < 6; p++) {
    window.__pidOverride = 'DRY0' + (p + 1);
    for (let k = 0; k < 3; k++) {
      runOne({ cond: orders[p % 3][k], morning: mornings[Math.floor(p / 3) % 3][k], strategy: 'proactive', pNotice: 0.75, latency: 4, pAnswer: 0.9 }, 4242 + 97 * p + k);
      const done = document.getElementById('qdone');            // with &study=1: fill the questionnaire with fixed placeholder values
      if (done) {                                                // (only to exercise the pipeline; these are not answers)
        document.querySelectorAll('#summarycard input[type=range]').forEach((el, i) => { el.value = String(30 + 10 * ((p + k + i) % 5)); el.dispatchEvent(new Event('input')); });
        for (const name of new Set([...document.querySelectorAll('#summarycard input[type=radio]')].map(r => r.name))) { const r = document.querySelector(`#summarycard input[name="${name}"][value="${1 + (p + k) % 7}"]`); if (r) r.checked = true; }   // every statement (seven since 12/03)
        done.click();
      }
      await flush(); n++;
    }
  }
  window.__pidOverride = null; setLogging(false); session.clock = null; window.__dryHover = false;
  const pre = document.createElement('pre'); pre.id = 'selftest'; pre.textContent = 'dryrun: ' + n + ' sessions logged'; document.body.appendChild(pre);
}

export async function run(name) {
  if (name === 'dryrun') return dryrun();
  const cfgs = grid(name), out = [], t0 = performance.now();
  for (let i = 0; i < cfgs.length; i++) {
    const c = cfgs[i];
    // common random numbers: the same simulated person (same notices, same delays) in every design variant, so the
    // variants are compared pairwise
    const seed = 1000003 * (c.rep + 1) + 7919 * c.morning + Math.round(1000 * c.pNotice) + 17 * c.latency;
    out.push(runOne(c, seed));
    if (i % 25 === 24) await new Promise(r => setTimeout(r, 0));
  }
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  let saved = 'not saved';
  try { const r = await fetch('/api/sim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, runs: out }) }); saved = (await r.json()).path; } catch (e) { saved = 'save failed: ' + e; }
  const mean = k => (out.reduce((s, x) => s + x.ok.reduce((a, b) => a + b, 0), 0) / out.length).toFixed(2);
  const pre = document.createElement('pre'); pre.id = 'selftest';
  pre.textContent = `batch ${name}: ${out.length} runs in ${secs} s; mean outcomes ${mean()} / 4; saved ${saved}`;
  document.body.appendChild(pre);
  document.title = 'batch done';
}
