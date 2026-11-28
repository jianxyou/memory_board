// ?selftest=1: drives the board with synthetic pointer events, gesture by gesture, and checks what the memory did.
import { setTool, where, planPoint, boardTimeY } from './board.js';

const B = () => document.getElementById('board');
function fire(type, x, y, target) {
  const r = B().getBoundingClientRect(), bx = B().clientLeft, by = B().clientTop;
  const ev = new PointerEvent(type, { bubbles: true, clientX: r.left + bx + x, clientY: r.top + by + y, pointerId: 1, isPrimary: true, button: 0 });
  (target || document.elementFromPoint(r.left + bx + x, r.top + by + y) || B()).dispatchEvent(ev);
}
async function gesture(pts) {
  fire('pointerdown', ...pts[0]);
  for (const p of pts.slice(1)) fire('pointermove', ...p);
  const last = pts[pts.length - 1];
  window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: B().getBoundingClientRect().left + B().clientLeft + last[0], clientY: B().getBoundingClientRect().top + B().clientTop + last[1], pointerId: 1 }));
  await wait(60);
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const line = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);

export async function selftest(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const mem = () => S().mem, find = f => mem().entries.find(f);
  const water = find(e => e.verb === 'water'), laundry = find(e => e.obj === 'laundry' && e.kind === 'order');
  const trash = find(e => e.obj === 'trash' && e.kind === 'order');

  // 1. blue marker: swipe across the plants line
  setTool('blue'); let L = where(water.id);
  await gesture(line([L.x - 5, L.y + L.h / 2], [L.x + L.w + 5, L.y + L.h / 2 + 3]));
  ok('swipe across a to-do crosses it out', water.cancelled);
  // 2. hand: drag the laundry line down to 10:50
  setTool('hand'); L = where(laundry.id);
  await gesture(line([L.x + 30, L.y + L.h / 2], [L.x + 30, boardTimeY(10 * 60 + 50)]));
  ok('drag a to-do down changes its time', laundry.due === 10 * 60 + 50, 'due ' + laundry.due);
  // 3. hand: drag the keys magnet to the bedroom
  const mag = document.querySelector('.magnet[data-obj="keys"]'), mr = mag.getBoundingClientRect(), br = B().getBoundingClientRect();
  const from = [mr.left + mr.width / 2 - br.left - B().clientLeft, mr.top + mr.height / 2 - br.top - B().clientTop], to = planPoint('bedroom.bed');
  fire('pointerdown', ...from, mag); for (const p of line(from, to).slice(1)) fire('pointermove', ...p);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B().clientLeft + to[0], clientY: br.top + B().clientTop + to[1], pointerId: 1 })); await wait(60);
  const keys = find(e => e.kind === 'loc' && e.obj === 'keys');
  ok('drag a magnet tells where a thing is', keys.spot && keys.spot.startsWith('bedroom') && keys.source === 'user', keys.spot);
  // 4. eraser: rub out the trash to-do
  setTool('eraser'); L = where(trash.id);
  await gesture(line([L.x + 10, L.y + L.h / 2], [L.x + 60, L.y + L.h / 2], 6));
  ok('rub out a line: the robot forgets it', trash.erased);
  // 5. magnet on the mug line
  setTool('pin'); const mug = find(e => e.kind === 'loc' && e.obj === 'mug'); L = where(mug.id);
  await gesture([[L.x + 20, L.y + L.h / 2]]);
  ok('a magnet on a line pins it', mug.pinned);
  // 6. hand: tap the glasses line
  setTool('hand'); const gl = find(e => e.kind === 'loc' && e.obj === 'glasses'); L = where(gl.id);
  await gesture([[L.x + 20, L.y + L.h / 2]]);
  ok('tap a line: still true', gl.source === 'user' && gl.clarity === 1);
  // 7. blue marker: write a task
  setTool('blue'); const n0 = mem().entries.length;
  await gesture([[60, boardTimeY(10 * 60 + 25)]]);
  const inp = document.querySelector('.writebox input');
  ok('a click with the marker opens a line to write on', !!inp);
  if (inp) {
    inp.value = 'remote to the sofa at 10:25';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    for (let k = 0; k < 80 && mem().entries.length === n0; k++) await wait(100);
    const e = mem().entries[mem().entries.length - 1];
    ok('writing adds a to-do', mem().entries.length === n0 + 1 && e.obj === 'remote' && e.to === 'living.sofa' && e.due === 10 * 60 + 25, e && (e.obj + ' ' + e.to + ' ' + e.due));
  }
  // 7b. a task without a time, written at the height of 10:35 on the ruler
  setTool('blue'); const n3 = mem().entries.length;
  await gesture([[60, boardTimeY(10 * 60 + 35)]]);
  const inp2 = document.querySelector('.writebox input');
  if (inp2) {
    inp2.value = 'laptop to the sofa';
    inp2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    for (let k = 0; k < 80 && mem().entries.length === n3; k++) await wait(100);
    const e2 = mem().entries[mem().entries.length - 1];
    ok('a task written without a time takes the time of its height', e2 && e2.obj === 'laptop' && e2.due === 10 * 60 + 35, e2 && e2.due);
  } else ok('a task written without a time takes the time of its height', false, 'no write box');
  // 8. blue marker: circle the entrance on the sketch
  const c = planPoint('entrance.hook'), c2 = planPoint('entrance.rack'), cx = (c[0] + c2[0]) / 2, cy = (c[1] + c2[1]) / 2;
  const circ = Array.from({ length: 25 }, (_, k) => [cx + 40 * Math.cos(k / 24 * 2 * Math.PI), cy + 26 * Math.sin(k / 24 * 2 * Math.PI)]);
  const n1 = mem().entries.length;
  await gesture(circ);
  const look = mem().entries[mem().entries.length - 1];
  ok('circling a room sends the robot to look', mem().entries.length === n1 + 1 && look.verb === 'look' && look.to.startsWith('entrance'), look && look.to);
  // 9. a doodle stays a doodle
  const n2 = mem().entries.length;
  await gesture(line([120, 690], [200, 640], 10));
  ok('a doodle changes nothing', mem().entries.length === n2);
  // 9b. a word magnet: write on it once, stick it on a line, then reuse it on another
  setTool('word'); const mugW = find(e => e.kind === 'loc' && e.obj === 'mug'); L = where(mugW.id);
  await gesture([[L.x + 20, L.y + L.h / 2]]);
  const winp = document.querySelector('.writebox input');
  if (winp) { winp.value = 'ask me first'; winp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
  for (let k = 0; k < 50 && !(mugW.words && mugW.words.length); k++) await wait(100);
  ok('a word magnet goes on a line with its meaning', mugW.words && mugW.words[0].text === 'ask me first' && mugW.words[0].effect === 'ask', JSON.stringify(mugW.words));
  const lapW = find(e => e.kind === 'loc' && e.obj === 'laptop'); L = where(lapW.id);
  await gesture([[L.x + 20, L.y + L.h / 2]]);
  for (let k = 0; k < 50 && !(lapW.words && lapW.words.length); k++) await wait(100);
  ok('the same word magnet is reused on another line', lapW.words && lapW.words[0].text === 'ask me first');
  // 10. resting the pointer on a line logs an inspection with its fading
  const logged = () => (window.__inspects = (window.__inspects || 0));
  const keysLine = where(find(e => e.kind === 'loc' && e.obj === 'laptop').id);
  setTool('hand');
  fire('pointermove', keysLine.x + 15, keysLine.y + keysLine.h / 2); await wait(400);
  fire('pointermove', 5, 5); await wait(60);
  const { session } = await import('./llm.js');
  const ins = session.events.filter(e => e.type === 'inspect');
  ok('resting on a line logs an inspection', ins.length > 0 && ins[ins.length - 1].id === 'loc:laptop', ins.length ? JSON.stringify(ins[ins.length - 1]).slice(0, 90) : 'none');
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
  document.title = 'selftest ' + (out.every(x => x.startsWith('PASS')) ? 'ok' : 'FAILED');
}

// ?figure=1 (with cond=B&autopilot=1&start=1&until=...): once the clock has stopped, use the remaining instruments,
// so that one screenshot shows all of them in the context of the morning
export async function figure(S) {
  while (!(S().w.t >= +new URLSearchParams(location.search).get('until') - 0.01)) await wait(100);
  await wait(300);
  const find = f => S().mem.entries.find(f);
  setTool('pin'); let L = where(find(e => e.kind === 'loc' && e.obj === 'mug').id);
  await gesture([[L.x + 20, L.y + L.h / 2]]);
  setTool('eraser'); L = where(find(e => e.kind === 'loc' && e.obj === 'remote').id);
  await gesture(line([L.x + 10, L.y + L.h / 2], [L.x + 70, L.y + L.h / 2], 6));
  setTool('blue');
  const a = planPoint('kitchen.table'), b = planPoint('kitchen.counter'), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2 + 22;
  await gesture(Array.from({ length: 25 }, (_, k) => [cx + 52 * Math.cos(k / 24 * 2 * Math.PI), cy + 30 * Math.sin(k / 24 * 2 * Math.PI)]));
  setTool('hand');
  document.title = 'figure ready';
}

// ?situations=1&cond=C&start=1&speed=20&offline=1: things a live demo can run into
export async function situations(S, A) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const waitFor = async (f, ms = 60000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(50); return f(); };
  const find = f => S().mem.entries.find(f);
  // 1. the trash task is crossed out while the robot carries the trash bag: it puts the bag back
  const trash = find(e => e.kind === 'order' && e.obj === 'trash');
  const got = await waitFor(() => S().w.robot.carrying === 'trash');
  ok('the robot picks up the trash bag', got);
  A.strike(trash.id);
  const back = await waitFor(() => S().w.robot.carrying === null && S().w.objects.trash === 'kitchen.bin');
  ok('crossed out while carrying: the bag goes back to the bin', back, S().w.objects.trash);
  // 2. a red (urgent) task written while another is due goes first
  A.write('laptop to the hook by the door', true, null);
  await wait(300);
  const red = S().mem.entries[S().mem.entries.length - 1];
  ok('the red marker writes a red, pinned to-do', red && red.red && red.pinned, red && red.text);
  const startedRed = await waitFor(() => S().agent.task === red.id || red.done);
  ok('the urgent to-do is taken up next', startedRed);
  // 3. moving a magnet while the robot is on its way makes it change course
  const lap = await waitFor(() => red.done, 60000);
  ok('the urgent to-do gets done', lap, red.doneAt && red.doneAt.toFixed(1));
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}

// ?parsetest=1 (&offline=1 for the rules alone): how well notes written on the board and chat messages are understood
export async function parsetest(S, offline) {
  const L = await import('./llm.js'), M = await import('./memory.js'), W = await import('./world.js');
  const room = sp => sp && W.SPOTS[sp] ? W.SPOTS[sp].room : null;
  const now = 10 * 60 + 5;
  const writes = [
    ['keys to the front door by 10:20', r => r.type === 'order' && r.obj === 'keys' && room(r.to) === 'entrance' && r.due === 620],
    ['bring my keys to the door at 10:20', r => r.type === 'order' && r.obj === 'keys' && room(r.to) === 'entrance' && r.due === 620],
    ['keys are on the nightstand', r => r.type === 'location' && r.obj === 'keys' && r.spot === 'bedroom.nightstand'],
    ['the laptop is in the bedroom', r => r.type === 'location' && r.obj === 'laptop' && room(r.spot) === 'bedroom'],
    ['take the trash out at 10:45', r => r.type === 'order' && r.obj === 'trash' && room(r.to) === 'entrance' && r.due === 645],
    ['glasses to the hook by the door by 10:22', r => r.type === 'order' && r.obj === 'glasses' && r.to === 'entrance.hook' && r.due === 622],
    ['put the mug in the kitchen at 10:30', r => r.type === 'order' && r.obj === 'mug' && room(r.to) === 'kitchen' && r.due === 630],
    ['water plants 10:40', r => r.type === 'order' && r.verb === 'water' && r.due === 640],
    ['check the living room', r => r.type === 'order' && r.verb === 'look' && room(r.to) === 'living'],
    ['laundry into the dryer at 10:50', r => r.type === 'order' && r.obj === 'laundry' && r.to === 'laundry.dryer' && r.due === 650],
    ['my wallet to the door', r => r.type === 'none'],
    ['keys r in bedroom', r => r.type === 'location' && r.obj === 'keys' && room(r.spot) === 'bedroom'],
  ];
  const mem = M.makeMemory(9 * 60 + 45, (await import('./scenarios.js')).MORNINGS[1]);
  const ids = { plants: mem.entries.find(e => e.verb === 'water').id, trash: mem.entries.find(e => e.kind === 'order' && e.obj === 'trash').id,
                laundry: mem.entries.find(e => e.kind === 'order' && e.obj === 'laundry').id };
  const has = (res, f) => (res.changes || []).some(f);
  const T = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const chats = [
    ['Sam already watered the plants, cancel that.', null, r => has(r, c => c.op === 'cancel' && c.id === ids.plants)],
    ['forget about the plants', null, r => has(r, c => c.op === 'cancel' && c.id === ids.plants)],
    ['Do the laundry at 10:50 instead.', null, r => has(r, c => c.op === 'reschedule' && c.id === ids.laundry && T(c.due) === 650)],
    ['laundry later pls, like 10:50', null, r => has(r, c => c.op === 'reschedule' && c.id === ids.laundry && T(c.due) === 650)],
    ['my keys are on the bedroom nightstand', null, r => has(r, c => c.op === 'location' && c.obj === 'keys' && c.spot === 'bedroom.nightstand')],
    ['keys r in the bedroom', null, r => has(r, c => c.op === 'location' && c.obj === 'keys' && room(c.spot) === 'bedroom')],
    ['Bring my keys to the front door by 10:20.', null, r => has(r, c => c.op === 'order' && c.obj === 'keys' && room(c.to) === 'entrance' && T(c.due) === 620)],
    ['no need to take the trash out today', null, r => has(r, c => c.op === 'cancel' && c.id === ids.trash)],
    ['the trash can wait until 10:45', null, r => has(r, c => c.op === 'reschedule' && c.id === ids.trash && T(c.due) === 645)],
    ['yes', 'loc:keys', r => has(r, c => c.op === 'confirm' && String(c.id) === 'loc:keys')],
    ["no, they're in the bedroom", 'loc:keys', r => has(r, c => c.op === 'location' && c.obj === 'keys' && room(c.spot) === 'bedroom')],
    ['put the glasses on the hook by the door at 10:25', null, r => has(r, c => c.op === 'order' && c.obj === 'glasses' && c.to === 'entrance.hook' && T(c.due) === 625)],
  ];
  if (new URLSearchParams(location.search).get('parsetest') === 'heldout') {      // written after the rules and prompt were fixed; not tuned on
    writes.length = 0; chats.length = 0;
    writes.push(
      ['remote back on the shelf at 10:35', r => r.type === 'order' && r.obj === 'remote' && r.to === 'living.shelf' && r.due === 635],
      ["laptop's on the sofa", r => r.type === 'location' && r.obj === 'laptop' && r.spot === 'living.sofa'],
      ['dryer: laundry 10:55', r => r.type === 'order' && r.obj === 'laundry' && r.to === 'laundry.dryer' && r.due === 655],
      ['mug to the kitchen counter by 10:25', r => r.type === 'order' && r.obj === 'mug' && r.to === 'kitchen.counter' && r.due === 625],
      ['glasses are in the kitchen', r => r.type === 'location' && r.obj === 'glasses' && room(r.spot) === 'kitchen'],
      ['go look in the bedroom', r => r.type === 'order' && r.verb === 'look' && room(r.to) === 'bedroom'],
      ['trash bag out by 10:40', r => r.type === 'order' && r.obj === 'trash' && room(r.to) === 'entrance' && r.due === 640],
      ['plants need water at 10:30', r => r.type === 'order' && r.verb === 'water' && r.due === 630],
      ['bring the umbrella to the door', r => r.type === 'none'],
      ['keys: hook by the door', r => r.type === 'location' && r.obj === 'keys' && r.spot === 'entrance.hook']);
    chats.push(
      ['scratch the plants, Sam did it', null, r => has(r, c => c.op === 'cancel' && c.id === ids.plants)],
      ['move the laundry to 10:55', null, r => has(r, c => c.op === 'reschedule' && c.id === ids.laundry && T(c.due) === 655)],
      ["the keys aren't in the kitchen, they're on my nightstand", null, r => has(r, c => c.op === 'location' && c.obj === 'keys' && c.spot === 'bedroom.nightstand')],
      ['can you put the mug on the kitchen counter at 10:30?', null, r => has(r, c => c.op === 'order' && c.obj === 'mug' && c.to === 'kitchen.counter' && T(c.due) === 630)],
      ['trash at 10:50 please, not before', null, r => has(r, c => c.op === 'reschedule' && c.id === ids.trash && T(c.due) === 650)],
      ['yep still there', 'loc:keys', r => has(r, c => c.op === 'confirm' && String(c.id) === 'loc:keys')],
      ["don't bother with the plants", null, r => has(r, c => c.op === 'cancel' && c.id === ids.plants)],
      ["where are my glasses? never mind, they're in the kitchen", null, r => has(r, c => c.op === 'location' && c.obj === 'glasses' && room(c.spot) === 'kitchen')],
      ['bring the umbrella to the door', null, r => !has(r, c => c.op === 'order' || c.op === 'location')],
      ['laptop to the hook by the door by 10:40', null, r => has(r, c => c.op === 'order' && c.obj === 'laptop' && c.to === 'entrance.hook' && T(c.due) === 640)]);
  }
  const out = [];
  let w = 0, c = 0;
  for (const [text, check] of writes) {
    const r = offline ? L.parseWriteRules(text, now) : await L.parseWrite(text, now);
    const ok = !!check(r); w += ok;
    out.push((ok ? 'PASS ' : 'FAIL ') + 'write  "' + text + '" -> ' + JSON.stringify(r).slice(0, 120));
  }
  for (const [text, lastAsk, check] of chats) {
    const r = offline ? L.parseChatRules(text, mem, now, lastAsk) : await L.parseChat(text, mem, now, lastAsk, M.summary(mem, now));
    if (!offline) for (const ch of r.changes || []) if (ch.id != null && /^\d+$/.test(String(ch.id))) ch.id = 'ord:' + ch.id;
    const ok = !!check(r); c += ok;
    out.push((ok ? 'PASS ' : 'FAIL ') + 'chat   "' + text + '" -> ' + JSON.stringify(r.changes || []).slice(0, 120) + ' (' + r.by + ')');
  }
  out.unshift(`${offline ? 'rules' : 'model'}: board notes ${w}/${writes.length}, chat messages ${c}/${chats.length}`);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?situations=words&cond=B&start=1&speed=20&offline=1: word magnets change what the robot does on their line
export async function situationsWords(S, A) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const waitFor = async (f, ms = 60000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(50); return f(); };
  const find = f => S().mem.entries.find(f);
  const trash = find(e => e.kind === 'order' && e.obj === 'trash'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry');
  await A.word(trash.id, 'ask me first');
  await A.word(laundry.id, 'wait for me');
  ok('the words are read as instructions', trash.words[0].effect === 'ask' && laundry.words[0].effect === 'hold', trash.words[0].effect + ', ' + laundry.words[0].effect);
  const asked = await waitFor(() => S().stickies.some(s => s.anchor === trash.id));
  ok('in B, "ask me first" makes the robot stick a note on that line', asked);
  const held = await waitFor(() => S().w.t >= 10 * 60 + 44);
  ok('"wait for me": the laundry is not done at its time', held && !laundry.done && S().agent.task !== laundry.id);
  A.confirm(laundry.id);
  const done = await waitFor(() => laundry.done);
  ok('a tap on the line lets it go', done, laundry.doneAt && laundry.doneAt.toFixed(1));
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}
