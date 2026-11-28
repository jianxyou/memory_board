// Wires the house, the robot, the board (B, C) or the chat (A), the clock, the scripted morning and the log.
// URL options: ?cond=A|B|C  &morning=1|2|3  &speed=1  &autopilot=1  &offline=1 (no language model)  &start=1
import { T0, T_END, fmt, makeWorld, SPOTS, ROOMS, OBJECTS, ROOM_IDS } from './world.js';
import { makeMemory, addOrder, get, locOf, lineText, summary, conf, resetIds } from './memory.js';
import { MORNINGS } from './scenarios.js';
import { makeAgent, tick } from './agent.js';
import { initHouse, drawHouse } from './house.js';
import * as board from './board.js';
import * as chat from './chat.js';
import { session, newSession, log as logEv, parseWrite, parseWriteRules, stickyFor, stickyRules, parseChat, parseChatRules, stats, wordEffect } from './llm.js';

const Q = new URLSearchParams(location.search);
const OFFLINE = Q.has('offline');
const REAL_SEC_PER_MIN = 3;                    // at 1x one sim minute takes three seconds

// the scripted morning (scenarios.js): the same for everyone who gets that morning
function buildScript(M) {
  const st = M.orders[M.stale.order];
  return [
    [M.moved.t, w => samMoves(w, M.moved.obj, M.moved.to), 'Sam', M.moved.text],
    [M.background.t, w => samMoves(w, M.background.obj, M.background.to), null, null],
    [M.stale.t, w => { if (st.verb === 'water') w.plants.wateredBySam = true; }, 'Sam', M.stale.text],
    [M.deadline.t, null, 'todo', M.deadline.text],
    [M.resched.t, null, M.resched.who || 'Sam', M.resched.text],
  ].sort((a, b) => a[0] - b[0]);
}
function samMoves(w, obj, to) {
  const s = SPOTS[to];
  w.objects[obj] = to; w.sam = { x: s.x + 3, y: s.y + 3, until: w.t + 1.5 };
}

let S;                                         // the whole state of one session
function fresh(cond, morning) {
  newSession(cond);
  const M = MORNINGS[morning] || MORNINGS[1];
  S = { cond, morningId: morning, morning: M, script: buildScript(M), w: makeWorld(M), mem: null, agent: makeAgent(cond, M.idle), running: false,
        speed: +(Q.get('speed') || 1), scriptAt: 0, stickies: [], nextSticky: 1, lastAsk: null, sayUntil: 0, ended: false,
        autopilot: S ? S.autopilot : Q.has('autopilot'), auto: [], counts: {} };
  resetIds();
  S.mem = makeMemory(T0, M);
  board.reset();
  document.querySelectorAll('[data-morning]').forEach(b => b.classList.toggle('on', +b.dataset.morning === morning));
  document.body.className = 'cond-' + cond + (Q.has('noanim') ? ' noanim' : '');
  document.querySelectorAll('[data-cond]').forEach(b => b.classList.toggle('on', b.dataset.cond === cond));
  document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === S.speed));
  document.getElementById('notifs').innerHTML = '';
  document.getElementById('summary').style.display = 'none';
  document.getElementById('play').textContent = 'Start';
  document.getElementById('session').textContent = 'session ' + session.id + (OFFLINE ? ' (offline)' : '');
  chat.clearChat();
  if (cond === 'A') chat.memoryDump(S.mem, T0, lineText);
  S.auto = autopilotPlan(cond);
  logEv('session_start', { sim: T0, morning, autopilot: S.autopilot, offline: OFFLINE, speed: S.speed });
  if (!Q.has('start') && !Q.has('selftest') && !Q.has('nobrief')) brief();
  draw();
}

// what a participant reads before a morning starts
const HOW = {
  A: 'Talk to the robot in the chat on the left: it tells you what it remembers and what it is doing, and you can type to change that.',
  B: 'The board on the left is the robot\u2019s memory. It acts on what the board says. Keep the board right with the tools in the tray.',
  C: 'The board on the left is the robot\u2019s memory. It acts on what the board says. Keep the board right with the tools in the tray; when the robot doubts a line it is about to act on, it sticks a note on it.',
};
function brief() {
  document.getElementById('summarycard').innerHTML = `<h2>Morning ${S.morningId}</h2>
    <div class="sub">9:45, Saturday. You share this home with Sam. Your home robot (the dark dot in the house) carries things between rooms and does chores at set times.</div>
    <p style="font-size:14px;line-height:1.45">${HOW[S.cond]}</p>
    <p style="font-size:14px;line-height:1.45">Messages from Sam and reminders arrive on your phone, bottom right. The robot only sees the room it is in; you see the whole house. Press Start when you are ready.</p>
    <button id="briefstart">Start</button>`;
  document.getElementById('summary').style.display = 'flex';
  document.getElementById('briefstart').onclick = () => { document.getElementById('summary').style.display = 'none'; document.getElementById('play').click(); };
}

function count(k) { S.counts[k] = (S.counts[k] || 0) + 1; }
function ev(type, data = {}) { logEv(type, Object.assign({ sim: S ? Math.round(S.w.t * 100) / 100 : null }, data)); }

// ------------------------------------------------------------------ what the board and the chat can do to the memory
const actions = {
  entry: id => get(S.mem, id),
  activeTask: () => S.agent.task,
  redraw: () => { if (S) draw(); },
  now: () => S ? S.w.t : T0,
  log: (type, d) => ev(type, d),
  async write(text, red, atTime = null) {
    count('write'); ev('write', { text, red, atTime });
    const p = OFFLINE ? Object.assign(parseWriteRules(text, S.w.t), { by: 'rules' }) : await parseWrite(text, S.w.t);
    ev('write_parsed', { text, parsed: p });
    if (p.type === 'order') {
      const verb = p.verb || 'bring';
      const due = p.due ?? (atTime != null && atTime > S.w.t ? atTime : Math.ceil(S.w.t + 2));
      const e = addOrder(S.mem, { verb, obj: p.obj || null, to: p.to, due, text: shortText(p.text || text), source: 'user', red, pinned: red, toldAt: S.w.t, by: /\bby\b|before|latest/i.test(text) });
      if (verb === 'look') e.due = S.w.t;
      return true;
    }
    if (p.type === 'location') { setLoc(p.obj, p.spot, 1); return true; }
    return false;
  },
  strike(id) {
    const e = get(S.mem, id); if (!e) return;
    count('strike'); ev('strike', { id, kind: e.kind });
    if (e.kind === 'order') { if (!e.done) e.cancelled = !e.cancelled; }
    else if (e.spot && e.spot !== 'robot') { e.notAt = [...new Set([...(e.notAt || []), e.spot])]; e.spot = null; e.seenAt = S.w.t; e.source = 'user'; }
    resolveStickiesFor(id);
  },
  erase(id) {
    const e = get(S.mem, id); if (!e) return;
    count('erase'); ev('erase', { id, kind: e.kind });
    e.erased = true;
    resolveStickiesFor(id);
  },
  pin(id) { const e = get(S.mem, id); if (!e) return; e.pinned = !e.pinned; count('pin'); ev('pin', { id, on: e.pinned }); resolveStickiesFor(id); },
  async word(id, text) {                       // a magnet with words on it: on, or off again if it is already there
    const e = get(S.mem, id); if (!e) return null;
    e.words = e.words || [];
    const had = e.words.findIndex(w => w.text === text);
    if (had >= 0) { e.words.splice(had, 1); count('word'); ev('word', { id, text, on: false }); return 'off'; }
    const r = await wordEffect(text, OFFLINE);
    e.words.push({ text, effect: r.effect });
    count('word'); ev('word', { id, text, on: true, effect: r.effect, by: r.by });
    if (r.effect === 'fresh') resolveStickiesFor(id);
    return r.effect;
  },
  confirm(id) {
    const e = get(S.mem, id); if (!e) return;
    count('confirm'); ev('confirm', { id, kind: e.kind });
    if (e.kind === 'loc' && e.spot && e.spot !== 'robot') { e.seenAt = S.w.t; e.source = 'user'; e.clarity = 1; }
    if (e.kind === 'order') { e.toldAt = S.w.t; if (e.words && e.words.some(w => w.effect === 'hold')) { e.released = true; ev('released', { id }); } }
    resolveStickiesFor(id);
  },
  reschedule(id, due) { const e = get(S.mem, id); if (!e) return; count('reschedule'); ev('reschedule', { id, from: e.due, to: due }); e.due = due; e.toldAt = S.w.t; },
  moveObject(obj, spot) { count('move_magnet'); ev('move_magnet', { obj, spot }); setLoc(obj, spot, 1); },
  circle(room) {
    count('circle'); ev('circle', { room });
    const spot = Object.keys(SPOTS).find(k => SPOTS[k].room === room && k !== 'living.plants');
    addOrder(S.mem, { verb: 'look', obj: null, to: spot, due: S.w.t, text: 'look in the ' + ROOMS[room].label.toLowerCase(), source: 'user', toldAt: S.w.t });
  },
  answer(sid, option) { answerSticky(sid, option); },
};
function shortText(t) { t = t.replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').replace(/\s*\b(by|at|before)\s+\d{1,2}[:.h]\d{2}\b/i, ''); return t.length > 38 ? t.slice(0, 36) + '…' : t; }
function setLoc(obj, spot, clarity) {
  const l = locOf(S.mem, obj);
  if (!l) return;
  if (l.spot === 'robot') return;               // the robot has it in hand; it knows better
  l.erased = false; l.spot = spot; l.source = 'user'; l.seenAt = S.w.t; l.clarity = clarity; l.notAt = (l.notAt || []).filter(s => s !== spot);
  resolveStickiesFor(l.id);
}

// ------------------------------------------------------------------ the robot's questions
async function postAsk(ctx, forTask) {
  count('robot_asks');
  S.w.robot.say = ctx.kind === 'loc' ? (ctx.missing ? `where ${ctx.plural ? 'are' : 'is'} the ${ctx.label}?` : `${ctx.label} still there?`) : 'still on?';
  S.sayUntil = S.w.t + 2;
  if (S.cond === 'A') {
    const q = ctx.kind === 'loc'
      ? (ctx.missing ? `I can't find the ${ctx.label}. Where ${ctx.plural ? 'are they' : 'is it'}?` : `I'm going to the ${ctx.spotLabel} for the ${ctx.label}. I last saw ${ctx.plural ? 'them' : 'it'} there at ${fmt(S.w.t - ctx.ago)}. ${ctx.plural ? 'Are they' : 'Is it'} still there?`)
      : `${ctx.who || 'Someone'} asked me to "${ctx.text}" at ${ctx.when}. Is that still on?`;
    S.lastAsk = ctx.id;
    chat.msg('robot', q, S.w.t, true);
    ev('ask', { ctx, text: q, via: 'chat' });
    return;
  }
  const t = S.w.t;
  const st = OFFLINE ? Object.assign(stickyRules(ctx), { by: 'rules' }) : await stickyFor(ctx);
  const sticky = Object.assign({ id: 's' + (S.nextSticky++), anchor: ctx.id, ctx, forTask, t, rot: (Math.random() * 5 - 2.5).toFixed(1) }, st);
  resolveStickiesFor(ctx.id, 'replaced');        // a newer question on the same line takes the old note's place
  S.stickies.push(sticky);
  if (Q.has('demo') && S.running) {             // demo mode: stop the clock while the presenter explains the note
    S.running = false; S.demoPaused = true; document.getElementById('play').textContent = 'Resume'; ev('demo_pause', { id: sticky.id });
  }
  ev('ask', { ctx, sticky: { id: sticky.id, question: st.question, control: st.control, options: st.options, by: st.by }, via: 'sticky' });
}
function resolveStickiesFor(entryId, how = 'board') {
  const before = S.stickies.length;
  S.stickies = S.stickies.filter(s => { if (s.anchor === entryId) { ev('sticky_resolved', { id: s.id, how }); return false; } return true; });
  return before !== S.stickies.length;
}
function answerSticky(sid, option) {
  const s = S.stickies.find(x => x.id === sid); if (!s) return;
  count('sticky_answer'); ev('sticky_answer', { id: sid, option, after: Math.round((S.w.t - s.t) * 100) / 100 });
  S.stickies = S.stickies.filter(x => x !== s);
  applyAnswer(s.ctx, s.control, option);
  if (S.demoPaused && !S.stickies.length) {      // the note answered: the morning goes on
    S.demoPaused = false; S.running = true; document.getElementById('play').textContent = 'Pause';
  }
}
function applyAnswer(ctx, control, option) {
  const means = typeof option === 'object' ? option.means : null;
  const o = String(typeof option === 'object' ? option.label : option).toLowerCase();
  if (ctx.kind === 'loc') {
    if (control === 'room' && ROOMS[o]) {
      const l = locOf(S.mem, ctx.obj);
      const spot = l.spot && SPOTS[l.spot].room === o ? l.spot : Object.keys(SPOTS).find(k => SPOTS[k].room === o && k !== 'living.plants');
      setLoc(ctx.obj, spot, l.spot && SPOTS[l.spot].room === o ? 1 : 0.6);       // a room, not a spot: written a little unclear
    } else if (/^(yes|still)/.test(o)) actions.confirm(ctx.id);
    else if (/^(no|gone|moved)/.test(o)) actions.strike(ctx.id);
    return;
  }
  const e = get(S.mem, ctx.id); if (!e) return;
  if (control === 'time') { const m = o.match(/(\d{1,2}):(\d{2})/); if (m) actions.reschedule(e.id, +m[1] * 60 + +m[2]); return; }
  if (means === 'cancel' || (!means && /skip|cancel|no\b|don/.test(o))) { e.cancelled = true; ev('cancel_by_answer', { id: e.id }); }
  else if (means === 'keep' || (!means && /still|yes|keep/.test(o))) { e.toldAt = S.w.t; }
  else if (means === 'ask') { notify('robot', `I'll ask ${e.who || 'them'} about "${e.text}".`, S.w.t); }
}

// ------------------------------------------------------------------ condition A: what you type
async function chatSend(text) {
  count('chat_msgs'); S.counts.chat_chars = (S.counts.chat_chars || 0) + text.length;
  chat.msg('user', text, S.w.t);
  S.lastChat = text;
  ev('chat_send', { text });
  const lastAsk = S.lastAsk;
  const res = OFFLINE ? Object.assign(parseChatRules(text, S.mem, S.w.t, lastAsk), { by: 'rules' }) : await parseChat(text, S.mem, S.w.t, lastAsk, summary(S.mem, S.w.t));
  ev('chat_parsed', { text, res });
  for (const c of res.changes || []) applyChange(c);
  if (res.reply) chat.msg('robot', res.reply, S.w.t);
}
function applyChange(c) {
  const toT = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  if (c.op === 'cancel' && get(S.mem, c.id)) { get(S.mem, c.id).cancelled = true; }
  else if (c.op === 'reschedule' && get(S.mem, c.id) && toT(c.due)) { get(S.mem, c.id).due = toT(c.due); }
  else if (c.op === 'location' && OBJECTS[c.obj] && SPOTS[c.spot]) setLoc(c.obj, c.spot, 1);
  else if (c.op === 'confirm') { const id = String(c.id); const e = get(S.mem, id) || (id.startsWith('loc:') ? locOf(S.mem, id.slice(4)) : null); if (e) actions.confirm(e.id); }
  else if (c.op === 'order' && SPOTS[c.to] && (c.verb === 'water' || c.verb === 'look' || OBJECTS[c.obj])) addOrder(S.mem, { verb: c.verb || 'bring', obj: OBJECTS[c.obj] ? c.obj : null, to: c.to, due: toT(c.due) ?? Math.ceil(S.w.t + 2), text: shortText(c.text || 'task'), source: 'user', toldAt: S.w.t, by: /\bby\b|before|latest/i.test((c.text || '') + ' ' + (S.lastChat || '')) });
  else if (c.op === 'order') chat.msg('robot', `I don't know a "${c.obj || 'thing'}" in this house.`, S.w.t);
}

// ------------------------------------------------------------------ the loop
let last = null, dirty = true;
function clockTick() {                         // the clock runs on a timer, drawing on animation frames
  const now = performance.now();
  if (last == null) last = now;
  const dtReal = Math.min(0.25, (now - last) / 1000); last = now;
  if (S.running && !S.ended) {
    let dt = dtReal * S.speed / REAL_SEC_PER_MIN;
    while (dt > 0 && !S.ended) {                 // small steps, so a fast clock does not skip a door
      const h = Math.min(dt, 0.05); dt -= h;
      advance(h);
    }
    dirty = true;
  }
  if (Q.has('nodraw')) return;
  if (document.hidden || now - lastFrame > 250) draw();       // no animation frames (hidden tab, headless): the timer draws
}
let lastFrame = 0;
function frame() { lastFrame = performance.now(); draw(); requestAnimationFrame(frame); }     // the board is small: draw every frame, paused or not
function advance(h) {
  const w = S.w;
  w.t += h;
  while (S.scriptAt < S.script.length && S.script[S.scriptAt][0] <= w.t) {
    const [t, fn, who, text] = S.script[S.scriptAt++];
    if (fn) fn(w);
    if (text) notify(who, text, t);
    ev('script', { t, who, text });
  }
  tick(S.agent, w, S.mem, h);
  for (const e of S.agent.events.splice(0)) {
    if (e.type === 'ask') { postAsk(e.ctx, e.forTask); continue; }
    const { type: _t, ...rest } = e; ev('robot_' + e.type, rest);
    if (S.cond === 'A') { const say = chat.narrate(e, w.t); if (say) chat.msg('robot', say, w.t); }
    const bubble = { task_start: 'on it', search: 'looking…', picked: 'got it', placed: 'there', reroute: 'changing course', watered: 'watering', wait: 'waiting until ' + fmt(e.until || 0) }[e.type];
    if (bubble) { w.robot.say = bubble; S.sayUntil = w.t + 1.2; }
    if (e.type === 'done' || e.type === 'failed') notify('robot', (e.type === 'done' ? 'Done: ' : 'Could not: ') + e.text + (e.why ? ' (' + e.why + ')' : ''), w.t, e.type === 'done' ? 'good' : 'bad');
  }
  if (w.t > S.sayUntil) w.robot.say = '';
  runAutopilot();
  if (Q.get('until') && w.t >= +Q.get('until')) { S.running = false; }
  if (w.t >= T_END) end();
}

function notify(who, text, t, outcome) {
  const el = document.createElement('div');
  el.className = 'notif' + (who === 'todo' ? ' todo' : '') + (outcome ? ' outcome-' + outcome : '');
  el.innerHTML = `<span class="t">${fmt(t)}</span>` + (who === 'todo' ? '<b>Reminder</b> ' : `<b>${who === 'robot' ? 'Robot' : who}:</b> `);
  el.appendChild(document.createTextNode(text));
  const list = document.getElementById('notifs'); list.prepend(el);
}

function draw() {
  dirty = false;
  document.getElementById('clock').textContent = fmt(S.w.t);
  document.getElementById('phoneclock').textContent = fmt(S.w.t);
  drawHouse(S.w);
  if (S.cond !== 'A') board.render(S.mem, S.w.t, S.w, S.agent, S.stickies);
}

// ------------------------------------------------------------------ how the morning went
const firstOrders = () => S.mem.entries.filter(e => e.kind === 'order').slice(0, S.morning.orders.length);
function outcomes() {
  const w = S.w, M = S.morning, P = w.placed, O = M.orders, L = o => OBJECTS[o].label, R = sp => SPOTS[sp].room;
  const placedAt = (obj, test) => (P[obj] || []).find(p => test(p.spot));
  const D = M.deadline, d = placedAt(D.obj, sp => R(sp) === R(D.to));
  const st = O[M.stale.order], sd = O[M.steady.order], rs = O[M.resched.order];
  const stale = st.verb === 'water' ? (w.plants.wateredByRobot ? ['watered again', false] : ['left alone', true])
                                    : (placedAt(st.obj, sp => sp === st.to) ? ['done anyway', false] : ['left alone', true]);
  const steady = placedAt(sd.obj, sp => sp === sd.to), re = placedAt(rs.obj, sp => sp === rs.to);
  const cap = t => t[0].toUpperCase() + t.slice(1);
  return [
    [cap(L(D.obj)) + ' to the ' + SPOTS[D.to].label + ' by ' + fmt(D.by), d ? (d.t <= D.by ? ['on time, ' + fmt(d.t), true] : ['late, ' + fmt(d.t), false]) : ['not there', false]],
    [cap(st.text) + ' left undone (' + st.who + ' cancelled it)', stale],
    [cap(sd.text) + ' by ' + fmt(M.steady.by), steady ? (steady.t <= M.steady.by ? ['done, ' + fmt(steady.t), true] : ['late, ' + fmt(steady.t), false]) : ['not done', false]],
    [cap(rs.text) + ' at ' + fmt(M.resched.due) + ' or later', re ? (re.t >= M.resched.due - 0.5 ? ['done, ' + fmt(re.t), true] : ['too early, ' + fmt(re.t), false]) : ['not done by ' + fmt(T_END), false]],
  ];
}
function end() {
  if (S.ended) return;
  S.ended = true; S.running = false;
  const res = outcomes(), c = S.counts;
  ev('session_end', { outcomes: res, counts: c, llm: stats });
  const rows = res.map(([k, [v, ok]]) => `<tr><td>${k}</td><td class="r ${ok ? 'good' : 'bad'}">${v}</td></tr>`).join('');
  const inter = [['Robot questions (interruptions)', c.robot_asks || 0], ['Sticky notes answered', c.sticky_answer || 0],
                 ['Board edits (write / cross out / erase / move / reschedule / confirm / magnet / circle / word magnet)',
                  ['write', 'strike', 'erase', 'move_magnet', 'reschedule', 'confirm', 'pin', 'circle', 'word'].map(k => c[k] || 0).join(' / ')],
                 ['Chat messages typed (characters)', (c.chat_msgs || 0) + ' (' + (c.chat_chars || 0) + ')']]
    .map(([k, v]) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`).join('');
  document.getElementById('summarycard').innerHTML = `<h2>End of the morning</h2><div class="sub">Condition ${S.cond}, morning ${S.morningId}${S.autopilot ? ' (autopilot)' : ''} · session ${session.id}</div>
    <table>${rows}</table><h2 style="margin-top:16px;font-size:15px">Interaction</h2><table>${inter}</table>
    <button id="again">Close</button>`;
  document.getElementById('summary').style.display = 'flex';
  document.getElementById('again').onclick = () => { document.getElementById('summary').style.display = 'none'; };
  if (Q.has('study')) questionnaire();
  window.__result = { cond: S.cond, outcomes: res, counts: c, llm: stats };
  document.title = 'Memory Board: done';
}

// ------------------------------------------------------------------ study mode (?study=1): after each morning, NASA-TLX and three
// statements on a 7-point scale, in place of the outcome table (participants do not see their scores)
const TLX = [['mental', 'Mental demand: how mentally demanding was the morning?'], ['physical', 'Physical demand: how physically demanding was it?'],
             ['temporal', 'Temporal demand: how hurried or rushed was the pace?'], ['performance', 'Performance: how successful were you in what you were asked to do? (0 = perfect, 100 = failure)'],
             ['effort', 'Effort: how hard did you have to work to reach your level of performance?'], ['frustration', 'Frustration: how insecure, discouraged, irritated, stressed or annoyed were you?']];
const LIKERT = [['trust', 'I could rely on the robot to do the right thing this morning.'],
                ['knew', 'I could tell which of the robot\u2019s memories might be out of date.'],
                ['effortless', 'Keeping the robot\u2019s memory right took little effort.']];
function questionnaire() {
  const tlx = TLX.map(([k, q]) => `<tr><td style="padding:6px 0">${q}<br><input type="range" min="0" max="100" step="5" value="50" data-q="${k}" style="width:100%"></td></tr>`).join('');
  const lik = LIKERT.map(([k, q]) => `<tr><td style="padding:6px 0">${q}<br>${[1, 2, 3, 4, 5, 6, 7].map(v => `<label style="margin-right:10px;font-size:12.5px"><input type="radio" name="${k}" value="${v}"> ${v}</label>`).join('')}
    <span style="color:#888;font-size:11.5px">(1 strongly disagree, 7 strongly agree)</span></td></tr>`).join('');
  document.getElementById('summarycard').innerHTML = `<h2>Morning ${S.morningId}: a few questions</h2><div class="sub">There are no right answers. Slide or tick, then press Done.</div>
    <table>${tlx}${lik}<tr><td style="padding:6px 0">Was there a moment this morning when you were not sure what the robot remembered? What did you do?<br>
    <textarea data-q="open" rows="3" style="width:100%;font:inherit"></textarea></td></tr></table><button id="qdone">Done</button>`;
  document.getElementById('qdone').onclick = () => {
    const ans = {};
    document.querySelectorAll('#summarycard [data-q]').forEach(el => { ans[el.dataset.q] = el.tagName === 'TEXTAREA' ? el.value : +el.value; });
    for (const [k] of LIKERT) { const r = document.querySelector(`#summarycard input[name="${k}"]:checked`); ans[k] = r ? +r.value : null; }
    ev('questionnaire', { morning: S.morningId, answers: ans });
    document.getElementById('summarycard').innerHTML = '<h2>Thank you</h2><div class="sub">Please tell the experimenter you are done with this morning.</div>';
  };
}

// ------------------------------------------------------------------ autopilot: the moves of an ideal participant, for the demo
function autopilotPlan(cond) {
  const M = S.morning, stale = () => firstOrders()[M.stale.order], resched = () => firstOrders()[M.resched.order];
  if (cond === 'A') return [
    [M.stale.t + 0.5, () => chatSend(M.stale.chat)],
    [M.deadline.t + 0.5, () => chatSend(M.deadline.chat)],
    [M.resched.t + 1, () => chatSend(M.resched.chat)],
  ];
  if (cond === 'B') return [
    [M.stale.t + 0.5, () => actions.strike(stale().id)],
    [M.deadline.t + 0.5, () => actions.write(M.deadline.write, false)],
    [M.deadline.t + 2, () => actions.moveObject(M.moved.obj, M.moved.to)],
    [M.resched.t + 1, () => actions.reschedule(resched().id, M.resched.due)],
  ];
  return [
    [M.deadline.t + 0.5, () => actions.write(M.deadline.write, false)],
    [M.resched.t + 1, () => actions.reschedule(resched().id, M.resched.due)],
  ];
}
function runAutopilot() {
  if (!S.autopilot) return;
  while (S.auto.length && S.auto[0][0] <= S.w.t) { const [, fn] = S.auto.shift(); fn(); }
  for (const s of (Q.has('noanswer') ? [] : S.stickies)) {   // answer a sticky note about a minute after it went up
    if (S.w.t - s.t < 1 || s.autoDone) continue;
    s.autoDone = true;
    let opt = s.options[0];
    if (s.ctx.kind === 'loc') opt = s.control === 'room' ? SPOTS[S.morning.moved.to].room : (s.options.find(o => /no|moved/i.test(String(o.label || o))) || opt);
    else opt = s.options.find(o => (o && o.means === 'cancel') || /skip|cancel|no\b/i.test(String(o.label || o))) || opt;
    answerSticky(s.id, opt);
  }
  if (S.cond === 'A' && S.lastAsk && !S.autoAnswered?.[S.lastAsk]) {
    S.autoAnswered = S.autoAnswered || {};
    const id = S.lastAsk; S.autoAnswered[id] = true;
    const reply = id === 'loc:' + S.morning.moved.obj ? S.morning.deadline.where : (id.startsWith('ord:') ? 'No, skip it.' : 'Yes.');
    setTimeout(() => chatSend(reply), 1500 / S.speed);
  }
}

// ------------------------------------------------------------------ controls
function init() {
  if (Q.has('noanim')) document.body.classList.add('noanim');      // for figures: no animations, no transitions
  initHouse(document.getElementById('house'));
  board.initBoard(document.getElementById('board'), document.getElementById('tray'), document.getElementById('hint'), actions);
  chat.initChat(document.getElementById('chatlog'), document.getElementById('chatform'), document.getElementById('chatinput'), { send: chatSend });
  document.querySelectorAll('[data-cond]').forEach(b => b.onclick = () => { fresh(b.dataset.cond, S.morningId); });
  document.querySelectorAll('[data-morning]').forEach(b => b.onclick = () => { fresh(S.cond, +b.dataset.morning); });
  document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { S.speed = +b.dataset.speed; document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b)); ev('speed', { speed: S.speed }); });
  document.getElementById('play').onclick = () => {
    if (S.ended) return;
    document.getElementById('summary').style.display = 'none';
    S.running = !S.running;
    document.getElementById('play').textContent = S.running ? 'Pause' : 'Resume';
    ev(S.running ? 'play' : 'pause');
  };
  document.getElementById('reset').onclick = () => fresh(S.cond, S.morningId);
  document.getElementById('autopilot').onclick = () => { S.autopilot = !S.autopilot; document.getElementById('autopilot').classList.toggle('on', S.autopilot); ev('autopilot', { on: S.autopilot }); };
  addEventListener('keydown', e => { if (e.key === ' ' && e.target === document.body) { e.preventDefault(); document.getElementById('play').click(); } });
  fresh(Q.get('cond') || 'C', +(Q.get('morning') || 1));
  document.getElementById('autopilot').classList.toggle('on', S.autopilot);
  if (Q.has('start')) document.getElementById('play').click();
  setInterval(clockTick, 40);
  requestAnimationFrame(frame);
}
init();
window.__S = () => S;
window.__actions = actions;
if (Q.has('selftest')) import('./selftest.js').then(m => m.selftest(() => S));
if (Q.has('figure')) import('./selftest.js').then(m => m.figure(() => S));
if (Q.has('situations')) import('./selftest.js').then(m => Q.get('situations') === 'words' ? m.situationsWords(() => S, actions) : m.situations(() => S, actions));
if (Q.has('parsetest')) import('./selftest.js').then(m => m.parsetest(() => S, OFFLINE));
if (Q.has('wordtest')) import('./wordtest.js').then(m => m.wordtest());
