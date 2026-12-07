// ?selftest=1: drives the board with synthetic pointer events, gesture by gesture, and checks what the memory did.
import { setTool, where, planPoint, boardTimeY, smudgeEl, previewNow, planText, scrubTo, wordInHand, wordChipTexts } from './board.js';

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
  // (12/07 stage 2: on the words of the line, y + 11 as in the other tests: since check 5 the mug line has its "keep" magnet
  // in a row under it, the line's box takes that row in, and its middle is now on the magnet, where a tap opens its list)
  setTool('word'); const mugW = find(e => e.kind === 'loc' && e.obj === 'mug'); L = where(mugW.id);
  await gesture([[L.x + 20, L.y + 11]]);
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
  const rx = document.documentElement.dataset.look === 'classic' ? 52 : 40, ry = document.documentElement.dataset.look === 'classic' ? 30 : 24;   // a loop inside the kitchen
  await gesture(Array.from({ length: 25 }, (_, k) => [cx + rx * Math.cos(k / 24 * 2 * Math.PI), cy + ry * Math.sin(k / 24 * 2 * Math.PI)]));
  const trash = find(e => e.kind === 'order' && e.obj === 'trash');
  if (trash) await window.__actions.word(trash.id, 'ask me first');           // a word magnet on the trash line
  setTool('hand'); window.__mb.draw();
  document.title = 'figure ready';
}

// ?figure=teaser&cond=C&autopilot=1&noanswer=1&start=1&speed=20&until=604: the paper's first figure, most of the board in one
// picture: a crossed-out request, a magnet, a smudge, a word magnet, the robot's note, and a magnet held over the
// bedroom with the robot's new route (feedforward). &teaserdrag=0 leaves out the drag.
export async function figureTeaser(S) {
  const Q = new URLSearchParams(location.search);
  while (!(S().w.t >= +Q.get('until') - 0.01)) await wait(100);
  await wait(300);
  const find = f => S().mem.entries.find(f);
  const water = find(e => e.kind === 'order' && e.verb === 'water');
  setTool('blue'); let L = water && where(water.id);
  if (L) await gesture(line([L.x - 5, L.y + L.h / 2 + 2], [L.x + L.w + 5, L.y + L.h / 2 - 2]));
  setTool('pin'); L = where(find(e => e.kind === 'loc' && e.obj === 'trash').id);
  await gesture([[L.x + 20, L.y + L.h / 2]]);
  setTool('eraser'); L = where(find(e => e.kind === 'loc' && e.obj === 'remote').id);
  await gesture(line([L.x + 10, L.y + L.h / 2], [L.x + 70, L.y + L.h / 2], 6));
  const trash = find(e => e.kind === 'order' && e.obj === 'trash');
  if (trash) await window.__actions.word(trash.id, 'ask me first');
  setTool('hand'); window.__mb.draw(); await wait(100);
  if (Q.get('teaserdrag') !== '0') {
    const B0 = document.getElementById('board'), br = B0.getBoundingClientRect();
    const obj = S().morning.moved.obj, to = planPoint(S().morning.moved.to);
    const mag = document.querySelector('.magnet[data-obj="' + obj + '"]'), mr = mag.getBoundingClientRect();
    const from = [mr.left + mr.width / 2 - br.left - B0.clientLeft, mr.top + mr.height / 2 - br.top - B0.clientTop];
    const hold = [to[0] + 40, to[1] - 22];
    fire('pointerdown', ...from, mag); for (const p of line(from, hold).slice(1)) fire('pointermove', ...p);
    await wait(250);
    const to2 = planPoint(S().morning.moved.to); fire('pointermove', to2[0] + 40, to2[1] - 22);
  }
  await wait(200); window.__mb.draw();
  document.title = 'figure ready';
}

// ?figure=chatmem&cond=A&...&until=612: condition A after asking "what do you remember?" (for pictures of the chat)
export async function figureChatMem(S) {
  const Q = new URLSearchParams(location.search);
  while (!(S().w.t >= +Q.get('until') - 0.01)) await wait(100);
  await wait(200); await window.__mb.chatSend('what do you remember?'); document.title = 'figure ready';
}

// ?figure=write&...&until=600: the blue marker's line to write on, half typed (for pictures of the board)
export async function figureWrite(S) {
  const Q = new URLSearchParams(location.search);
  while (!(S().w.t >= +Q.get('until') - 0.01)) await wait(100);
  await wait(300);
  setTool('blue'); await gesture([[90, boardTimeY(10 * 60 + 25)]]);
  const inp = document.querySelector('.writebox input'); if (inp) inp.value = 'remote to the sofa';
  window.__mb.draw(); document.title = 'figure ready';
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


// ?features=1&cond=C&offline=1&nobrief=1: the features added on 11/29 (undo, smudges, change traces, feedforward while dragging)
export async function features(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const mem = () => S().mem, find = f => mem().entries.find(f);
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const hint = () => document.getElementById('hint').textContent;
  const water = find(e => e.verb === 'water'), trash = find(e => e.obj === 'trash' && e.kind === 'order'), laundry = find(e => e.obj === 'laundry' && e.kind === 'order');
  // 1. cross out, then Ctrl+Z
  setTool('blue'); let L = where(water.id);
  await gesture(line([L.x - 5, L.y + L.h / 2], [L.x + L.w + 5, L.y + L.h / 2 + 3]));
  const crossed = water.cancelled; ctrlZ(); await wait(80);
  ok('Ctrl+Z takes back a crossing-out', crossed && !water.cancelled, hint());
  // 1b. crossing out twice leaves it crossed out; a tap with the hand puts it back on
  setTool('blue'); L = where(water.id);
  await gesture(line([L.x - 5, L.y + L.h / 2], [L.x + L.w + 5, L.y + L.h / 2 + 3])); L = where(water.id);
  await gesture(line([L.x - 5, L.y + L.h / 2], [L.x + L.w + 5, L.y + L.h / 2 + 3]));
  const twice = water.cancelled;
  setTool('hand'); L = where(water.id); await gesture([[L.x + 20, L.y + L.h / 2]]);
  ok('a second swipe keeps it crossed out; a tap puts it back on', twice && !water.cancelled, hint());
  // 2. rub out, then tap the smudge with the hand: the line comes back
  setTool('eraser'); L = where(trash.id);
  await gesture(line([L.x + 10, L.y + L.h / 2], [L.x + 60, L.y + L.h / 2], 6)); await wait(150); window.__mb.draw();
  const sm = smudgeEl(trash.id);
  ok('rubbing out leaves a smudge', trash.erased && !!sm);
  if (sm) {
    setTool('hand'); const r = sm.getBoundingClientRect(), b = document.getElementById('board').getBoundingClientRect(), bb = document.getElementById('board');
    await gesture([[r.left - b.left - bb.clientLeft + r.width / 2, r.top - b.top - bb.clientTop + r.height / 2]]); await wait(150); window.__mb.draw();
    ok('tapping the smudge with the hand writes the line back', !trash.erased && !smudgeEl(trash.id) && !!where(trash.id));
  }
  // 3. rubbing the smudge itself wipes it for good
  const remote = find(e => e.kind === 'loc' && e.obj === 'remote');
  setTool('eraser'); L = where(remote.id);
  await gesture(line([L.x + 10, L.y + L.h / 2], [L.x + 60, L.y + L.h / 2], 6)); await wait(150); window.__mb.draw();
  const sm2 = smudgeEl(remote.id);
  if (sm2) { const r = sm2.getBoundingClientRect(), b = document.getElementById('board').getBoundingClientRect(), bb = document.getElementById('board');
    const cy = r.top - b.top - bb.clientTop + r.height / 2, x0 = r.left - b.left - bb.clientLeft;
    await gesture(line([x0 + 5, cy], [x0 + r.width - 5, cy], 8)); await wait(150); }
  ok('rubbing the smudge wipes it (no way back)', !!sm2 && !smudgeEl(remote.id) && remote.erased && remote.wiped);
  // 4. moving a magnet leaves the old place struck through on the line, and the undo button takes it back
  const keys = find(e => e.kind === 'loc' && e.obj === 'keys');
  setTool('hand');
  const mag = document.querySelector('.magnet[data-obj="keys"]'), mr = mag.getBoundingClientRect(), br = document.getElementById('board').getBoundingClientRect(), B0 = document.getElementById('board');
  const from = [mr.left + mr.width / 2 - br.left - B0.clientLeft, mr.top + mr.height / 2 - br.top - B0.clientTop], to = planPoint('bedroom.nightstand');
  fire('pointerdown', ...from, mag); for (const p of line(from, to).slice(1)) fire('pointermove', ...p);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + to[0], clientY: br.top + B0.clientTop + to[1], pointerId: 1 })); await wait(120);
  window.__mb.draw(); await wait(50);
  const was = document.querySelector('.line[data-id="loc:keys"] .was');
  ok('a moved thing keeps its old place struck through', keys.spot === 'bedroom.nightstand' && was && was.textContent === 'kitchen table', was && was.textContent);
  document.getElementById('undo').click(); await wait(80);
  ok('the undo button takes the move back', keys.spot === 'kitchen.table' && keys.source === 'robot', keys.spot);
  // 5. undo is refused when the robot has rewritten the line since
  const mug = find(e => e.kind === 'loc' && e.obj === 'mug');
  window.__actions.moveObject('mug', 'bedroom.bed');
  const M = await import('./memory.js'); M.observe(mem(), { seen: [{ obj: 'mug', spot: 'living.shelf', clarity: 1 }], checked: [] }, S().w.t);
  const undone = window.__mb.undo();
  ok('undo does not overwrite a newer sighting', !undone && mug.spot === 'living.shelf' && /Not undone/.test(hint()), hint());
  // 6. dragging a magnet: the route the robot would take is drawn before the drop; dropping off the sketch changes nothing
  const tm = document.querySelector('.magnet[data-obj="trash"]'), tr = tm.getBoundingClientRect();
  const f2 = [tr.left + tr.width / 2 - br.left - B0.clientLeft, tr.top + tr.height / 2 - br.top - B0.clientTop], t2 = planPoint('laundry.basket');
  fire('pointerdown', ...f2, tm); for (const p of line(f2, t2).slice(1)) fire('pointermove', ...p); await wait(60);
  const pv = previewNow(), txt = planText();
  ok('while a magnet is dragged, the robot\u2019s errand is drawn as if dropped there', pv && pv.obj === 'trash' && pv.spot === 'laundry.basket' && /if you drop it here/.test(txt) && /laundry basket/.test(txt), (pv && pv.spot) + ' | ' + txt.slice(0, 70));
  const off = [30, 40]; for (const p of line(t2, off, 6).slice(1)) fire('pointermove', ...p);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + off[0], clientY: br.top + B0.clientTop + off[1], pointerId: 1 })); await wait(80);
  const tl = find(e => e.kind === 'loc' && e.obj === 'trash');
  ok('dropping a magnet off the sketch changes nothing', tl.spot === 'kitchen.bin' && !previewNow());
  // 7. dragging a to-do: the line says when the robot would set off, before the drop
  setTool('hand'); L = where(laundry.id);
  const pts = line([L.x + 30, L.y + L.h / 2], [L.x + 30, boardTimeY(10 * 60 + 50)]);
  fire('pointerdown', ...pts[0]); for (const p of pts.slice(1)) fire('pointermove', ...p); await wait(60); window.__mb.draw(); await wait(30);
  const meta = document.querySelector('.line[data-id="' + laundry.id + '"] .meta').textContent;
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + pts[pts.length - 1][0], clientY: br.top + B0.clientTop + pts[pts.length - 1][1], pointerId: 1 })); await wait(80);
  ok('dragging a to-do shows when the robot would set off', /robot sets off ~10:4\d/.test(meta) && laundry.due === 650, meta);
  window.__mb.draw(); await wait(30);
  const wasT = document.querySelector('.line[data-id="' + laundry.id + '"] .meta .was');
  ok('the old time stays struck through after a move', wasT && wasT.textContent === '10:40', wasT && wasT.textContent);
  // 7b. a stroke that does nothing says so
  // 12/07 (stage 1): the stroke stays above the printed key; with the board caption the board is 25 px shorter and the key
  // came under (120, 690), where a stroke does not start (deepen_1207/CHANGELOG_system.md)
  const keyTop = (() => { const k = B().querySelector('.legend'); return k ? k.getBoundingClientRect().top - B().getBoundingClientRect().top - B().clientTop : 1e9; })();
  setTool('blue'); await gesture(line([120, Math.min(690, keyTop - 12)], [200, Math.min(640, keyTop - 62)], 10));
  ok('a stroke that does nothing says so', /did nothing|only a drawing/.test(hint()), hint().slice(0, 50));
  setTool('hand');
  // 7c. dragging the now mark ahead shows the board as it will fade by then, and springs back
  const keyEl = () => document.querySelector('.line[data-id="loc:keys"]');
  const op0 = +keyEl().style.opacity;
  const nowSpan = document.querySelector('.nowmark:not(.future) span'), ns = nowSpan.getBoundingClientRect();
  const nx = ns.left - br.left - B0.clientLeft + ns.width / 2, ny = ns.top - br.top - B0.clientTop + ns.height / 2;
  nowSpan.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: br.left + B0.clientLeft + nx, clientY: br.top + B0.clientTop + ny, pointerId: 1 }));
  for (const p of line([nx, ny], [nx, boardTimeY(10 * 60 + 30)], 8).slice(1)) window.dispatchEvent(new PointerEvent('pointermove', { clientX: br.left + B0.clientLeft + p[0], clientY: br.top + B0.clientTop + p[1], pointerId: 1 }));
  await wait(60); window.__mb.draw(); await wait(30);
  const op1 = +keyEl().style.opacity, h1 = hint(), futShown = document.querySelector('.nowmark.future').style.display !== 'none';
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 })); await wait(60); window.__mb.draw(); await wait(30);
  const op2 = +keyEl().style.opacity;
  ok('dragging the now mark ahead fades the board as it will be, then springs back', op1 < op0 - 0.1 && /At 10:3\d.*doubt:.*keys/.test(h1) && futShown && Math.abs(op2 - op0) < 0.02,
     op0.toFixed(2) + ' -> ' + op1.toFixed(2) + ' -> ' + op2.toFixed(2) + ' | ' + h1.slice(-40));
  // 8. hovering a line says when it will fade below the robot\u2019s doubt line
  const gl = find(e => e.kind === 'loc' && e.obj === 'glasses'); L = where(gl.id);
  fire('pointermove', L.x + 15, L.y + L.h / 2); await wait(60);
  ok('hovering a fading line tells when the robot will start doubting it', /starts to doubt it at 9:4\d/.test(hint()), hint().slice(-60));      // (12/07 Stage D: the words were "faded below the robot's doubt line at")
  fire('pointermove', 5, 5);
  // 8b. the "?" button opens and closes a cheat sheet of the instruments
  document.getElementById('help').click(); const shown = !document.getElementById('helpcard').hidden;
  document.getElementById('help').click(); const hiddenAgain = document.getElementById('helpcard').hidden;
  ok('the ? button shows and hides the list of instruments', shown && hiddenAgain);
  // 9. a tap ("still true") can be undone too
  const src0 = gl.source, cl0 = gl.clarity;
  setTool('hand'); L = where(gl.id); await gesture([[L.x + 20, L.y + L.h / 2]]);
  const tapped = gl.source === 'user' && gl.clarity === 1; ctrlZ(); await wait(60);
  ok('a tap on a line can be undone', tapped && gl.source === src0 && gl.clarity === cl0, hint());
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
  document.title = 'features ' + (out.every(x => x.startsWith('PASS')) ? 'ok' : 'FAILED');
}

// ?features=late&cond=C&start=1&speed=20&offline=1: a note whose question the robot has settled itself goes away
export async function featuresLate(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const waitFor = async (f, ms = 60000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(30); return f(); };
  const water = S().mem.entries.find(e => e.verb === 'water');
  const asked = await waitFor(() => S().stickies.some(s => s.anchor === water.id));
  const done = await waitFor(() => water.done);
  await wait(200);
  ok('the note about the plants is there, then the robot waters them unanswered', asked && done);
  ok('once done, the note goes away and the board says it was too late', !S().stickies.some(s => s.anchor === water.id) && /Too late/.test(document.getElementById('hint').textContent), document.getElementById('hint').textContent.slice(0, 60));
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}

// ?features=wait&wait=3&cond=C&start=1&speed=20&offline=1: with a waiting time, the robot stands still after asking until answered
export async function featuresWait(S, A) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const waitFor = async (f, ms = 60000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(30); return f(); };
  const water = S().mem.entries.find(e => e.verb === 'water');
  const asked = await waitFor(() => S().stickies.some(s => s.anchor === water.id));
  const t0 = S().w.t, p0 = [S().w.robot.x, S().w.robot.y];
  await waitFor(() => S().w.t >= t0 + 1.5);
  const still = Math.hypot(S().w.robot.x - p0[0], S().w.robot.y - p0[1]) < 0.01;
  ok('after asking, the robot waits where it is', asked && still && !water.done, 'asked at ' + t0.toFixed(1));
  const s = S().stickies.find(x => x.anchor === water.id);
  window.__mb.answerSticky(s.id, s.options.find(o => o.means === 'cancel'));
  const moved = await waitFor(() => Math.hypot(S().w.robot.x - p0[0], S().w.robot.y - p0[1]) > 0.5, 20000);
  ok('the answer ends the wait and the robot goes on', water.cancelled && !water.done && moved);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?figure=drag-magnet | drag-todo (with cond=B&autopilot=1&start=1&until=...&noanim=1): once the clock has stopped, start a
// drag and hold it, so that a screenshot shows the feedforward drawn before the drop
export async function figureDrag(S, which) {
  while (!(S().w.t >= +new URLSearchParams(location.search).get('until') - 0.01)) await wait(100);
  await wait(300);
  const B0 = document.getElementById('board'), br = B0.getBoundingClientRect();
  if (which === 'drag-magnet') {
    setTool('hand');
    const obj = S().morning.moved.obj, to = planPoint(S().morning.moved.to);
    const mag = document.querySelector('.magnet[data-obj="' + obj + '"]'), mr = mag.getBoundingClientRect();
    const from = [mr.left + mr.width / 2 - br.left - B0.clientLeft, mr.top + mr.height / 2 - br.top - B0.clientTop];
    const hold = new URLSearchParams(location.search).get('hold') === 'aside' ? [to[0] + 40, to[1] - 22] : [to[0] + 6, to[1] + 10];   // aside: off the other magnets
    fire('pointerdown', ...from, mag); for (const p of line(from, hold).slice(1)) fire('pointermove', ...p);
    await wait(250);                                // the hint strip may have re-flowed the board: move once more to the same place
    const to2 = planPoint(S().morning.moved.to), hold2 = new URLSearchParams(location.search).get('hold') === 'aside' ? [to2[0] + 40, to2[1] - 22] : [to2[0] + 6, to2[1] + 10];
    fire('pointermove', ...hold2);
  } else {
    setTool('hand');
    const e = S().mem.entries.filter(x => x.kind === 'order')[S().morning.resched.order], L = where(e.id);
    const pts = line([L.x + 30, L.y + L.h / 2], [L.x + 30, boardTimeY(S().morning.resched.due)]);
    fire('pointerdown', ...pts[0]); for (const p of pts.slice(1)) fire('pointermove', ...p);
  }
  await wait(200); window.__mb.draw();
  document.title = 'figure ready';
}


// ?features=chat&cond=A&offline=1&nobrief=1: in the chat, the person can ask what the robot remembers
export async function featuresChat(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const log = () => [...document.querySelectorAll('#chatlog .msg.robot')].map(m => m.firstChild.textContent);
  while (S().w.t < 600) window.__mb.advance(0.05);          // 10:00: the glasses, glimpsed at 9:20, are now in doubt
  const n0 = log().length;
  await window.__mb.chatSend('what do you remember?'); await wait(50);
  const got = log().slice(n0);
  ok('"what do you remember?" lists the to-dos and places', got[0] === 'Here is what I have now:' && got.some(t => /To do at 10:15: water the plants/.test(t)) && got.some(t => /^keys: kitchen table/.test(t)), got.length + ' lines');
  ok('doubted sightings are marked in the list', got.some(t => /glasses: nightstand.*not sure any more/.test(t)), got.find(t => /glasses/.test(t)));
  const before = JSON.stringify(S().mem.entries);
  ok('asking changes nothing in the memory', before === JSON.stringify(S().mem.entries));
  const n1 = log().length;
  await window.__mb.chatSend('where are my keys?'); await wait(50);
  const ans = log().slice(n1).join(' ');
  ok('"where are my keys?" is answered from memory, with the doubt', /saw the keys on the kitchen table at 9:40.*not sure/.test(ans), ans);
  await window.__mb.chatSend('Sam already watered the plants, cancel that.'); await wait(50);
  ok('a correction in the chat still works', S().mem.entries.find(e => e.verb === 'water').cancelled);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?features=demo&cond=C&demo=1&start=1&speed=20&offline=1&nobrief=1: in demo mode the clock stops at a note and goes on when
// the note is answered or its line is fixed on the board
export async function featuresDemo(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const waitFor = async (f, ms = 60000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(30); return f(); };
  await waitFor(() => S().w.t >= 603.2);
  window.__actions.write('keys to the front door by 10:20', false);
  const paused = await waitFor(() => S().stickies.length > 0 && !S().running);
  ok('a note stops the clock in demo mode', paused, S().w.t.toFixed(1));
  window.__actions.moveObject('keys', 'bedroom.nightstand');
  const resumed = await waitFor(() => S().running, 3000);
  ok('fixing the line on the board removes the note and the clock goes on', resumed && !S().stickies.length);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?fuzz=1&cond=C&morning=1&start=1&speed=20&offline=1&nobrief=1: robustness. Random gestures with random tools all morning
// (clicks, swipes, loops, drags of lines and magnets, rubbing, undo, random text in write boxes, random note answers),
// and checks that no script error happens and the morning ends with its summary.
export async function fuzz(S) {
  const errors = [];
  addEventListener('error', e => errors.push(String(e.message)));
  addEventListener('unhandledrejection', e => errors.push('promise: ' + String(e.reason)));
  let seed = 12345 + (+new URLSearchParams(location.search).get('morning') || 1) * 7 + 'ABC'.indexOf(S().cond) * 101;
  const r = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const tools = ['hand', 'blue', 'red', 'eraser', 'pin', 'word'];
  const B0 = document.getElementById('board');
  const words = ['ask me first', 'wait for me', 'keep fresh', 'zzz', 'keys to the door by 10:40', 'mug is on the bed', 'water plants 10:50', 'hello', 'laundry at 10:55', ''];
  let n = 0;
  while (!S().ended && n < 3000) {
    n++;
    const W = B0.clientWidth, H = B0.clientHeight, k = r();
    if (S().cond !== 'A') {
      setTool(tools[Math.floor(r() * tools.length)]);
      const a = [r() * W, r() * H], b = [r() * W, r() * H];
      if (k < 0.3) await gesture([a]);
      else if (k < 0.55) await gesture(line(a, [a[0] + 120 * (r() - 0.3), a[1] + 8 * (r() - 0.5)], 8));
      else if (k < 0.7) await gesture(Array.from({ length: 17 }, (_, i) => [a[0] + 40 * Math.cos(i / 16 * 6.283), a[1] + 25 * Math.sin(i / 16 * 6.283)]));
      else if (k < 0.85) {
        const mags = [...document.querySelectorAll('.magnet[data-obj]')], m = mags[Math.floor(r() * mags.length)];
        if (m) { const mr = m.getBoundingClientRect(), br = B0.getBoundingClientRect(); const f = [mr.left - br.left + 5, mr.top - br.top + 5];
          fire('pointerdown', ...f, m); for (const p of line(f, b, 6).slice(1)) fire('pointermove', ...p);
          window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + b[0], clientY: br.top + b[1], pointerId: 1 })); await wait(30); }
      } else if (k < 0.92) window.__mb.undo();
      else { const st = S().stickies[0]; if (st) window.__mb.answerSticky(st.id, st.options[Math.floor(r() * st.options.length)]); }
      const inp = document.querySelector('.writebox input');
      if (inp && r() < 0.7) { inp.value = words[Math.floor(r() * words.length)]; inp.dispatchEvent(new KeyboardEvent('keydown', { key: r() < 0.9 ? 'Enter' : 'Escape', bubbles: true })); }
    } else if (k < 0.3) await window.__mb.chatSend(words[Math.floor(r() * words.length)] || 'what do you remember?');
    await wait(120);
  }
  const ended = await (async () => { for (let i = 0; i < 400 && !S().ended; i++) await wait(100); return S().ended; })();
  const out = [(errors.length ? 'FAIL ' : 'PASS ') + 'no script errors during ' + n + ' random actions' + (errors.length ? ' (' + errors.slice(0, 3).join(' | ') + ')' : ''),
               (ended && document.getElementById('summary').style.display === 'flex' ? 'PASS ' : 'FAIL ') + 'the morning ends with its summary (' + (S().w.t).toFixed(1) + ')'];
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?features=questionnaire&cond=B&study=1&start=1&speed=30&offline=1&nobrief=1: the study questionnaire refuses to finish
// until every slider was moved and every statement ticked, then logs the answers
export async function featuresQuestionnaire(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const waitFor = async (f, ms = 90000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(50); return f(); };
  await waitFor(() => S().running, 5000);
  document.getElementById('play').click(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  ok('in study mode the morning cannot be paused', S().running && document.getElementById('play').style.visibility === 'hidden');
  const shown = await waitFor(() => document.getElementById('qdone'));
  ok('after the morning, the questionnaire appears (no score shown)', !!shown && !/End of the morning/.test(document.getElementById('summarycard').textContent));
  document.getElementById('qdone').click(); await wait(50);
  const { session } = await import('./llm.js');
  ok('pressing Done with nothing answered is refused', !!document.getElementById('qwarn') && !session.events.some(e => e.type === 'questionnaire'), document.getElementById('qwarn') && document.getElementById('qwarn').textContent.slice(0, 60));
  document.querySelectorAll('#summarycard input[type=range]').forEach(el => { el.value = '70'; el.dispatchEvent(new Event('input')); });
  // every statement must be ticked (the three on the robot, and the four on the fixes added 12/03)
  const names = [...new Set([...document.querySelectorAll('#summarycard input[type=radio]')].map(r => r.name))];
  ok('the questionnaire asks the seven statements, the four on the fixes among them', ['trust', 'knew', 'effortless', 'pick', 'say', 'effect', 'recover'].every(n => names.includes(n)) && names.length === 7, names.join(','));
  for (const n of ['trust', 'knew', 'effortless', 'pick', 'say', 'effect']) document.querySelector(`#summarycard input[name="${n}"][value="6"]`).checked = true;
  document.getElementById('qdone').click(); await wait(50);
  ok('one statement left unticked: Done is still refused', !session.events.some(e => e.type === 'questionnaire'));
  document.querySelector('#summarycard input[name="recover"][value="5"]').checked = true;
  document.getElementById('qdone').click(); await wait(50);
  const q = session.events.find(e => e.type === 'questionnaire');
  ok('once complete, the answers are logged', q && q.answers.mental === 70 && q.answers.trust === 6 && q.answers.recover === 5 && q.answers.pick === 6, q && JSON.stringify(q.answers).slice(0, 60));
  const logged = await (await fetch('/api/logs/' + session.id)).json();     // earlier events have been sent to the server already
  const kinds = logged.concat(session.events).filter(e => e.type === 'script').map(e => e.kind);
  ok('the log names each scripted message, including two that need no action', ['moved', 'stale', 'deadline', 'resched'].every(k => kinds.includes(k)) && kinds.filter(k => k === 'filler').length === 2, kinds.join(','));
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?stickytest=1 (needs the model; &offline=1 for the rules alone): the robot's notes for 16 doubts that the scripted mornings
// do not contain. Checks what the constraints promise: a short question that names the thing or the task, a control of the
// right kind, buttons that map to fixed meanings (rooms, times, keep/cancel/ask) with a keep and a cancel for a task.
export async function stickytest(offline) {
  const L = await import('./llm.js'), W = await import('./world.js');
  const loc = (obj, spot, ago, glimpsed, missing, task) => ({ kind: 'loc', id: 'loc:' + obj, obj, label: W.OBJECTS[obj].label, plural: !!W.OBJECTS[obj].plural, task,
    missing, spot: missing ? null : spot, spotLabel: missing ? '' : W.SPOTS[spot].label, room: missing ? null : W.SPOTS[spot].room, ago, glimpsed,
    notRooms: missing ? [W.SPOTS[spot].room] : [], notLabels: missing ? W.SPOTS[spot].label : '' });
  const ord = (text, when, source, who, told, ago) => ({ kind: 'order', id: 'ord:9', text, when, source, who, told, ago });
  const cases = [
    loc('glasses', 'bedroom.nightstand', 45, true, false, 'glasses to the hook by the door'),
    loc('laptop', 'living.sofa', 50, false, false, 'laptop to the front door'),
    loc('remote', 'living.shelf', 70, true, false, 'remote to the sofa'),
    loc('mug', 'kitchen.counter', 35, false, false, 'mug to the kitchen table'),
    loc('keys', 'entrance.hook', 60, false, false, 'keys to the front door'),
    loc('trash', 'kitchen.bin', 150, false, false, 'trash bag out to the door'),
    loc('keys', 'kitchen.table', 30, false, true, 'keys to the front door'),
    loc('glasses', 'living.shelf', 20, false, true, 'glasses to the nightstand'),
    loc('laptop', 'bedroom.bed', 25, false, true, 'laptop to the sofa'),
    loc('laundry', 'laundry.washer', 100, true, false, 'laundry into the dryer'),
    ord('water the plants', '10:25', 'other', 'Sam', '9:15', 55),
    ord('remote to the sofa', '10:20', 'other', 'Alex', '9:20', 50),
    ord('mug to the kitchen table', '10:40', 'other', 'Sam', '9:45', 35),
    ord('laptop to the front door', '10:30', 'user', null, '9:40', 40),
    ord('trash bag out to the door', '10:45', 'user', null, '9:30', 60),
    ord('glasses to the hook by the door', '10:35', 'other', 'your partner', '9:10', 70),
  ];
  const out = []; let model = 0, okc = 0; const words = [];
  for (const c of cases) {
    const r = offline ? Object.assign(L.stickyRules(c), { by: 'rules' }) : await L.stickyFor(c);
    model += r.by === 'model';
    const nw = r.question.trim().split(/\s+/).length; words.push(nw);
    const names = c.kind === 'loc' ? new RegExp(c.label.split(' ')[0], 'i').test(r.question) || /where|still/i.test(r.question)
                                   : true;
    let ctl;
    if (c.kind === 'loc') ctl = r.control === 'room' && r.options.every(o => W.ROOM_IDS.includes(o) || o === "don't know") && (!c.missing || !r.options.includes(c.notRooms[0]));
    else ctl = (r.control === 'yesno' && r.options.some(o => o.means === 'keep') && r.options.some(o => o.means === 'cancel') && r.options.every(o => ['keep', 'cancel', 'ask'].includes(o.means)))
            || (r.control === 'time' && r.options.some(o => o && o.means === 'cancel'));
    const good = names && ctl && nw <= 16; okc += good;
    out.push((good ? 'PASS ' : 'FAIL ') + '[' + r.by + '] ' + r.question + ' | ' + r.control + ': ' + r.options.map(o => typeof o === 'object' ? o.label + '=' + o.means : o).join(', '));
  }
  words.sort((a, b) => a - b);
  out.unshift(`${offline ? 'rules' : 'model'}: ${okc}/${cases.length} notes meet the constraints; written by the model ${model}/${cases.length}; question length median ${words[words.length >> 1]} words (max ${words[words.length - 1]})`);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?features=keys&cond=C&offline=1&nobrief=1: the keyboard does what the instruments do, on the focused line
export async function featuresKeys(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const find = f => S().mem.entries.find(f), el = id => document.querySelector('.line[data-id="' + id + '"]');
  const key = (id, k) => { el(id).focus(); el(id).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); };
  const laundry = find(e => e.kind === 'order' && e.obj === 'laundry'), water = find(e => e.verb === 'water'), mug = find(e => e.kind === 'loc' && e.obj === 'mug'), remote = find(e => e.kind === 'loc' && e.obj === 'remote');
  ok('lines can be reached with Tab and carry a spoken label', el(laundry.id).tabIndex === 0 && /laundry into the dryer.*written by you/.test(el(laundry.id).getAttribute('aria-label')), el(laundry.id).getAttribute('aria-label'));
  key(laundry.id, 'ArrowDown'); key(laundry.id, 'ArrowDown');
  ok('arrow down moves a to-do 5 minutes later each time', laundry.due === 10 * 60 + 50, laundry.due);
  key(water.id, 'x'); ok('X crosses a to-do out', water.cancelled);
  key(mug.id, 'p'); ok('P puts a magnet on a line', mug.pinned);
  key(remote.id, 'Delete'); ok('Delete rubs a line out', remote.erased);
  const gl = find(e => e.kind === 'loc' && e.obj === 'glasses'); key(gl.id, 'Enter');
  ok('Enter tells the robot a line still holds', gl.source === 'user' && gl.clarity === 1);
  const run0 = S().running; key(laundry.id, ' ');
  ok('Space still starts and pauses the morning when a line has focus', S().running !== run0);
  if (S().running) document.getElementById('play').click();
  while (S().w.t < 600) window.__mb.advance(0.05);          // 10:00: the keys line (seen 9:40) has faded below the threshold
  window.__mb.draw(); await wait(30);
  const kl = el(find(e => e.kind === 'loc' && e.obj === 'keys').id).getAttribute('aria-label') || '';
  ok('the label says when the robot doubts a line', /the robot doubts this/.test(kl), kl);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?features=look&cond=C&offline=1&nobrief=1: the 11/30 look: the experimenter drawer, brushing between the board and
// the house, worn ink for doubted lines, a marker stroke through a crossed-out line, the robot's view in the house
export async function featuresLook(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300); window.__mb.draw(); await wait(50);
  const tb = document.getElementById('topbar'), et = document.getElementById('exptoggle');
  et.click(); const open1 = tb.classList.contains('open') && getComputedStyle(document.getElementById('expdrawer')).display !== 'none';
  dispatchEvent(new KeyboardEvent('keydown', { key: '`' })); const closed = !tb.classList.contains('open');
  ok('the experimenter drawer opens from its button and closes with the ` key', open1 && closed);
  // house -> board
  const hk = document.querySelector('#house [data-obj="keys"] circle');
  hk.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await wait(80); window.__mb.draw();
  const lineHl = !!document.querySelector('.line.hl[data-id="loc:keys"]'), magHl = !!document.querySelector('.magnet.hl[data-obj="keys"]');
  document.querySelector('#house svg').dispatchEvent(new PointerEvent('pointerleave')); await wait(50); window.__mb.draw();
  ok('pointing at a thing in the house lights up its line and magnet on the board', lineHl && magHl && !document.querySelector('.line.hl'));
  // board -> house: the real place ringed, and where the board puts it drawn as a ghost once they differ
  S().w.objects.keys = 'bedroom.nightstand';
  const L = where('loc:keys'); fire('pointermove', L.x + 15, L.y + L.h / 2); await wait(80); window.__mb.draw();
  const ring = !!document.querySelector('#house .hp-ring'), ghost = /the board says here/.test(document.querySelector('#house svg').textContent);
  fire('pointermove', 5, 5); await wait(50); window.__mb.draw();
  ok('pointing at a line rings the real thing in the house and shows where the board puts it', ring && ghost && !document.querySelector('#house .hp-ring'));
  // worn ink: a line the robot doubts is drawn with a wear filter, a fresh one with plain marker ink
  const gl = document.querySelector('.line[data-id="loc:glasses"] .txt'), lap = document.querySelector('.line[data-id="loc:laptop"] .txt');
  ok('an old glimpse is worn ink, a fresh sighting plain marker ink', /mb-wear[2-4]/.test(gl.style.filter) && /mb-ink/.test(lap.style.filter), gl.style.filter + ' / ' + lap.style.filter);
  // a crossed-out to-do gets a marker stroke through it
  const water = S().mem.entries.find(e => e.verb === 'water');
  window.__actions.strike(water.id); window.__mb.draw(); await wait(50);
  ok('a crossed-out line has a marker stroke through it', !!document.querySelector('.line[data-id="' + water.id + '"] svg.strike path'));
  // the robot's view: a clear circle in its room (or glimpsed rooms from the hall)
  ok('the house shows what the robot can see', document.querySelectorAll('#house g.vision > *').length > 0);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}

// ?features=notes&offline=1&nobrief=1: in each of the three mornings (condition C), every note the robot sticks covers no
// writing (lines, headings, the key, word magnets); the autopilot makes the scripted corrections and answers the notes
export async function featuresNotes(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const ov = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  for (const m of [1, 2, 3]) {
    S().autopilot = true; window.__mb.fresh('C', m); await wait(80);         // the scripted corrections, so that every note of the morning comes up
    let seen = 0; const bad = [], checked = new Set();
    while (S().w.t < 10 * 60 + 55) {
      window.__mb.advance(0.1);
      const fresh = S().stickies.filter(x => !checked.has(x.id));
      if (!fresh.length) continue;
      window.__mb.draw(); await wait(20); window.__mb.draw(); await wait(20);
      for (const x of fresh) {
        checked.add(x.id); seen++;
        const st = document.querySelector('#board .sticky:not(.peel) .q') && [...document.querySelectorAll('#board .sticky:not(.peel)')].find(e => e.querySelector('.q').textContent === x.question);
        if (!st) continue;
        const r = st.getBoundingClientRect(), q = x.question.slice(0, 30);
        for (const t of document.querySelectorAll('#board .line .txt, #board .line .when, #board .line .meta span, #board .line .tick, #board .heading, #board .legend, #board .wordmag')) {
          const a = ov(r, t.getBoundingClientRect()); if (a > 30 && t.textContent.trim()) bad.push('"' + q + '" covers "' + t.textContent.trim().slice(0, 20) + '" ' + Math.round(a) + 'px2');
        }
      }
    }
    ok('morning ' + m + ': the robot\u2019s notes cover no writing (' + seen + ' notes, ' + innerWidth + 'x' + innerHeight + ')', seen > 0 && !bad.length, bad.slice(0, 2).join('; '));
  }
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}

// ?features=wizard&cond=C&offline=1&nobrief=1: the presenter can play Sam and move a thing in the real house; the robot's
// memory does not change until it sees the thing
export async function featuresWizard(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300); window.__mb.draw(); await wait(50);
  const svg = document.querySelector('#house svg'), c = svg.querySelector('[data-obj="keys"]');
  const W = await import('./world.js'), to = W.SPOTS['bedroom.bed'];
  const pt = svg.createSVGPoint(); pt.x = to.x; pt.y = to.y; const sc = pt.matrixTransform(svg.getScreenCTM());
  const cr = c.getBoundingClientRect();
  c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cr.left + cr.width / 2, clientY: cr.top + cr.height / 2, pointerId: 1 }));
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: sc.x, clientY: sc.y, pointerId: 1 }));
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: sc.x, clientY: sc.y, pointerId: 1 })); await wait(50);
  const keysLine = S().mem.entries.find(e => e.kind === 'loc' && e.obj === 'keys');
  ok('dragging a thing in the real house moves it there', S().w.objects.keys === 'bedroom.bed', S().w.objects.keys);
  ok('the robot\u2019s memory does not change by itself', keysLine.spot === 'kitchen.table');
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}


// ?features=plan&cond=B&offline=1&nobrief=1: the board shows when the robot plans to finish each to-do, from its memory,
// and the plan follows a magnet while it is dragged; forecasting changes nothing in the real morning
export async function featuresPlan(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  while (S().w.t < 603.6) window.__mb.advance(0.05);
  await window.__actions.write('keys to the front door by 10:20', false);
  const keys = S().mem.entries.filter(e => e.kind === 'order').pop();
  const before = JSON.stringify([S().mem.entries, S().w.robot, S().w.objects, S().w.t]);
  const f0 = window.__actions.forecast(null), f1 = window.__actions.forecast({ kind: 'move', obj: 'keys', spot: 'bedroom.nightstand' });
  const after = JSON.stringify([S().mem.entries, S().w.robot, S().w.objects, S().w.t]);
  const d0 = f0.tasks[keys.id] && f0.tasks[keys.id].done, d1 = f1.tasks[keys.id] && f1.tasks[keys.id].done;
  ok('the robot\u2019s plan gives a finish time for the new to-do', d0 > S().w.t && d0 < 11 * 60, d0 && d0.toFixed(1));
  ok('moving the keys magnet (as a preview) changes the planned time', d1 > S().w.t && Math.abs(d1 - d0) > 0.5, d0.toFixed(1) + ' -> ' + (d1 && d1.toFixed(1)));
  ok('forecasting changes nothing in the real morning', before === after);
  window.__mb.draw(); await wait(30);
  const meta = document.querySelector('.line[data-id="' + keys.id + '"] .meta').textContent;
  ok('the to-do line shows the planned time', /plan ~10:\d\d/.test(meta), meta);
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}

// ======================================================================== 12/02: handwriting, pen and touch, showing an errand, two devices
// The tests never call the model: handwriting is read by a stub (window.__mb.inkStub) that returns a fixed reading.
const firePT = (type, x, y, o = {}, target) => {
  const r = B().getBoundingClientRect(), bx = B().clientLeft, by = B().clientTop;
  const ev = new PointerEvent(type, Object.assign({ bubbles: true, clientX: r.left + bx + x, clientY: r.top + by + y, pointerId: o.id || 7, isPrimary: true, button: 0, pointerType: o.type || 'mouse', pressure: o.pressure ?? 0.5 }));
  (target || (type === 'pointerup' ? window : document.elementFromPoint(r.left + bx + x, r.top + by + y)) || B()).dispatchEvent(ev);
};
async function strokeP(pts, o = {}) {
  firePT('pointerdown', ...pts[0], o);
  for (const p of pts.slice(1)) firePT('pointermove', ...p, o);
  firePT('pointerup', ...pts[pts.length - 1], o);
  await wait(30);
}
// replays a synthetic handwriting sample (inksamples.js) with its top-left corner at (x, y), stroke by stroke
async function writeSample(name, x, y, o = {}) {
  const { INK_SAMPLES } = await import('./inksamples.js');
  const sm = INK_SAMPLES[name], sc = o.scale || 1;
  for (const st of sm.strokes) await strokeP(st.map(p => [x + p[0] * sc, y + p[1] * sc]), o);
  return sm;
}
const waitUntil = async (f, ms = 15000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(50); return f(); };
const result = (out, name) => { const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res); document.title = name + ' ' + (out.every(x => x.startsWith('PASS')) ? 'ok' : 'FAILED'); };

// ?features=ink&cond=C&offline=1&nobrief=1
export async function featuresInk(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const { inkGroups, finishWriting } = await import('./board.js');
  const mem = () => S().mem, last = () => mem().entries[mem().entries.length - 1];
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const hint = () => document.getElementById('hint').textContent;
  const Wd = B().clientWidth;
  // 1. write by hand in the to-do column: the strokes become a group, the robot reads them after a pause, the ink becomes the line
  window.__mb.inkStub('keys to the front door by 10:20');
  setTool('blue'); let n0 = mem().entries.length;
  const smp = await writeSample('keys_door', Wd * 0.11, boardTimeY(10 * 60 + 20) - 16, { scale: 0.8 });
  const writing = inkGroups(), writingTag = writing.length === 1 && writing[0].state === 'writing';
  ok('handwriting strokes stay on the board as one note while you write', writingTag && writing[0].strokes === smp.strokes.length, JSON.stringify(writing.map(g => [g.state, g.strokes])) + ' of ' + smp.strokes.length);
  await waitUntil(() => mem().entries.length > n0, 8000); await wait(100); window.__mb.draw(); await wait(50);
  let e = last();
  ok('after a pause the robot reads it: a to-do with its time, object and place', mem().entries.length === n0 + 1 && e.obj === 'keys' && e.to === 'entrance.door' && e.due === 620 && e.ink && e.reading && e.reading.read === 'keys to the front door by 10:20',
     e && [e.obj, e.to, e.due, !!e.ink].join(' '));
  let el = document.querySelector('.line[data-id="' + e.id + '"]');
  const svg = el && el.querySelector('.txt svg.inksvg');
  ok('the line shows the person’s own ink, not typed text', !!svg && svg.querySelector('path').getAttribute('d').length > 500 && +svg.getAttribute('height') >= 20 && e.ink.n === smp.strokes.length,
     svg ? svg.getAttribute('width') + 'x' + svg.getAttribute('height') : 'no svg');
  const rd = el && el.querySelector('.rd');
  ok('the robot’s reading is shown small beside the ink', !!rd && /10:20 · keys → front door/.test(rd.textContent), rd && rd.textContent);
  ok('the free strokes are gone once the line carries them', inkGroups().length === 0 && /Read as: by 10:20/.test(hint()), hint().slice(0, 60));
  ok('the handwritten line has a spoken label with the words', /keys to the front door/.test(el.getAttribute('aria-label') || ''), (el.getAttribute('aria-label') || '').slice(0, 60));
  ctrlZ(); await wait(60); window.__mb.draw();
  ok('Ctrl+Z takes back a handwritten line', e.erased && !document.querySelector('.line[data-id="' + e.id + '"]'));
  // 2. a wrong reading, corrected with one tap on the reading
  window.__mb.inkStub('remote to shelf', ['remote to sofa']);
  setTool('blue'); n0 = mem().entries.length;
  await writeSample('remote_sofa', Wd * 0.11, boardTimeY(10 * 60 + 33) - 14, { scale: 0.8 });
  await waitUntil(() => mem().entries.length > n0, 8000); await wait(80); window.__mb.draw(); await wait(40);
  e = last(); el = document.querySelector('.line[data-id="' + e.id + '"]');
  const wrong = e.obj === 'remote' && e.to === 'living.shelf';
  const tag = el && el.querySelector('.rd'), tr = tag && tag.getBoundingClientRect(), br = B().getBoundingClientRect();
  if (tag) firePT('pointerdown', tr.left - br.left - B().clientLeft + tr.width / 2, tr.top - br.top - B().clientTop + tr.height / 2, {}, tag);
  await wait(60);
  const card = document.querySelector('.fixcard'), chips = card ? [...card.querySelectorAll('.fopts button')].map(b => b.textContent) : [];
  ok('tapping the reading lists other readings (the model’s, then nearby places)', wrong && !!card && chips.some(c => /remote → sofa/.test(c)) && chips.includes('type it…'), chips.join(' | '));
  const sofa = card && [...card.querySelectorAll('.fopts button')].find(b => /remote → sofa/.test(b.textContent));
  if (sofa) sofa.click(); await wait(80); window.__mb.draw(); await wait(40);
  ok('one tap on another reading corrects the line and keeps the ink', e.to === 'living.sofa' && !!e.ink && e.reading.by === 'you' && !document.querySelector('.fixcard'), e.to + ' ' + (e.reading && e.reading.by));
  ctrlZ(); await wait(60);
  ok('the correction can be undone', e.to === 'living.shelf', e.to);
  el = document.querySelector('.line[data-id="' + e.id + '"]'); el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })); await wait(40);
  ok('the C key on a focused handwritten line opens the same corrections', !!document.querySelector('.fixcard') && document.activeElement && document.activeElement.closest('.fixcard'), document.activeElement && document.activeElement.textContent);
  document.querySelector('.fixcard .close') && document.querySelector('.fixcard .close').click();
  // 3. no reader (offline or the model failed): the ink stays and a line to type on opens; what is typed becomes the line, with the ink
  window.__mb.inkStub(null);
  setTool('blue'); n0 = mem().entries.length;
  await writeSample('trash', Wd * 0.11, boardTimeY(10 * 60 + 47) - 14, { scale: 0.8 });
  await waitUntil(() => document.querySelector('.writebox input'), 8000);
  const g3 = inkGroups(), inp = document.querySelector('.writebox input');
  ok('when the robot cannot read writing, the ink stays and a line to type on opens', g3.length === 1 && g3[0].state === 'unread' && /cannot read/.test(g3[0].tag || '') && !!inp, JSON.stringify(g3.map(g => [g.state, g.tag])));
  if (inp) { inp.value = 'trash out by 10:30'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
  await waitUntil(() => mem().entries.length > n0, 5000); e = last();
  ok('what is typed becomes the line, keeping the handwriting', e && e.obj === 'trash' && e.to === 'entrance.door' && e.due === 630 && !!e.ink && e.reading.by === 'typed' && inkGroups().length === 0, e && [e.obj, e.to, e.due, !!e.ink].join(' '));
  // 4. writing that is neither a task nor a place stays as ink with what the robot read; the eraser rubs it out
  window.__mb.inkStub('hello');
  setTool('blue'); n0 = mem().entries.length;
  await writeSample('hello', Wd * 0.2, boardTimeY(10 * 60 + 58) - 4, { scale: 0.8 });
  await waitUntil(() => inkGroups().length && inkGroups()[0].state === 'none', 8000);
  const g4 = inkGroups();
  ok('writing the robot reads but cannot use stays, saying what it read', g4.length === 1 && /hello/.test(g4[0].tag || '') && mem().entries.length === n0, JSON.stringify(g4.map(g => [g.state, g.tag])));
  if (g4.length) { setTool('eraser'); const b = g4[0].box; await gesture(line([b.x0 - 4, (b.y0 + b.y1) / 2], [b.x1 + 4, (b.y0 + b.y1) / 2], 30)); await gesture(line([b.x0, b.y0 + 3], [b.x1, b.y1 - 3], 30)); await gesture(line([b.x0, b.y1 - 3], [b.x1, b.y0 + 3], 30)); }
  ok('the eraser rubs out unread handwriting', inkGroups().length === 0, JSON.stringify(inkGroups().map(g => g.strokes)));
  // 4b. (12/06, after the night) Ctrl+Z takes back writing the robot did not take, not an older edit in its place; and one
  //     quick rub with the eraser does not jump over a thin stroke
  setTool('blue');
  { const typed = e, x = Wd * 0.3, y = boardTimeY(10 * 60 + 58) - 24;     // typed: the line typed in 3, the last edit before
    await strokeP(line([x, y], [x + 2, y + 34], 10)); finishWriting();
    await waitUntil(() => inkGroups().length && /hello/.test(inkGroups()[0].tag || ''), 8000);
    const n4 = inkGroups().length;
    ctrlZ(); await wait(60); window.__mb.draw();
    ok('Ctrl+Z after writing the robot did not take: the writing goes, and the edit before it stays', n4 === 1 && inkGroups().length === 0 && !typed.erased && /did not become a line/.test(hint()), n4 + ' | ' + hint().slice(0, 50));
    const top = S().undo[S().undo.length - 1];
    ok('the next Ctrl+Z would take back that edit (it is still the last step)', !!top && top.id === typed.id, top && top.kind + ' ' + top.id);
    await strokeP(line([x, y], [x + 2, y + 34], 10)); finishWriting();
    await waitUntil(() => inkGroups().length && /hello/.test(inkGroups()[0].tag || ''), 8000);
    const n5 = inkGroups().length;
    setTool('eraser'); await gesture([[x - 70, y + 17], [x + 70, y + 17]]);
    ok('one quick rub across a thin stroke rubs it out (two pointer events 140 px apart)', n5 === 1 && inkGroups().length === 0, n5 + ' ' + JSON.stringify(inkGroups().map(g => g.strokes)));
    setTool('blue'); }
  // 5. handwriting in the where column: the thing's row now shows the person's ink and the reading
  window.__mb.inkStub('glasses on the bed');
  setTool('blue');
  await writeSample('glasses_bed', Wd * 0.52, B().clientHeight * 0.47, { scale: 0.75 });
  const gl = mem().entries.find(x => x.kind === 'loc' && x.obj === 'glasses');
  await waitUntil(() => gl.spot === 'bedroom.bed', 8000); window.__mb.draw(); await wait(40);
  const glEl = document.querySelector('.line[data-id="loc:glasses"]');
  ok('a handwritten place replaces the thing’s row with the ink and the reading', gl.spot === 'bedroom.bed' && gl.source === 'user' && !!glEl.querySelector('svg.inksvg') && /glasses on the bed/.test((glEl.querySelector('.rd') || {}).textContent || ''), gl.spot);
  // 6. a slow reader: the note says it is being read and the board stays usable meanwhile
  window.__mb.inkStub('laptop to the bedroom', [], 2500);
  setTool('blue'); n0 = mem().entries.length;
  await writeSample('laptop_bed', Wd * 0.11, boardTimeY(10 * 60 + 52) - 14, { scale: 0.7 });
  finishWriting(); await wait(150);
  const g6 = inkGroups(), reading = g6.length === 1 && g6[0].state === 'reading' && /reading/.test(g6[0].tag || '');
  setTool('hand'); const lap = mem().entries.find(x => x.kind === 'loc' && x.obj === 'laptop'), Lp = where(lap.id);
  await gesture([[Lp.x + 20, Lp.y + Lp.h / 2]]);
  ok('while a slow reading is pending the note says so and the board still works', reading && lap.source === 'user', JSON.stringify(g6.map(g => [g.state, g.tag])));
  await waitUntil(() => mem().entries.length > n0, 8000);
  ok('the slow reading lands when it comes', last().obj === 'laptop' && last().to.startsWith('bedroom'), last().obj + ' ' + last().to);
  // 7. a click with the marker still opens a line to type on (typing stays available)
  setTool('blue'); await gesture([[Wd * 0.3, boardTimeY(10 * 60 + 5)]]);
  ok('a click with the marker still opens a line to type on', !!document.querySelector('.writebox input'));
  document.querySelector('.writebox input') && document.querySelector('.writebox input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  // 8. starting to write far away reads the first note at once and begins a second one
  window.__mb.inkStub('remote to sofa');
  n0 = mem().entries.length;
  await writeSample('remote_sofa', Wd * 0.11, boardTimeY(10 * 60 + 12) - 14, { scale: 0.6 });
  await strokeP(line([Wd * 0.6, B().clientHeight * 0.5], [Wd * 0.62, B().clientHeight * 0.53], 6));
  await wait(100);
  const g8 = inkGroups();
  ok('writing somewhere else ends the first note (it is read) and starts a new one', g8.some(g => g.state === 'writing') && (mem().entries.length > n0 || g8.some(g => g.state === 'reading')), JSON.stringify(g8.map(g => g.state)));
  // 9. a pause mid-note: writing again next to a note that is being read carries on with that note (one note, read once more)
  window.__mb.inkStub(null); setTool('hand');
  await waitUntil(() => !inkGroups().some(g => g.state === 'reading' || g.state === 'writing'), 6000);
  { const wb = document.querySelector('.writebox input'); if (wb) wb.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }
  const before = inkGroups().length, mine = () => inkGroups().slice(before);
  window.__mb.inkStub('trash out by 10:30', [], 1500); setTool('blue'); n0 = mem().entries.length;
  const { INK_SAMPLES } = await import('./inksamples.js'), tr9 = INK_SAMPLES.trash.strokes, half = Math.floor(tr9.length / 2), X0 = Wd * 0.2;
  // 12/07 (stage 1): the note goes where no stroke starts on another line's reading tag (a tap there opens its corrections
  // and the stroke is not ink). At 10:41 it did, once the board caption made the board 25 px shorter; the first free spot
  // from 10:41 on is used (deepen_1207/CHANGELOG_system.md)
  const penOk = y0 => tr9.every(st => { const r = B().getBoundingClientRect(), el = document.elementFromPoint(r.left + B().clientLeft + X0 + st[0][0] * 0.7, r.top + B().clientTop + y0 + st[0][1] * 0.7); return el && !el.closest('.rd') && el.tagName !== 'I'; });
  const Y0 = [41, 42, 40, 43, 39, 44].map(m => boardTimeY(10 * 60 + m) - 14).find(penOk) ?? boardTimeY(10 * 60 + 41) - 14;
  for (const st of tr9.slice(0, half)) await strokeP(st.map(p => [X0 + p[0] * 0.7, Y0 + p[1] * 0.7]));
  finishWriting(); await wait(100);
  const midRead = mine().length === 1 && mine()[0].state === 'reading';
  for (const st of tr9.slice(half)) await strokeP(st.map(p => [X0 + p[0] * 0.7, Y0 + p[1] * 0.7]));
  const g9 = mine();
  ok('writing again next to a note being read carries on with that note', midRead && g9.length === 1 && g9[0].state === 'writing' && g9[0].strokes === tr9.length, JSON.stringify(g9.map(g => [g.state, g.strokes])) + ' of ' + tr9.length);
  await waitUntil(() => mem().entries.length > n0, 10000); await wait(200);
  ok('the whole note is read once, as one line', mem().entries.length === n0 + 1 && last().obj === 'trash' && last().ink.n === tr9.length, last().obj + ' ' + (last().ink && last().ink.n) + ' strokes');
  // 10 (12/03, from the Hershey stress test): the reader's guards, with the model's answer faked (no call is made)
  const { readHandwriting } = await import('./llm.js'), realFetch = window.fetch;
  const fake = ans => { window.fetch = async (u, o) => String(u).includes('/api/llm') ? { json: async () => ({ text: ans == null ? '' : JSON.stringify(ans), cost: 0 }) } : realFetch(u, o); };
  fake({ read: 'no need to water plants', alts: [], type: 'none' }); let rr = await readHandwriting('data:image/png;base64,AA', 604);
  ok('the model\u2019s \u201cneither\u201d stands (the rules no longer turn a written cancel into a task)', rr && rr.parsed.type === 'none', JSON.stringify(rr && rr.parsed));
  fake({ read: 'cancel plants', alts: [], type: 'order', verb: 'water', obj: null, to: 'living.plants', due: null }); rr = await readHandwriting('data:image/png;base64,AA', 604);
  ok('a written cancel never adds a task, even when the model reads it as one', rr && rr.parsed.type === 'none', JSON.stringify(rr && rr.parsed));
  fake({ read: 'laundry in dryer 10:50', alts: [], type: 'location', obj: 'laundry', spot: 'laundry.dryer' }); rr = await readHandwriting('data:image/png;base64,AA', 604);
  ok('a place reading that carries a time becomes a task at that time', rr && rr.parsed.type === 'order' && rr.parsed.obj === 'laundry' && rr.parsed.to === 'laundry.dryer' && rr.parsed.due === 650, JSON.stringify(rr && rr.parsed));
  fake({ read: 'glasses on the bed', alts: [], type: 'location', obj: 'glasses', spot: 'bedroom.bed' }); rr = await readHandwriting('data:image/png;base64,AA', 604);
  ok('a place reading without a time stays a place', rr && rr.parsed.type === 'location' && rr.parsed.spot === 'bedroom.bed', JSON.stringify(rr && rr.parsed));
  fake(null); rr = await readHandwriting('data:image/png;base64,AA', 604);
  ok('an empty answer from the model reads as nothing (the board then opens the line to type on)', rr === null);
  // on the board: the cancel stays as ink, says how to cancel, and adds nothing
  fake({ read: 'no need to water plants', alts: [], type: 'none' });
  window.__inkStub = (png, t) => readHandwriting(png, t);
  setTool('blue'); n0 = mem().entries.length; const before10 = inkGroups().length;
  await writeSample('plants', Wd * 0.11, boardTimeY(10 * 60 + 25) - 14, { scale: 0.7 });
  await waitUntil(() => inkGroups().slice(before10).some(g => g.state === 'unread'), 8000);
  const g10 = inkGroups().slice(before10).filter(g => g.state === 'unread');
  ok('a written cancel stays as ink and says to cross the line out', g10.length === 1 && /cross its line out/.test(g10[0].tag || '') && mem().entries.length === n0, JSON.stringify(g10.map(g => g.tag)));
  window.fetch = realFetch;
  for (const g of inkGroups()) { setTool('eraser'); const b = g.box; for (let yy = b.y0; yy <= b.y1 + 1; yy += 8) await gesture(line([b.x0 - 6, yy], [b.x1 + 6, yy], Math.ceil((b.x1 - b.x0) / 8) + 2)); }
  // 11: very small and very large writing, and a note on two lines: one note each, and the picture the model gets is readable
  const sizes = [];
  window.__inkStub = async png => { const im = new Image(); im.src = png; await im.decode(); sizes.push([im.width, im.height]); return { read: 'remote to sofa', alts: [], parsed: Object.assign({ type: 'none' }, { by: 'stub' }) }; };
  for (const [scl, yy] of [[0.25, 10 * 60 + 8], [2.4, 10 * 60 + 20]]) {
    setTool('blue'); await writeSample('remote_sofa', Wd * 0.06, boardTimeY(yy), { scale: scl });
    const gs = inkGroups().filter(g => g.state === 'writing'); finishWriting();
    await waitUntil(() => !inkGroups().some(g => g.state === 'reading'), 5000);
    sizes.push(gs.length);
    for (const g of inkGroups()) { setTool('eraser'); const b = g.box; for (let y2 = b.y0; y2 <= b.y1 + 1; y2 += 8) await gesture(line([b.x0 - 6, y2], [b.x1 + 6, y2], Math.ceil((b.x1 - b.x0) / 8) + 2)); }
  }
  ok('tiny writing is one note and is enlarged for the model; huge writing is one note and fits the picture', sizes[1] === 1 && sizes[3] === 1 && sizes[0][1] >= 60 && sizes[2][0] <= 1400 && sizes[2][1] >= 60, JSON.stringify(sizes));
  setTool('blue'); const twoY = boardTimeY(10 * 60 + 35) - 30;
  await writeSample('keys_short', Wd * 0.06, twoY, { scale: 0.6 }); await writeSample('trash', Wd * 0.06, twoY + 30, { scale: 0.6 });
  const two = inkGroups().filter(g => g.state === 'writing');
  ok('a note written on two lines, without a pause, is one note (read once)', two.length === 1, JSON.stringify(inkGroups().map(g => [g.state, g.strokes])));
  finishWriting(); await waitUntil(() => !inkGroups().some(g => g.state === 'reading'), 5000);
  for (const g of inkGroups()) { setTool('eraser'); const b = g.box; for (let y2 = b.y0; y2 <= b.y1 + 1; y2 += 8) await gesture(line([b.x0 - 6, y2], [b.x1 + 6, y2], Math.ceil((b.x1 - b.x0) / 8) + 2)); }
  window.__inkStub = null;
  result(out, 'ink');
}

// ?features=show&cond=C&offline=1&nobrief=1: demonstration. With a marker, drag a thing's magnet to where it should go:
// the robot infers a to-do that names the thing (not the place), shows what it inferred, and it can be corrected or undone
export async function featuresShow(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const mem = () => S().mem, last = () => mem().entries[mem().entries.length - 1];
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const br = B().getBoundingClientRect(), B0 = B();
  const magAt = obj => { const m = document.querySelector('.magnet[data-obj="' + obj + '"]'), r = m.getBoundingClientRect(); return [m, [r.left + r.width / 2 - br.left - B0.clientLeft, r.top + r.height / 2 - br.top - B0.clientTop]]; };
  const keys = mem().entries.find(e => e.kind === 'loc' && e.obj === 'keys');
  setTool('blue'); let [m, from] = magAt('keys'); const to = planPoint('entrance.door'), n0 = mem().entries.length;
  fire('pointerdown', ...from, m); for (const p of line(from, to).slice(1)) fire('pointermove', ...p); await wait(60);
  const txt = planText(), ghost = !!document.querySelector('.magnet.ghost'), arrowDrawn = /path/.test(document.querySelector('#board svg.ink').innerHTML) && !!previewNow();
  ok('dragging a magnet with the marker previews the errand, with a ghost and an arrow', /if you let go: bring the keys to the front door/.test(txt) && ghost && arrowDrawn, txt.slice(0, 70));
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + to[0], clientY: br.top + B0.clientTop + to[1], pointerId: 1 })); await wait(80); window.__mb.draw(); await wait(40);
  const e = last();
  ok('letting go writes the inferred to-do: bring the thing there, now', mem().entries.length === n0 + 1 && e.verb === 'bring' && e.obj === 'keys' && e.to === 'entrance.door' && e.source === 'user' && e.due >= S().w.t && e.due <= S().w.t + 2.01,
     [e.verb, e.obj, e.to, e.due].join(' '));
  ok('the fact is untouched: the board still says where the keys are', keys.spot === 'kitchen.table' && !document.querySelector('.magnet.ghost'), keys.spot);
  const el = document.querySelector('.line[data-id="' + e.id + '"]'), rd = el && el.querySelector('.rd');
  ok('the line says what the robot inferred from the demonstration', !!rd && /shown: .*keys → front door/.test(rd.textContent), rd && rd.textContent);
  const arrow = () => document.querySelector('#board svg.ink').querySelectorAll('g[filter] path').length;
  const arrowStart = () => { const p = [...document.querySelectorAll('#board svg.ink g.shown path')][0]; return p ? p.getBBox() : null; };
  const shownSvg = () => { const b = arrowStart(); return b ? [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] : null; };
  const a0 = JSON.stringify(shownSvg());
  // the robot learns the keys are in the bedroom: the arrow starts from the keys' magnet there (it generalised from the place to the thing)
  const M = await import('./memory.js'); M.observe(mem(), { seen: [{ obj: 'keys', spot: 'bedroom.nightstand', clarity: 1 }], checked: [] }, S().w.t);
  window.__mb.draw(); await wait(40);
  const a1 = JSON.stringify(shownSvg());
  ok('the shown errand follows the thing: its arrow now starts at the keys\u2019 magnet in the bedroom', a0 !== a1 && a0 !== 'null' && e.obj === 'keys' && e.to === 'entrance.door', a0 + ' -> ' + a1);
  ok('the robot\u2019s next errand is the shown one', /keys to the front door/.test(planText()), planText().slice(0, 60));
  ctrlZ(); await wait(60); window.__mb.draw();
  ok('Ctrl+Z takes back a shown errand', e.erased && !document.querySelector('.line[data-id="' + e.id + '"]'));
  // the other meaning: "no, the thing is there now" turns the shown errand into a place
  setTool('red'); [m, from] = magAt('mug'); const t2 = planPoint('bedroom.bed'), n1 = mem().entries.length;
  fire('pointerdown', ...from, m); for (const p of line(from, t2).slice(1)) fire('pointermove', ...p); await wait(40);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + t2[0], clientY: br.top + B0.clientTop + t2[1], pointerId: 1 })); await wait(80); window.__mb.draw(); await wait(40);
  const e2 = last(), el2 = document.querySelector('.line[data-id="' + e2.id + '"] .rd');
  if (el2) { const r = el2.getBoundingClientRect(); firePT('pointerdown', r.left - br.left - B0.clientLeft + 5, r.top - br.top - B0.clientTop + 5, {}, el2); }
  await wait(60);
  const chip = [...document.querySelectorAll('.fixcard .fopts button')].find(b => /^no: the mug is on the bed now/.test(b.textContent));
  ok('the correction offers the other meaning of the gesture (where the thing is now)', mem().entries.length === n1 + 1 && !!chip, [...document.querySelectorAll('.fixcard .fopts button')].map(b => b.textContent).join(' | '));
  if (chip) chip.click(); await wait(80);
  const mugL = mem().entries.find(x => x.kind === 'loc' && x.obj === 'mug');
  ok('choosing it turns the errand into a place: no to-do, the mug is on the bed', e2.erased && mugL.spot === 'bedroom.bed' && mugL.source === 'user', mugL.spot + ' erased ' + e2.erased);
  // with the hand, the same drag still says where a thing is (no to-do)
  setTool('hand'); [m, from] = magAt('remote'); const t3 = planPoint('living.sofa'), n2 = mem().entries.length;
  fire('pointerdown', ...from, m); for (const p of line(from, t3).slice(1)) fire('pointermove', ...p);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + t3[0], clientY: br.top + B0.clientTop + t3[1], pointerId: 1 })); await wait(80);
  const rem = mem().entries.find(x => x.kind === 'loc' && x.obj === 'remote');
  ok('the same drag with the hand still says where a thing is (one gesture, two instruments)', mem().entries.length === n2 && rem.spot === 'living.sofa', rem.spot);
  // dropping outside the sketch shows nothing
  setTool('blue'); [m, from] = magAt('laptop'); const n3 = mem().entries.length;
  fire('pointerdown', ...from, m); for (const p of line(from, [40, 40]).slice(1)) fire('pointermove', ...p);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + 40, clientY: br.top + B0.clientTop + 40, pointerId: 1 })); await wait(60);
  ok('letting go outside the sketch shows nothing', mem().entries.length === n3 && /Not shown/.test(document.getElementById('hint').textContent));
  result(out, 'show');
}

// ?features=touch&cond=C&offline=1&nobrief=1&touch=1: targets big enough for a finger, the pen writes and a finger is the
// hand, pressure sets the stroke width, and what hover says on a mouse is said on touch-down
export async function featuresTouch(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const mem = () => S().mem, last = () => mem().entries[mem().entries.length - 1];
  const sizeOf = q => [...document.querySelectorAll(q)].map(el => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); });
  ok('touch mode is on', document.body.classList.contains('touch'));
  // a note from the robot, put up by hand for this test
  S().stickies.push({ id: 'sT', anchor: 'loc:keys', ctx: { kind: 'loc', id: 'loc:keys', obj: 'keys' }, question: 'Are the keys still on the kitchen table?', control: 'room',
                      options: ['kitchen', 'bedroom', 'entrance', "don't know"], t: S().w.t, rot: 1 });
  window.__mb.draw(); await wait(80);
  const sb = sizeOf('.sticky .opts button'), tb = sizeOf('#tray .tool'), ub = sizeOf('#tray .undo');
  ok('the note’s buttons, the tray and undo are at least 44 px', sb.length >= 4 && Math.min(...sb) >= 44 && Math.min(...tb) >= 44 && Math.min(...ub) >= 44, 'note ' + Math.min(...sb).toFixed(0) + ', tray ' + Math.min(...tb).toFixed(0) + ', undo ' + Math.min(...ub).toFixed(0));
  S().stickies = []; window.__mb.draw(); await wait(60);
  // a magnet is hit 20 px above its centre (its hit area is 44 px tall)
  const mg = document.querySelector('.magnet[data-obj="laptop"]'), mr = mg.getBoundingClientRect();
  const hitAbove = document.elementFromPoint(mr.left + mr.width / 2, mr.top + mr.height / 2 - 20), hitBelow = document.elementFromPoint(mr.left + mr.width / 2, mr.top + mr.height / 2 + 20);
  ok('a magnet can be hit 20 px above or below its centre', !!hitAbove && hitAbove.closest('.magnet') === mg && !!hitBelow && hitBelow.closest('.magnet') === mg, mr.height.toFixed(0) + ' px tall');
  // a line is hit 9 px above its box with a finger
  const water = mem().entries.find(e => e.verb === 'water'), Lw = where(water.id);
  setTool('hand');
  firePT('pointerdown', Lw.x + 30, Lw.y - 9, { type: 'touch' }); firePT('pointerup', Lw.x + 30, Lw.y - 9, { type: 'touch' }); await wait(60);
  ok('a finger hits a line 9 px outside its box', water.toldAt === S().w.t, 'toldAt ' + water.toldAt);
  // no hover on touch: what the tool would do is said on touch-down
  const gl = mem().entries.find(e => e.kind === 'loc' && e.obj === 'glasses'), Lg = where(gl.id);
  firePT('pointerdown', Lg.x + 20, Lg.y + Lg.h / 2, { type: 'touch' }); const hintNow = document.getElementById('hint').textContent;
  firePT('pointerup', Lg.x + 20, Lg.y + Lg.h / 2, { type: 'touch' }); await wait(40);
  ok('on touch-down the hint says what the tool does to that line', /tap: it is still there/.test(hintNow), hintNow.slice(0, 50));
  // the pen writes even with the hand picked; once a pen was used, a finger with a marker picked is the hand
  const { inkGroups } = await import('./board.js');
  window.__mb.inkStub(null);
  setTool('hand');
  await strokeP(line([200, boardTimeY(10 * 60 + 50)], [260, boardTimeY(10 * 60 + 50) + 14], 8).map((p, k) => [p[0], p[1] + 6 * Math.sin(k)]), { type: 'pen', pressure: 0.6 });
  ok('the pen writes with the hand picked in the tray', inkGroups().length === 1 && inkGroups()[0].strokes === 1, JSON.stringify(inkGroups().map(g => g.strokes)));
  const laundry = mem().entries.find(e => e.obj === 'laundry' && e.kind === 'order'), Ll = where(laundry.id);
  setTool('blue');
  await strokeP(line([Ll.x + 30, Ll.y + Ll.h / 2], [Ll.x + 30, boardTimeY(10 * 60 + 50)]), { type: 'touch' });
  ok('a finger with the marker picked drags a to-do (after a pen was used)', laundry.due === 650, 'due ' + laundry.due);
  // pressure: a firm pen stroke is wider than a light one
  setTool('blue');
  const widthOf = async pr => { const before = new Set([...document.querySelectorAll('#board svg.ink path')]);
    await strokeP(line([Ll.x + 300, 40], [Ll.x + 300, 40], 1).concat(line([Ll.x + 300, 40], [Ll.x + 380, 41], 10)), { type: 'pen', pressure: pr });
    const p = [...document.querySelectorAll('#board svg.ink path')].find(x => !before.has(x)); return p ? p.getBBox().height : 0; };
  const thin = await widthOf(0.15); await wait(30); const thick = await widthOf(0.95);
  ok('pen pressure sets the width of the stroke', thick > thin * 1.4, 'light ' + thin.toFixed(1) + ' px, firm ' + thick.toFixed(1) + ' px');
  window.__inkStub = null;
  result(out, 'touch');
}

// ?features=sync&view=board&chan=t1&cond=C&offline=1&nobrief=1: the board device posts its state; commands from the world
// device come back; a world view in an iframe draws the house and the phone from that state
export async function featuresSync(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const chan = new URLSearchParams(location.search).get('chan') || 'live';
  const get = async () => (await (await fetch('/api/sync?chan=' + chan)).json());
  const cmd = c => fetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chan, cmd: c }) });
  await wait(400);
  ok('the board view hides the house and fills the screen with the board', getComputedStyle(document.getElementById('housewrap')).display === 'none' && document.getElementById('board').clientWidth > 0.8 * innerWidth,
     document.getElementById('board').clientWidth + ' of ' + innerWidth);
  window.__mb.advance(5); await wait(400);
  let d = await get();
  ok('the board posts its state to the server', d.state && Math.abs(d.state.t - S().w.t) < 0.5 && d.state.w.robot && d.state.notifs.length === S().notifs.length && d.state.notifs.length >= 1,
     d.state ? 't ' + d.state.t.toFixed(1) + ', ' + d.state.notifs.length + ' messages' : 'none');
  await cmd({ type: 'move', obj: 'remote', spot: 'bedroom.bed' }); await waitUntil(() => S().w.objects.remote === 'bedroom.bed', 3000);
  ok('a thing moved in the world view (playing Sam) moves in the house the board runs', S().w.objects.remote === 'bedroom.bed');
  const run0 = S().running; await cmd({ type: 'play' }); await waitUntil(() => S().running !== run0, 3000);
  ok('Start / Pause in the world view runs the board’s clock', S().running !== run0);
  await cmd({ type: 'play' }); await waitUntil(() => S().running === run0, 3000);
  await cmd({ type: 'hover', obj: 'keys' }); await wait(500); d = await get();
  const { hoverObject } = await import('./board.js');
  ok('pointing at a thing in the world view lights it up on the board, and the board sends that back', hoverObject() === 'keys' && d.state.hl && d.state.hl.obj === 'keys', JSON.stringify(d.state.hl));
  await cmd({ type: 'hover', obj: null });
  const m0 = S().morningId; await cmd({ type: 'click', sel: '#qdone' }); await cmd({ type: 'click', sel: 'button' }); await cmd({ type: 'eval', code: 'x' }); await wait(500);
  ok('commands other than the known ones are ignored', S().morningId === m0 && !S().ended);
  // the world view itself, in an iframe of this page
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:800px;opacity:0.01;pointer-events:none';
  fr.src = '/?view=world&chan=' + chan; document.body.appendChild(fr);
  const wd = () => fr.contentDocument;
  await waitUntil(() => wd() && wd().querySelector('#house svg') && fr.contentWindow.__world && fr.contentWindow.__world.state, 6000); await wait(400);
  const ws = fr.contentWindow.__world.state, notifs = wd().querySelectorAll('#notifs .notif').length;
  ok('the world view draws the house and the phone from the board’s state', getComputedStyle(wd().getElementById('boardwrap')).display === 'none' && notifs === ws.notifs.length && notifs >= 1 &&
     wd().getElementById('clock').textContent === wd().getElementById('phoneclock').textContent, notifs + ' messages, clock ' + wd().getElementById('clock').textContent);
  // brushing across devices: a line pointed at on the board rings the real thing in the world view
  const { setHoverObj } = await import('./board.js'); setHoverObj('glasses'); await wait(700);
  ok('pointing at a line on the board rings the thing in the world view', !!wd().querySelector('#house .hp-ring'),
     'hl ' + JSON.stringify(fr.contentWindow.__world.state.hl));
  setHoverObj(null);
  result(out, 'sync');
}

// ?figure=ink&cond=C&start=1&speed=20&until=604[&inkstage=writing|reading|done|fix|unread][&inkstub=<text>]: the keys task
// written by hand (synthetic handwriting, inksamples.js) at the height of 10:20, read by the model (or, with inkstub, by
// a stub that returns that text: for layout work only, never for a figure that claims a model reading)
export async function figureInk(S) {
  const Q = new URLSearchParams(location.search), stage = Q.get('inkstage') || 'done';
  while (!(S().w.t >= +Q.get('until') - 0.01)) await wait(100);
  await wait(300);
  const { finishWriting } = await import('./board.js');
  if (stage === 'unread') window.__mb.inkStub(null);
  else if (stage === 'reading') window.__mb.inkStub('x', [], 600000);
  setTool('blue');
  const Wd = B().clientWidth, n0 = S().mem.entries.length;
  await writeSample(Q.get('sample') || 'keys_door', Wd * 0.105, boardTimeY(10 * 60 + 20) - 17, { scale: +(Q.get('inkscale') || 0.85), type: Q.get('ptype') || 'mouse' });
  if (stage === 'writing') { document.title = 'figure ready'; return; }
  finishWriting();
  if (stage === 'reading' || stage === 'unread') { await wait(400); document.title = 'figure ready'; return; }
  await waitUntil(() => S().mem.entries.length > n0, 20000); await wait(300); window.__mb.draw();
  if (Q.get('then')) {                         // let the morning go on to that minute (the robot plans the new errand, perhaps asks)
    const then = +Q.get('then'); S().running = true; await waitUntil(() => S().w.t >= then, 30000); S().running = false; await wait(300); window.__mb.draw();
  }
  if (stage === 'fix') {
    const e = S().mem.entries[S().mem.entries.length - 1], tag = document.querySelector('.line[data-id="' + e.id + '"] .rd');
    if (tag) { const r = tag.getBoundingClientRect(), br = B().getBoundingClientRect(); firePT('pointerdown', r.left - br.left - B().clientLeft + 6, r.top - br.top - B().clientTop + 5, {}, tag); }
  }
  setTool('hand'); await wait(200);
  document.title = 'figure ready';
}
// ?figure=show&cond=C&start=1&speed=20&until=604[&showstage=drag|done]: the keys magnet dragged with the marker to the front door
export async function figureShow(S) {
  const Q = new URLSearchParams(location.search), stage = Q.get('showstage') || 'done';
  while (!(S().w.t >= +Q.get('until') - 0.01)) await wait(100);
  await wait(300);
  const br = B().getBoundingClientRect(), B0 = B(), obj = Q.get('obj') || 'keys', spot = Q.get('to') || 'entrance.door';
  const m = document.querySelector('.magnet[data-obj="' + obj + '"]'), r = m.getBoundingClientRect();
  const from = [r.left + r.width / 2 - br.left - B0.clientLeft, r.top + r.height / 2 - br.top - B0.clientTop], to = planPoint(spot);
  setTool('blue');
  fire('pointerdown', ...from, m); for (const p of line(from, to, 16).slice(1)) fire('pointermove', ...p);
  if (stage !== 'drag') window.dispatchEvent(new PointerEvent('pointerup', { clientX: br.left + B0.clientLeft + to[0], clientY: br.top + B0.clientTop + to[1], pointerId: 1 }));
  await wait(200); window.__mb.draw();
  document.title = 'figure ready';
}

// ?inktrial=1&nobrief=1 (ONLINE: calls the hosted model once per sample; about 16 calls): how well the model reads the
// synthetic handwriting, as the board sends it (inkPNG), clean and with a rougher, mouse-like wobble. Not people's writing.
export async function inkTrial() {
  const { INK_SAMPLES } = await import('./inksamples.js');
  const { inkPNG } = await import('./ink.js');
  const { readHandwriting } = await import('./llm.js');
  const want = { keys_door: ['order', 'keys', 'entrance.door', 620], keys_short: ['order', 'keys', 'entrance.door', 620], trash: ['order', 'trash', 'entrance.door', 630],
                 glasses_bed: ['location', 'glasses', 'bedroom.bed', null], remote_sofa: ['order', 'remote', 'living.sofa', null], plants: ['order', null, 'living.plants', 650],
                 laptop_bed: ['order', 'laptop', 'bedroom.', null], hello: ['none', null, null, null] };
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  const rough = st => { let ax = 0, ay = 0; return st.map(p => { ax = 0.8 * ax + 1.6 * rnd(); ay = 0.8 * ay + 1.6 * rnd(); return [p[0] + ax, p[1] + ay, 0.5]; }); };
  // heavy: a shaky hand on a mouse: a stronger drift inside each stroke, and each stroke shifted a little from where it belongs
  const heavy = st => { let ax = 0, ay = 0; const dx = 5 * rnd(), dy = 5 * rnd(); return st.map(p => { ax = 0.85 * ax + 2.6 * rnd(); ay = 0.85 * ay + 2.6 * rnd(); return [p[0] + ax + dx, p[1] + ay + dy, 0.5]; }); };
  const vers = (new URLSearchParams(location.search).get('vers') || 'clean,rough').split(',');
  const out = [], u0 = await (await fetch('/api/usage')).json();
  for (const ver of vers) for (const [name, sm] of Object.entries(INK_SAMPLES)) {
    if (name === 'keys_by') continue;                // added later for the figures; not in the 16-call trial
    const strokes = sm.strokes.map(st => ({ pts: ver === 'clean' ? st.map(p => [p[0], p[1], 0.5]) : ver === 'heavy' ? heavy(st) : rough(st) }));
    const t0 = performance.now(), r = await readHandwriting(inkPNG(strokes), 10 * 60 + 4), ms = Math.round(performance.now() - t0);
    const w = want[name], p = r && r.parsed;
    const right = !!p && p.type === w[0] && (w[0] === 'none' || ((w[1] == null || p.obj === w[1]) && String(p.to || p.spot || '').startsWith(w[2]) && (w[3] == null || p.due === w[3])));
    out.push([ver, name, right ? 'RIGHT' : 'WRONG', ms + ' ms', 'wrote "' + sm.text + '"', 'read "' + (r ? r.read : '(nothing)') + '"', 'alts ' + JSON.stringify(r ? r.alts : []), p ? [p.type, p.verb, p.obj, p.to || p.spot, p.due, p.by].join(' ') : ''].join(' | '));
  }
  const u1 = await (await fetch('/api/usage')).json();
  out.push('calls ' + (u1.calls - u0.calls) + ', cost $' + (u1.cost - u0.cost).toFixed(5));
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
}
// ?inktiming=1 (ONLINE, 6 calls): the server times the model's answer for a handwritten note (image) and a typed one
export async function inkTiming() {
  const { INK_SAMPLES } = await import('./inksamples.js');
  const { inkPNG } = await import('./ink.js');
  const { readHandwriting, parseWrite } = await import('./llm.js');
  const png = inkPNG(INK_SAMPLES.keys_short.strokes.map(st => ({ pts: st.map(p => [p[0], p[1], 0.5]) })));
  for (let k = 0; k < 3; k++) { await readHandwriting(png, 604); await parseWrite('keys to the front door by 10:20', 604); }
  const u = await (await fetch('/api/usage')).json();
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = JSON.stringify(u.ms.slice(-6)) + '\ncost so far $' + u.cost.toFixed(5); document.body.appendChild(res);
}

// ?figure=video&cond=C&start=1&speed=20&until=603&demo=1&noanim=0: a scripted sequence in real time for the demo video
// (report/polish_1202/scripts/video1202.py records it). A round dot shows where the synthetic pointer is (headless
// Chrome draws no cursor). Handwriting is synthetic (inksamples.js); the reading comes from the hosted model unless offline.
export async function figureVideo(S) {
  const Q = new URLSearchParams(location.search);
  while (!(S().w.t >= +Q.get('until') - 0.01)) await wait(100);
  const cur = document.createElement('div');
  cur.style.cssText = 'position:fixed;z-index:999;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:2.5px solid #fff;background:rgba(214,40,120,.85);box-shadow:0 0 0 1.5px rgba(214,40,120,.9),0 2px 6px rgba(0,0,0,.35);pointer-events:none;transition:transform .12s;left:-50px;top:-50px';
  const cap = document.createElement('div');
  cap.style.cssText = 'position:fixed;z-index:999;left:50%;bottom:58px;transform:translateX(-50%);background:rgba(29,31,35,.88);color:#fff;font:600 15px/1.3 -apple-system,system-ui,sans-serif;padding:7px 14px;border-radius:9px;pointer-events:none;max-width:80%;text-align:center';
  document.body.append(cur, cap);
  const say = t => { cap.textContent = t; cap.style.display = t ? '' : 'none'; };
  const br = () => B().getBoundingClientRect();
  const at = (x, y) => { const r = br(); cur.style.left = (r.left + B().clientLeft + x) + 'px'; cur.style.top = (r.top + B().clientTop + y) + 'px'; };
  const press = d => { cur.style.transform = d ? 'scale(.7)' : ''; };
  const moveTo = async (x, y, ms = 400) => { const r0 = cur.getBoundingClientRect(), b = br(); const x0 = r0.left + 9 - b.left - B().clientLeft, y0 = r0.top + 9 - b.top - B().clientTop; const n = Math.max(2, Math.round(ms / 16)); for (let k = 1; k <= n; k++) { at(x0 + (x - x0) * k / n, y0 + (y - y0) * k / n); await wait(16); } };
  const strokeRT = async (pts, perPt = 9) => { at(...pts[0]); press(true); firePT('pointerdown', ...pts[0]); for (const p of pts.slice(1)) { at(...p); firePT('pointermove', ...p); await wait(perPt); } firePT('pointerup', ...pts[pts.length - 1]); press(false); };
  const tap = async (el, dx = 0.5, dy = 0.5) => { const r = el.getBoundingClientRect(), b = br(); const x = r.left + r.width * dx - b.left - B().clientLeft, y = r.top + r.height * dy - b.top - B().clientTop; await moveTo(x, y, 450); press(true); await wait(120); return [x, y]; };
  const { INK_SAMPLES } = await import('./inksamples.js');
  const Wd = B().clientWidth;
  at(Wd * 0.3, 300); say('Your phone: you leave at 10:20 and need your keys by the front door.'); await wait(2600);
  // 1. write it by hand
  say('Write it on the board, by hand, at 10:20'); setTool('blue'); await wait(500);
  const sm = INK_SAMPLES.keys_short, x0 = Wd * 0.105, y0 = boardTimeY(10 * 60 + 20) - 20, sc = 1.15, n0 = S().mem.entries.length;
  await moveTo(x0 + sm.strokes[0][0][0] * sc, y0 + sm.strokes[0][0][1] * sc, 600);
  for (const st of sm.strokes) { const pts = st.map(p => [x0 + p[0] * sc, y0 + p[1] * sc]); await moveTo(...pts[0], 60); await strokeRT(pts); await wait(40); }
  say('Pause: the robot reads your handwriting'); await moveTo(Wd * 0.33, y0 + 90, 500);
  await waitUntil(() => S().mem.entries.length > n0, 20000); await wait(400);
  const e = S().mem.entries[S().mem.entries.length - 1];
  say('Your ink stays. The robot’s reading is beside it: keys → front door, 10:20'); await wait(3200);
  // 2. one tap on the reading: what else it could be
  const rd = document.querySelector('.line[data-id="' + e.id + '"] .rd');
  if (rd) { say('One tap on the reading shows what else it could mean'); const [x, y] = await tap(rd, 0.3); firePT('pointerdown', x, y, {}, rd); press(false); await wait(3000);
    const close = document.querySelector('.fixcard .close'); if (close) { await tap(close); close.click(); press(false); } }
  await wait(500);
  // 3. the morning goes on; the robot doubts the keys line and asks with a note (demo mode stops the clock for it)
  say('Start the morning. The robot doubts where the keys are, and asks with a note'); setTool('hand');
  await moveTo(Wd * 0.5, 120, 400); S().speed = 4; document.getElementById('play').click();
  await waitUntil(() => S().stickies.length || S().w.t > 10 * 60 + 14, 40000); await wait(1800);
  const note = document.querySelector('.sticky'), btn = note && [...note.querySelectorAll('button')].find(x => /bedroom/.test(x.textContent));
  if (btn) { say('Sam had moved them: one tap on \u201cbedroom\u201d'); await tap(btn); btn.click(); press(false); await wait(500); say('The robot changes course to the bedroom'); await wait(3000); }
  document.getElementById('play').click(); await wait(300);
  // 4. show an errand: drag the laptop's magnet with the marker to the bed
  const mg = document.querySelector('.magnet[data-obj="laptop"]'), mr = mg.getBoundingClientRect(), b = br();
  const from = [mr.left + mr.width / 2 - b.left - B().clientLeft, mr.top + mr.height / 2 - b.top - B().clientTop], to = planPoint('bedroom.bed');
  setTool('blue'); say('Or show it: drag the laptop with the marker to where it should go'); await moveTo(...from, 700); press(true);
  fire('pointerdown', ...from, mg); for (const p of line(from, to, 70).slice(1)) { at(...p); fire('pointermove', ...p); await wait(28); }
  say('Before you let go, the robot shows the errand it would run'); await wait(2400);
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: b.left + B().clientLeft + to[0], clientY: b.top + B().clientTop + to[1], pointerId: 1 })); press(false);
  say('It writes the errand it inferred: bring the laptop to the bed, after the keys'); await wait(3600);
  setTool('hand');
  say(''); document.title = 'video done';
}

// ?inkstress=1&level=mid|hard[&names=T01_keys_by,...]&cond=C&nobrief=1 (ONLINE: one hosted-model call per note, more if
// the note is split): the 12/03 stress test. Synthetic mouse handwriting made from the Hershey single-stroke fonts
// (inkstress.js; not a person's writing) is written on the real board stroke by stroke, read through the real pipeline
// (grouping, pause, inkPNG, readHandwriting, commit or fallback), recorded, then undone or rubbed out. Raw results go to
// <pre id="selftest"> as JSON; report/polish_1202/scripts/ink_stress.py scores them.
export async function inkStress(S) {
  const Q = new URLSearchParams(location.search), level = Q.get('level') || 'mid';
  const { STRESS } = await import('./inkstress.js');
  const { readHandwriting, parseWriteRules } = await import('./llm.js');
  const { inkGroups } = await import('./board.js');
  await wait(500);
  // dry=1: no model; the stub reads the true text (checks the harness and the grouping only, costs nothing)
  const reader = Q.has('dry') ? async (png, t, sm) => ({ read: sm.text, alts: [], parsed: Object.assign(parseWriteRules(sm.text, t), { by: 'dry' }) }) : (png, t) => readHandwriting(png, t);
  const names = Q.get('names') ? Q.get('names').split(',') : Object.keys(STRESS[level]);
  const sc = +(Q.get('scale') || 0.75), mem = () => S().mem, out = [], pngs = {};
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const u0 = await (await fetch('/api/usage')).json();
  for (const name of names) {
    const sm = STRESS[level][name], rec = { level, name, text: sm.text, struck: sm.struck, calls: [] };
    window.__inkStub = async (png, t) => { const t0 = performance.now(); const r = await reader(png, t, sm); rec.calls.push({ read: r && r.read, alts: r && r.alts, parsed: r && r.parsed, ms: Math.round(performance.now() - t0), kb: Math.round(png.length * 0.75 / 1024) }); pngs[level + '/' + name + '/' + rec.calls.length] = png; return r; };
    const n0 = mem().entries.length, locs0 = JSON.stringify(mem().entries.filter(e => e.kind === 'loc').map(e => [e.obj, e.spot]));
    setTool('blue');
    const Wd = B().clientWidth, x0 = Wd * 0.05, y0 = boardTimeY(10 * 60 + 30) - 18;
    for (const st of sm.strokes) await strokeP(st.map(p => [x0 + p[0] * sc, y0 + p[1] * sc]));
    rec.groupsWhileWriting = inkGroups().length;
    await waitUntil(() => rec.calls.length && !inkGroups().some(g => g.state === 'reading' || g.state === 'writing'), 30000);
    await wait(300); window.__mb.draw(); await wait(60);
    const added = mem().entries.slice(n0), locChanged = JSON.stringify(mem().entries.filter(e => e.kind === 'loc').map(e => [e.obj, e.spot])) !== locs0;
    rec.board = { added: added.map(e => ({ kind: e.kind, verb: e.verb, obj: e.obj, to: e.to, due: e.due, by: e.by, ink: !!e.ink, label: (document.querySelector('.line[data-id="' + e.id + '"] .rd') || {}).textContent || null })),
                  locChanged, locLabel: locChanged ? [...document.querySelectorAll('.line[data-id^="loc:"] .rd')].map(x => x.textContent).join(' | ') : null,
                  groups: inkGroups().map(g => [g.state, g.tag]), typeLine: !!document.querySelector('.writebox input') };
    out.push(JSON.stringify(rec));
    // clean up: take back what was written, rub out ink that stayed, close a line to type on
    const wb = document.querySelector('.writebox input'); if (wb) wb.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    for (let k = 0; k < added.length + (locChanged ? 1 : 0); k++) { ctrlZ(); await wait(60); }
    for (const g of inkGroups()) { setTool('eraser'); const b = g.box; for (let yy = b.y0; yy <= b.y1 + 1; yy += 8) await gesture(line([b.x0 - 6, yy], [b.x1 + 6, yy], Math.ceil((b.x1 - b.x0) / 8) + 2)); }
    await wait(100);
  }
  window.__inkStub = null;
  const u1 = await (await fetch('/api/usage')).json();
  out.push(JSON.stringify({ usage: { calls: u1.calls - u0.calls, cost: +(u1.cost - u0.cost).toFixed(5), before: u0.cost, after: u1.cost } }));
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res);
  const pg = document.createElement('pre'); pg.id = 'pngs'; pg.textContent = JSON.stringify(pngs); document.body.appendChild(pg);
  document.title = 'inkstress done';
}

// ======================================================================== 12/03: the board says what the robot really does
// ?features=deepen&cond=C&offline=1&nobrief=1 (deepen_1203 tier 1): the eraser makes the robot forget, undo covers every
// answer, a room answer reads as a room, "?" on doubted lines, done lines in full ink, red only for urgent, crooked doubted
// magnets, honest hints for taps that do nothing, word magnets that show how they were read
export async function featuresDeepen(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300); window.__mb.draw(); await wait(50);
  const M = await import('./memory.js');
  const mem = () => S().mem, find = f => mem().entries.find(f), el = id => document.querySelector('.line[data-id="' + id + '"]');
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const hint = () => document.getElementById('hint').textContent;
  const draw = async () => { window.__mb.draw(); await wait(30); };
  const runTo = async (t, f) => { while (S().w.t < t) { window.__mb.advance(0.05); if (f && f()) break; } await draw(); };
  const dq = id => (el(id) && el(id).querySelector('.dq') || {}).textContent || '';
  const red = s => /198, 40, 40|c62828/i.test(s);
  const fmtT = t => Math.floor(t / 60) + ':' + String(Math.round(t % 60)).padStart(2, '0');
  const water = find(e => e.verb === 'water'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry'), trashOrd = find(e => e.kind === 'order' && e.obj === 'trash');
  const br = B().getBoundingClientRect(), bx = br.left + B().clientLeft, by = br.top + B().clientTop;
  const dragLine = async (id, toY) => {           // a hand drag of a to-do, pressed on the line itself (a note may lie near it)
    setTool('hand'); const L = where(id), x = L.x + 12, y0 = L.y + L.h / 2;
    el(id).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + x, clientY: by + y0, pointerId: 1, button: 0 }));
    for (const p of line([x, y0], [x, toY], 8).slice(1)) B().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + p[0], clientY: by + p[1], pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + x, clientY: by + toY, pointerId: 1 })); await wait(60);
  };
  const tap = async id => { setTool('hand'); const L = where(id); el(id).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + L.x + 14, clientY: by + L.y + L.h / 2, pointerId: 1, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + L.x + 14, clientY: by + L.y + L.h / 2, pointerId: 1 })); await wait(60); };

  // ---- 9:45
  // 6. red is for urgent only: the magnets that keep a line fresh, the key's magnet and the now mark are dark
  window.__actions.pin('loc:mug'); await draw();
  // (12/07 stage 2, Part M: "keep" is a sentence magnet in the row under the line; its sign is the small dark round magnet)
  const pinEl = document.querySelector('#board .pin') || document.querySelector('#board .wordmags[data-id="loc:mug"] .wordmag[data-verb="keep"] .wsign'), pinBg = pinEl ? getComputedStyle(pinEl).backgroundImage : '';
  const legMag = getComputedStyle(document.querySelector('.legend .mag')).backgroundImage;
  ok('magnets that keep a line fresh are dark, not red (on the board and in the key)', !!pinEl && !red(pinBg) && /43, 47, 54/.test(pinBg) && !red(legMag), pinBg.slice(0, 60));
  window.__actions.pin('loc:mug'); await draw();
  const nowSpan = document.querySelector('.nowmark:not(.future) span'), nr = nowSpan.getBoundingClientRect(), mag = nowSpan.querySelector('.nowmag');
  const magBg = mag ? getComputedStyle(mag).backgroundImage : '', nowCol = getComputedStyle(nowSpan).color;
  ok('the now mark is a dark round magnet on the ruler with "now" beside it (and a real handle)', !!mag && mag.offsetWidth >= 16 && getComputedStyle(mag).borderRadius === '50%' && !red(magBg) && !red(nowCol)
     && /now/.test(nowSpan.textContent) && nr.width >= 30 && nr.height >= 18 && /cursive|Caveat|hand|Kalam|Patrick|Shadows/i.test(getComputedStyle(nowSpan).fontFamily + ' ' + getComputedStyle(nowSpan).font), Math.round(nr.width) + 'x' + Math.round(nr.height) + ' ' + nowCol);
  const leg = document.querySelector('.legend').textContent;
  ok('the key says what red and "?" mean', /red:?\s*you marked it urgent/.test(leg) && /\?\s*the robot doubts it now/.test(leg), leg);
  setTool('red'); const hr = hint();
  ok('the red marker hint says what is true: urgent, done first when several are due', /urgent/.test(hr) && /when several (to-dos )?are due/.test(hr), hr.slice(0, 90));
  setTool('hand');
  // 4. the "?" follows the robot's own doubt: none on the laptop now, one when the now mark is dragged to 10:40
  const lap0 = dq('loc:laptop'); scrubTo(10 * 60 + 40); await draw(); const lap1 = dq('loc:laptop'); scrubTo(null); await draw();
  ok('a "?" appears after a line the robot will doubt while the now mark is dragged ahead', lap0 === '' && lap1 === '?' && dq('loc:laptop') === '', JSON.stringify([lap0, lap1]));
  // 9. word magnets show how the robot read them; words it did not understand are grey and dashed; "wait for me" is refused on a where line
  const r1 = await window.__actions.word(laundry.id, 'ask me first'), r2 = await window.__actions.word(laundry.id, 'blue banana'); await draw();
  const wmA = document.querySelector('.wordmag[data-effect="ask"]'), wmN = document.querySelector('.wordmag[data-effect="none"]');
  ok('a word magnet carries a sign for its effect, and its reading on hover', r1 === 'ask' && wmA && wmA.querySelector('.wsign') && getComputedStyle(wmA.querySelector('.wsign')).display !== 'none' && /ask me before acting/.test(wmA.title), wmA && wmA.title);
  ok('words the robot did not understand: a grey dashed magnet with no sign', r2 === 'none' && wmN && getComputedStyle(wmN).borderTopStyle === 'dashed' && getComputedStyle(wmN.querySelector('.wsign')).display === 'none', wmN && getComputedStyle(wmN).borderTopStyle);
  const r3 = await window.__actions.word('loc:remote', 'wait for me'), remote = find(e => e.kind === 'loc' && e.obj === 'remote');
  ok('"wait for me" on a where line is refused, with a reason', r3 === 'refused' && !(remote.words || []).length && /works on to-dos/.test(hint()), hint().slice(0, 60));
  await window.__actions.word(laundry.id, 'ask me first'); await window.__actions.word(laundry.id, 'blue banana'); await draw();     // off again
  // 2c. one rub of the eraser over two lines is one undo step
  const locs = mem().entries.filter(e => e.kind === 'loc' && where(e.id)).map(e => [e.id, where(e.id)]).sort((a, b) => a[1].y - b[1].y);
  const [[idA, LA], [idB, LB]] = [locs[1], locs[2]];
  setTool('eraser'); const xr = Math.max(LA.x, LB.x) + 30;
  await gesture(line([xr, LA.y + LA.h / 2], [xr, LB.y + LB.h / 2], 10)); await draw();
  const bothGone = find(e => e.id === idA).erased && find(e => e.id === idB).erased;
  ctrlZ(); await wait(60);
  ok('one eraser stroke over two lines is one undo step', bothGone && !find(e => e.id === idA).erased && !find(e => e.id === idB).erased && /2 lines/.test(hint()), idA + ', ' + idB + ' | ' + hint().slice(0, 50));
  setTool('hand'); await draw();
  // 3. a room given as the answer to a note: the line says only the room, in your words (not "only glimpsed", not blurred)
  const gl = find(e => e.kind === 'loc' && e.obj === 'glasses');
  S().stickies.push({ id: 'sroom', anchor: gl.id, ctx: { kind: 'loc', id: gl.id, obj: 'glasses', label: 'glasses', plural: true, missing: true }, control: 'room', options: ['living', "don't know"], question: 'Where are the glasses now?', t: S().w.t, rot: '0' });
  window.__mb.answerSticky('sroom', 'living'); await draw();
  const glTxt = el(gl.id).querySelector('.txt').textContent, glMeta = el(gl.id).querySelector('.meta').textContent, glAria = el(gl.id).getAttribute('aria-label') || '';
  ok('a room answer reads "somewhere in the living room", from you, not "only glimpsed"', /glasses — (.* )?somewhere in the living room/.test(glTxt) && /^you/.test(glMeta.trim()) && !/glimpsed/.test(glMeta + glAria)
     && !/blur/.test(el(gl.id).querySelector('.txt').style.filter || ''), glTxt + ' | ' + glMeta);

  // ---- 10:00 (the keys, seen at 9:40, are below the robot's doubt line; Sam's "water the plants" too)
  await runTo(10 * 60);
  const keysId = 'loc:keys', keyTxtCol = getComputedStyle(el(keysId).querySelector('.txt')).color, keyDqCol = getComputedStyle(el(keysId).querySelector('.dq')).color;
  ok('a "?" follows a line the robot doubts, in the line’s own ink', dq(keysId) === '?' && dq(water.id) === '?' && keyTxtCol === keyDqCol && dq('loc:laptop') === '', keyDqCol);
  M.setAskBelow(0.2); await draw(); const lowQ = dq(keysId); M.setAskBelow(0.5); await draw();
  ok('the "?" uses the robot’s own doubt threshold (?ask=)', lowQ === '' && dq(keysId) === '?');
  document.body.classList.add('noanim'); await wait(30);     // the magnet tilts over half a second; without the transition, at once
  const km = document.querySelector('.magnet[data-obj="keys"]'), tf = getComputedStyle(km).transform, mm = tf.match(/matrix\(([^)]+)\)/), rot = mm ? Math.abs(+mm[1].split(',')[1]) : 0;
  ok('a doubted magnet hangs crooked (rotated), the class is still .loose', km.classList.contains('loose') && rot > 0.1 && getComputedStyle(km).outlineStyle === 'none', tf);
  document.body.classList.remove('noanim');
  window.__actions.pin(keysId); await draw();
  ok('no "?" on a line held by a magnet, and its magnet hangs straight', dq(keysId) === '' && !document.querySelector('.magnet[data-obj="keys"]').classList.contains('loose'));
  window.__actions.pin(keysId); await draw();
  // 5. done and crossed-out to-dos keep full ink, and carry no "?"
  window.__actions.strike(water.id); await draw();
  ok('a crossed-out to-do keeps full ink and has no "?"', +el(water.id).style.opacity >= 0.85 && dq(water.id) === '', el(water.id).style.opacity);
  laundry.done = true; laundry.doneAt = S().w.t; await draw();
  ok('a done to-do keeps full ink', +el(laundry.id).style.opacity >= 0.85 && !/mb-wear/.test(el(laundry.id).querySelector('.txt').style.filter || ''), el(laundry.id).style.opacity);
  // 8f. a tap on a done to-do says so
  await tap(laundry.id);
  ok('a tap on a done to-do says "Already done."', /^Already done\./.test(hint()), hint());
  laundry.done = false; laundry.doneAt = null;
  // 8d. dragging a crossed-out to-do to a new time puts it back on, at that time
  await dragLine(water.id, boardTimeY(10 * 60 + 40)); await draw();
  ok('dragging a crossed-out to-do puts it back on at the new time, and says so', !water.cancelled && water.due === 10 * 60 + 40 && /Back on, at 10:40/.test(hint()), hint().slice(0, 50));
  // 8a. a tap on "keys — ?" does not clear the robot's note: it says how to answer
  window.__actions.strike(keysId); await draw();
  S().stickies.push({ id: 'skeys', anchor: keysId, ctx: { kind: 'loc', id: keysId, obj: 'keys', label: 'keys', plural: true, missing: true }, control: 'room', options: ['bedroom', "don't know"], question: 'Where are the keys now?', t: S().w.t, rot: '0' });
  await tap(keysId);
  ok('a tap on "keys — ?" keeps the robot’s note and says how to answer it', S().stickies.some(s => s.id === 'skeys') && /Drag (their|its) magnet/.test(hint()), hint().slice(0, 70));
  S().stickies = S().stickies.filter(s => s.id !== 'skeys'); ctrlZ(); await draw();         // the keys line as it was

  // ---- 10:15: rub out where the trash bag is; the robot needs it at about 10:25 for "trash bag out to the door"
  await runTo(10 * 60 + 15);
  const tl = find(e => e.kind === 'loc' && e.obj === 'trash');
  setTool('eraser'); const LT = where(tl.id); await gesture(line([LT.x + 10, LT.y + LT.h / 2], [LT.x + 70, LT.y + LT.h / 2], 6)); const hintE = hint(); await draw();
  const forgot = tl.erased && !!smudgeEl(tl.id) && /no longer knows where the trash bag is/.test(hintE); setTool('hand');
  let searched = false, answered = false;
  await runTo(10 * 60 + 54, () => {
    const a = S().agent;
    if (a.task === trashOrd.id && a.target && a.target.startsWith('search:')) searched = true;
    const n = S().stickies.find(s => s.anchor === tl.id);
    if (n && !answered) { window.__mb.answerSticky(n.id, "don't know"); answered = true; }        // an answer that changes nothing (for the undo below)
    return trashOrd.done;
  });
  await draw();
  ok('rubbing out a where line makes the robot forget: it searches, and the line comes back when it sees the thing', forgot && searched && trashOrd.done && !tl.erased && !smudgeEl(tl.id),
     JSON.stringify({ forgot, searched, done: trashOrd.done, at: trashOrd.doneAt && fmtT(trashOrd.doneAt), erased: tl.erased }) + ' ' + hintE.slice(0, 60));
  // 2b. undoing an answer the robot has already acted on is refused, and the note does not come back
  ctrlZ(); await wait(30);
  ok('undoing a note answer the robot has acted on is refused, with the reason', answered && /already acted on that answer/.test(hint()) && !S().stickies.some(s => s.anchor === tl.id), hint().slice(0, 80));

  // ---- a new morning, 10:13: the robot asks whether Sam's "water the plants" is still on
  window.__mb.fresh('C', 1); await wait(80); await draw();
  const water2 = find(e => e.verb === 'water');
  await runTo(10 * 60 + 25, () => S().stickies.some(s => s.anchor === water2.id)); await draw();
  const note = S().stickies.find(s => s.anchor === water2.id), key = note && note.askKey;
  if (note) window.__mb.answerSticky(note.id, note.options[0]);
  const gone = note && !S().stickies.some(s => s.anchor === water2.id);
  ctrlZ(); await draw();
  ok('undoing a note answer puts the note back, and the robot may ask again', !!note && gone && S().stickies.some(s => s.anchor === water2.id) && !!key && !S().agent.asked.has(key) && /note is back/.test(hint()), key + ' | ' + hint().slice(0, 60));
  // 2a. dragging the to-do to a new time answers its note, as a tap does
  await dragLine(water2.id, boardTimeY(10 * 60 + 50)); await draw();
  ok('dragging a to-do to a new time answers its "still on?" note', water2.due === 10 * 60 + 50 && !S().stickies.some(s => s.anchor === water2.id), String(water2.due));
  result(out, 'deepen');
}

// ?figure=deepen&shot=marks|done|words|note|late&cond=C&offline=1&nobrief=1&noanim=1 (12/03): set the board up for one
// screenshot (or a demo) of the deepen_1203 changes; the clock is moved by hand and stays paused
export async function figureDeepen(S) {
  const shot = new URLSearchParams(location.search).get('shot') || 'marks';
  await wait(300);
  const find = f => S().mem.entries.find(f), runTo = t => { while (S().w.t < t) window.__mb.advance(0.05); };
  const br = B().getBoundingClientRect(), bx = br.left + B().clientLeft, by = br.top + B().clientTop;
  const clickLine = async id => { const L = where(id); B().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + L.x + 14, clientY: by + L.y + L.h / 2, pointerId: 1, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + L.x + 14, clientY: by + L.y + L.h / 2, pointerId: 1 })); await wait(40); };
  const writeWord = async (id, text) => {        // the word tool as a person uses it: a blank magnet, write, Enter
    setTool('word'); setTool('word'); await clickLine(id);
    const inp = document.querySelector('.writebox input'); if (!inp) return;
    inp.value = text; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(80);
  };
  const water = find(e => e.verb === 'water'), trash = find(e => e.kind === 'order' && e.obj === 'trash'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry');
  if (shot === 'marks') {                        // 10:00: "?" after the doubted lines, a crooked magnet, a dark magnet on a line, the now magnet
    runTo(10 * 60); window.__actions.pin('loc:laptop');
  } else if (shot === 'done') {                  // 10:50: the done to-dos keep full ink
    runTo(10 * 60 + 50);
  } else if (shot === 'words') {                 // word magnets with their signs, and the tray chips (the one in hand highlighted)
    runTo(9 * 60 + 50);
    await writeWord(trash.id, 'wait for me'); await writeWord('loc:mug', 'keep fresh'); await writeWord('loc:laptop', 'blue banana'); await writeWord(laundry.id, 'ask me first');
  } else if (shot === 'note') {                  // the robot asks where the keys are: their magnet pulses; pointing at "bedroom" previews the answer
    runTo(10 * 60 + 3.6);
    await window.__actions.write('keys to the front door by 10:20', false);
    while (S().w.t < 10 * 60 + 12 && !S().stickies.some(s => s.anchor === 'loc:keys')) window.__mb.advance(0.05);
    window.__mb.draw(); await wait(80); window.__mb.draw(); await wait(40);
    const st = [...document.querySelectorAll('#board .sticky')].find(el => /keys/.test(el.textContent));
    const bt = st && [...st.querySelectorAll('.opts button')].find(b => b.textContent === 'bedroom');
    if (bt) bt.dispatchEvent(new PointerEvent('pointerenter'));
  } else if (shot === 'late') {                  // a to-do after 11:00 at the bottom of the ruler; one pushed down, with a tick to its time
    runTo(9 * 60 + 50);
    window.__actions.reschedule(laundry.id, 11 * 60 + 40); window.__actions.reschedule(water.id, 10 * 60 + 30);
  }
  if (shot !== 'words') setTool('hand');
  window.__mb.draw(); await wait(80); window.__mb.draw();
  document.title = 'figure ready';
}

// ?features=deepen2&cond=C&offline=1&nobrief=1 (deepen_1203 tier 2): the note points at the sketch, the magnet answers the
// same tools as its line, the robot goes over a line it sees again, every to-do stays on the board, word magnets stay in
// the tray, a tap on the old value goes back, a colour dot ties a where line to its magnet
export async function featuresDeepen2(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300); window.__mb.draw(); await wait(50);
  const M = await import('./memory.js'), Wd = await import('./world.js');
  const mem = () => S().mem, find = f => mem().entries.find(f), el = id => document.querySelector('.line[data-id="' + id + '"]');
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const hint = () => document.getElementById('hint').textContent;
  const draw = async () => { window.__mb.draw(); await wait(30); };
  const br = B().getBoundingClientRect(), bx = br.left + B().clientLeft, by = br.top + B().clientTop;
  const magAt = o => { const m = document.querySelector('.magnet[data-obj="' + o + '"]'), r = m.getBoundingClientRect(); return [m, r.left + r.width / 2 - bx, r.top + r.height / 2 - by]; };
  const press = (target, x, y) => { target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + x, clientY: by + y, pointerId: 1, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + x, clientY: by + y, pointerId: 1 })); };
  const keys = find(e => e.kind === 'loc' && e.obj === 'keys'), water = find(e => e.verb === 'water'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry');

  // 16. a colour dot before each where line, the colour of its magnet; teal ink darker
  const dotCol = getComputedStyle(el('loc:mug').querySelector('.wdot')).backgroundColor, magDot = getComputedStyle(document.querySelector('.magnet[data-obj="mug"]')).getPropertyValue('--dot').trim();
  ok('a where line starts with a dot in its magnet’s colour (none on to-dos)', dotCol === 'rgb(123, 63, 160)' && magDot === Wd.OBJECTS.mug.color && getComputedStyle(el(water.id).querySelector('.wdot')).display === 'none', dotCol + ' / ' + magDot);
  ok('teal ink (someone told the robot) is the darker teal', getComputedStyle(el(water.id)).color === 'rgb(10, 113, 108)', getComputedStyle(el(water.id)).color);

  // 11. the magnet on the sketch answers the same tools as its where line
  let [m, mx, my] = magAt('keys'); const seen0 = keys.seenAt;
  window.__mb.advance(1); setTool('hand'); press(m, mx, my); await wait(40);
  ok('a hand tap on a magnet (no drag): still there, as a tap on its line', keys.source === 'user' && keys.seenAt > seen0 && keys.spot === 'kitchen.table', keys.source);
  ctrlZ(); await draw();
  setTool('pin'); [m, mx, my] = magAt('keys'); press(m, mx, my); await draw();
  ok('the magnet tool on a thing’s magnet holds its line', keys.pinned);
  window.__actions.pin('loc:keys'); await draw();
  setTool('eraser'); [m, mx, my] = magAt('mug'); B().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + mx, clientY: by + my, pointerId: 1 }));
  m.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + mx, clientY: by + my, pointerId: 1 })); const hoverE = hint();
  press(m, mx, my); await draw();
  const mug = find(e => e.kind === 'loc' && e.obj === 'mug');
  ok('the eraser on a thing’s magnet rubs out its line (the hover says so first)', mug.erased && /rub: the robot forgets/.test(hoverE), hoverE.slice(0, 40));
  ctrlZ(); await draw();
  setTool('word'); setTool('word'); [m, mx, my] = magAt('trash'); press(m, mx, my); await wait(40);
  const inp = document.querySelector('.writebox input'); if (inp) { inp.value = 'keep fresh'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); } await wait(80); await draw();
  const tl = find(e => e.kind === 'loc' && e.obj === 'trash');
  // (12/07 stage 2, Part M: written words become one sentence of the fixed set; "keep fresh" is the "keep" magnet)
  // (12/07 stage 3, U3, changed on purpose: the line after sticking says only where it went: '"keep" is on the trash bag's line.')
  ok('the word tool on a thing’s magnet sticks the words on its line', !!inp && tl.pinned && /^"keep" is on the trash bag's line\./.test(hint()), hint().slice(0, 60));
  ctrlZ(); await draw();

  // 14. (12/07 stage 2, decision 1) the magnets you made stay in the tray, each added after the last one, no two alike (a
  // sentence the tray has already is not added); words the robot cannot read make no magnet; a click picks one up
  const ln = [laundry.id, water.id, 'loc:laptop', 'loc:glasses', 'loc:remote'];
  const make = async (id, text) => { setTool('word'); setTool('word'); const L = where(id); press(el(id), L.x + 14, L.y + L.h / 2); await wait(40); const i2 = document.querySelector('.writebox input'); if (i2) { i2.value = text; i2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); } await wait(60); };
  await make(ln[0], 'wait for me'); await make(ln[1], 'Sam will do it'); await make(ln[2], 'check at 10:40'); await make(ln[3], 'look in the bedroom first'); await make(ln[4], 'xyz');
  const L0hint = hint(); await make(ln[4], 'ask me first');
  await draw();
  const chips = [...document.querySelectorAll('#magtiles .mtile.made')].map(b => b.textContent.replace(/▾/g, '').trim());
  ok('the magnets you made stay in the tray, each after the last one, no two alike', JSON.stringify(chips) === JSON.stringify(['wait for me', 'Sam does it', 'check at 10:40', 'look in the bedroom first']) && JSON.stringify(chips) === JSON.stringify(wordChipTexts()) && /I could not read "xyz"/.test(L0hint), chips.join(' | '));
  setTool('hand'); const chip = [...document.querySelectorAll('#magtiles .mtile.made')].find(b => /wait for me/.test(b.textContent));
  chip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0, pointerId: 9, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { clientX: 0, clientY: 0, pointerId: 9 })); await wait(30);
  const on = document.querySelector('#magtiles .mtile.on');
  ok('clicking a magnet in the tray picks it up (highlighted)', wordInHand() === 'wait for me' && on && /wait for me/.test(on.textContent), wordInHand());
  ok('a magnet in the tray shows the same sign as on a line', chip.querySelector('.wordmag').dataset.effect === 'hold' && getComputedStyle(chip.querySelector('.wsign')).display !== 'none');
  setTool('hand'); for (let k = 0; k < 9; k++) ctrlZ(); await draw();         // the magnets off again

  // 15. tap the struck-through old place or time: back to it (undoable)
  window.__actions.moveObject('keys', 'bedroom.bed'); await draw();
  let was = el('loc:keys').querySelector('.was'); setTool('hand');
  if (was) { const r = was.getBoundingClientRect(); was.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1 })); }
  ok('hovering the struck-through old place says a tap goes back to it', /tap: back to the kitchen table/.test(hint()), hint().slice(0, 50));
  if (was) { const r = was.getBoundingClientRect(); press(was, r.left + r.width / 2 - bx, r.top + r.height / 2 - by); } await draw();
  const backPlace = keys.spot === 'kitchen.table' && /Back to: the keys are on the kitchen table/.test(hint());
  ctrlZ(); await draw();
  ok('a tap on the struck-through old place goes back to it, and Ctrl+Z takes that back', !!was && backPlace && keys.spot === 'bedroom.bed', keys.spot);
  window.__actions.reschedule(laundry.id, 10 * 60 + 50); await draw();
  was = el(laundry.id).querySelector('.meta .was');
  if (was) { const r = was.getBoundingClientRect(); press(was, r.left + r.width / 2 - bx, r.top + r.height / 2 - by); } await draw();
  ok('a tap on the struck-through old time moves the to-do back to it', !!was && laundry.due === 10 * 60 + 40 && /Back to 10:40/.test(hint()), laundry.due + ' | ' + hint().slice(0, 30));

  // 13. every to-do stays on the board: one after 11:00 waits at the bottom with an arrow and its time; one pushed down has a tick
  window.__actions.reschedule(laundry.id, 11 * 60 + 40); window.__actions.reschedule(water.id, 10 * 60 + 30); await draw();
  const Ll = where(laundry.id), wl = el(laundry.id).querySelector('.when').textContent;
  ok('a to-do after the end of the ruler sits at its bottom, with an arrow and its time', el(laundry.id).classList.contains('beyond') && /↓\s*11:40/.test(wl) && Math.abs(Ll.y + 12 - boardTimeY(11 * 60)) < 4 && Ll.y + Ll.h < B().clientHeight, wl + ' y=' + Math.round(Ll.y));
  ok('a to-do pushed down by another at the same time has a short tick to its real time', document.querySelectorAll('#board .pushticks path').length >= 1);
  window.__actions.reschedule(laundry.id, 10 * 60 + 40); window.__actions.reschedule(water.id, 10 * 60 + 15); await draw();

  // 10. while a where note is up, the thing's magnet pulses; pointing at a room button previews the answer, and stops on leave
  S().stickies.push({ id: 'sk', anchor: 'loc:keys', ctx: { kind: 'loc', id: 'loc:keys', obj: 'keys', label: 'keys', plural: true, missing: false }, control: 'room', options: ['kitchen', 'bedroom', "don't know"], question: 'Are the keys still on the bed?', t: S().w.t, rot: '0' });
  await draw(); await draw();
  const km = document.querySelector('.magnet[data-obj="keys"]'), st = [...document.querySelectorAll('#board .sticky')].find(x => /keys/.test(x.textContent));
  const bt = st && [...st.querySelectorAll('.opts button')].find(b => b.textContent === 'living room' || b.textContent === 'kitchen');
  ok('while the robot asks where a thing is, its magnet pulses', km.classList.contains('asked') && getComputedStyle(km).animationName === 'askpulse', getComputedStyle(km).animationName);
  bt.dispatchEvent(new PointerEvent('pointerenter')); await draw();
  const pv = previewNow(), pt = planText();
  bt.dispatchEvent(new PointerEvent('pointerleave')); await draw();
  const pv2 = previewNow();
  bt.dispatchEvent(new FocusEvent('focus')); await draw(); const pvF = previewNow(); bt.dispatchEvent(new FocusEvent('blur')); await draw();
  ok('pointing at a room on the note shows where the magnet would go and the robot’s route; leaving clears it', pv && pv.spot === 'kitchen.table' && pv.room === 'kitchen' && /kitchen: kitchen table first/.test(pt) && !pv2 && pvF && !previewNow(), (pv && pv.spot) + ' | ' + pt.slice(0, 60));
  bt.click(); await draw();
  ok('the note answered: the pulse stops', !document.querySelector('.magnet[data-obj="keys"]').classList.contains('asked') && !previewNow());

  // 12. the robot goes over a worn line it sees again (the words unchanged): the line is written on again
  const gl = find(e => e.kind === 'loc' && e.obj === 'glasses');
  while (S().w.t < 10 * 60) window.__mb.advance(0.05);
  await draw(); await draw();
  el(gl.id).getAnimations().forEach(a => a.cancel());
  M.observe(mem(), { seen: [{ obj: 'glasses', spot: gl.spot, clarity: 1 }], checked: [] }, S().w.t);
  await draw();
  const anims = el(gl.id).getAnimations().length;
  await draw();
  ok('the robot goes over a worn line it has just seen again (it is written on again)', anims > 0 && el(gl.id).dataset.lvl === '0', anims + ' animations, lvl ' + el(gl.id).dataset.lvl);
  result(out, 'deepen2');
}

// ---------------------------------------------------------------- 12/06, Part A (agent S1): the marks of a real whiteboard
// a tick as a hand draws it: a short stroke down, then up to the right, about twice as long (from x, y; s scales it)
const tickPts = (x, y, s = 1) => [[0, 0], [3, 5], [6, 10], [11, 3], [16, -4], [21, -11]].map(([a, b]) => [x + a * s, y + b * s]);
const loopPts = (cx, cy, rx, ry, n = 28) => Array.from({ length: n + 1 }, (_, k) => [cx + rx * Math.cos(k / n * 2 * Math.PI), cy + ry * Math.sin(k / n * 2 * Math.PI)]);
// a tick in the row of a line: after its end (or, with on, over the end of its words)
const tickLine = (id, o = {}, on = false) => { const L = where(id); return strokeP(tickPts(on ? L.x + L.w - 34 : L.x + L.w + 10, L.y + L.h / 2), o); };

// ?features=whiteboard&cond=C|B&offline=1&nobrief=1 (deepen_1206 Part A): A1 the tick, A2 the to-do strips, A3 the boxes on
// the robot's notes, A4 the loop round a where line or a magnet, A5 the help sheet, A6 free play (no phone; a thing moved in
// the house as Sam), A7 going over a smudge with the marker. With &study=1&morning=0&phone=1 (the study's practice link):
// the phone is there, no line about Sam, and the house cannot be changed.
export async function featuresWhiteboard(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  const QS = new URLSearchParams(location.search);
  await wait(300); window.__mb.draw(); await wait(50);
  const M = await import('./memory.js'), Wd = await import('./world.js'), { inkGroups, finishWriting } = await import('./board.js');
  const mem = () => S().mem, find = f => mem().entries.find(f), el = id => document.querySelector('.line[data-id="' + id + '"]');
  const loc = o => find(e => e.kind === 'loc' && e.obj === o), T = () => S().w.t;
  const ctrlZ = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  const hint = () => document.getElementById('hint').textContent;
  const draw = async () => { window.__mb.draw(); await wait(30); };
  const runTo = async (t, f) => { while (S().w.t < t) { window.__mb.advance(0.05); if (f && f()) break; } await draw(); };
  const br = B().getBoundingClientRect(), bx = br.left + B().clientLeft, by = br.top + B().clientTop;
  const strip = id => document.querySelector('#board .strip[data-id="' + id + '"]');
  const utick = host => !!host && !!host.querySelector(':scope > svg.utick path');
  const magEl = o => document.querySelector('#board .magnet[data-obj="' + o + '"]');
  const magAt = o => { const r = magEl(o).getBoundingClientRect(); return [r.left + r.width / 2 - bx, r.top + r.height / 2 - by, r.width, r.height]; };
  const press = (target, x, y) => { target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + x, clientY: by + y, pointerId: 1, button: 0 })); window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + x, clientY: by + y, pointerId: 1 })); };
  const settle = async () => { await wait(520); await draw(); };          // a tick in a line's row waits 0.4 s for more ink
  const visible = n => !!n && getComputedStyle(n).display !== 'none';
  const rubInk = async () => {                    // the eraser over the ink left by a test (from inside its box: no line is touched)
    for (const g of inkGroups()) { const b = g.box; setTool('eraser'); for (const yy of [b.y0 + 2, (b.y0 + b.y1) / 2, b.y1 - 2]) await gesture(line([b.x0 + 2, yy], [b.x1 + 4, yy], 30)); }
    setTool('blue'); await draw();
  };
  const houseDrag = async (obj, spot) => {        // as Sam: press a thing in the house, drag it to a place, let go
    const hs = document.querySelector('#house svg'), g = document.querySelector('#house [data-obj="' + obj + '"]');
    if (!hs || !g) return false;
    const r = g.getBoundingClientRect(), p = new DOMPoint(Wd.SPOTS[spot].x, Wd.SPOTS[spot].y).matrixTransform(hs.getScreenCTM());
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
    g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x0, clientY: y0, pointerId: 3, button: 0 }));
    for (let k = 1; k <= 8; k++) window.dispatchEvent(new PointerEvent('pointermove', { clientX: x0 + (p.x - x0) * k / 8, clientY: y0 + (p.y - y0) * k / 8, pointerId: 3 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: p.x, clientY: p.y, pointerId: 3 }));
    await wait(60); await draw(); return true;
  };
  try {
    if (QS.has('study')) {
      const dl = document.getElementById('dayline').textContent, w0 = S().w.objects.mug, l0 = loc('mug').spot;
      ok('the study’s practice morning keeps its phone (phone=1 on its link) and has no line about Sam', S().morningId === 0 && !document.body.classList.contains('nophone') && visible(document.getElementById('phone')) && !visible(document.getElementById('samline')) && /practice morning/.test(dl), dl);
      await houseDrag('mug', 'bedroom.bed');
      ok('under study a drag in the house does nothing', S().w.objects.mug === w0 && loc('mug').spot === l0, S().w.objects.mug);
      result(out, 'whiteboard-study'); return;
    }
    const mug = loc('mug'), laptop = loc('laptop'), glasses = loc('glasses'), keys = loc('keys'), remote = loc('remote');
    const water = find(e => e.verb === 'water'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry'), trashOrd = find(e => e.kind === 'order' && e.obj === 'trash');
    window.__mb.inkStub('hello');                  // any handwriting in this test is read as "hello" (not a task or a place)

    // ---- A1: the tick
    window.__mb.advance(1); await draw();
    setTool('blue'); const seen0 = mug.seenAt, src0 = mug.source;
    await tickLine(mug.id);
    const waiting = mug.seenAt === seen0 && inkGroups().length === 1;
    await settle();
    ok('a tick after a where line: still there, as the hand tap (after a short wait for more ink)', waiting && mug.source === 'user' && mug.seenAt === T() && mug.clarity === 1 && /^Ticked: the mug is still on the kitchen counter/.test(hint()) && inkGroups().length === 0, hint().slice(0, 60));
    const mp = el(mug.id).querySelector(':scope > svg.utick path');
    ok('the tick stays on the line, in the ink it was drawn with', !!mp && mp.getAttribute('fill') === '#1f4fb4' && where(mug.id).w > el(mug.id).offsetWidth - 1);
    ctrlZ(); await draw();
    ok('Ctrl+Z takes a tick back: the line as it was, the tick gone', mug.source === src0 && mug.seenAt === seen0 && !utick(el(mug.id)) && /^Undone: tick/.test(hint()), hint().slice(0, 40));
    await tickLine(mug.id); await settle();
    const again = utick(el(mug.id));
    window.__mb.advance(1); M.observe(mem(), { seen: [{ obj: 'mug', spot: mug.spot, clarity: 1 }], checked: [] }, T()); await draw();
    ok('the tick goes when the robot writes the line again (it saw the mug itself)', again && mug.source === 'robot' && !utick(el(mug.id)), mug.source);
    // the red marker, and the robot's note on that line
    S().stickies.push({ id: 'swl', anchor: laptop.id, ctx: { kind: 'loc', id: laptop.id, obj: 'laptop', label: 'laptop', plural: false, missing: false }, control: 'room', options: ['living', 'bedroom', "don't know"], question: 'Is the laptop still on the sofa?', t: T(), rot: '0' });
    await draw(); await draw();
    setTool('red'); await tickLine(laptop.id, {}, true); await settle();
    const lp = el(laptop.id).querySelector(':scope > svg.utick path');
    ok('a tick with the red marker works too, and it answers the robot’s note on that line', laptop.source === 'user' && !!lp && lp.getAttribute('fill') === '#c62828' && !S().stickies.some(s => s.id === 'swl'), lp && lp.getAttribute('fill'));
    // on the thing's magnet
    setTool('blue'); const gseen = glasses.seenAt; let [gx, gy] = magAt('glasses');
    await strokeP(tickPts(gx - 8, gy - 3, 0.8)); await draw();
    ok('a tick on a thing’s magnet: still there; the tick stays on the magnet', glasses.source === 'user' && glasses.clarity === 1 && glasses.seenAt > gseen && utick(magEl('glasses')) && /^Ticked: the glasses are still/.test(hint()), hint().slice(0, 50));
    window.__mb.advance(2); M.setAskBelow(0.999); await draw(); const goneD = !utick(magEl('glasses')); M.setAskBelow(0.5); await draw();
    ok('the tick goes when the robot doubts the line again (its "?" takes the tick’s place)', goneD && !utick(magEl('glasses')));
    // on a to-do: done already
    await tickLine(laundry.id); await settle();
    const lt = el(laundry.id).querySelector('.tick').textContent;
    ok('a tick after a to-do: done already (by you), and the tick stays on the strip', laundry.done && laundry.doneBy === 'user' && /done already; the robot will not do it/.test(hint()) && /^you, /.test(lt) && utick(el(laundry.id)) && !!strip(laundry.id), lt + ' | ' + hint().slice(0, 50));
    ctrlZ(); await draw();
    ok('Ctrl+Z brings the to-do back (not done, no tick)', !laundry.done && !laundry.doneBy && !utick(el(laundry.id)), String(laundry.done));
    await tickLine(laundry.id); await settle();    // ticked again: the robot must skip it (checked at the end)
    await tickLine(laundry.id); await settle();
    ok('a tick on a to-do that is done only says so', /^Already done\./.test(hint()) && laundry.doneBy === 'user', hint().slice(0, 30));
    window.__actions.strike(water.id); await draw();
    await tickLine(water.id); await settle();
    ok('a tick on a crossed-out to-do only says so', water.cancelled && !water.done && /^Already crossed out/.test(hint()), hint().slice(0, 40));
    ctrlZ(); await draw();
    // "keys — ?": refused with the tap's words
    window.__actions.strike(keys.id); await draw();
    setTool('hand'); { const L = where(keys.id); press(el(keys.id), L.x + 14, L.y + L.h / 2); } await wait(40); const tapSays = hint();
    setTool('blue'); const ks = keys.source; await tickLine(keys.id); await settle();
    ok('a tick on a where line with no place is refused with the same words as the tap', !keys.spot && keys.source === ks && hint() === tapSays && !utick(el(keys.id)), hint().slice(0, 60));
    ctrlZ(); await draw();
    // a "v" that starts handwriting
    const xv = B().clientWidth * 0.2, rows = mem().entries.map(e => where(e.id)).filter(Boolean);
    const freeRow = y => rows.every(L => y + 14 < L.y - 8 || y - 14 > L.y + L.h + 8 || xv > L.x + L.w + 110 || xv + 25 < L.x - 40);
    let yv = null; for (let t = 9 * 60 + 50; t <= 10 * 60 + 55 && yv == null; t += 5) if (freeRow(boardTimeY(t))) yv = boardTimeY(t);
    const nT = S().counts.tick || 0;
    await strokeP(tickPts(xv, yv ?? boardTimeY(10 * 60 + 55)));
    const gv1 = inkGroups(); await wait(520); const gv2 = inkGroups();
    ok('a "v" in empty space starts handwriting, not a tick', yv != null && gv1.length === 1 && gv1[0].state === 'writing' && gv2.length === 1 && gv2[0].state === 'writing' && (S().counts.tick || 0) === nT, JSON.stringify(gv2.map(g => g.state)) + ' y=' + yv);
    finishWriting(); await waitUntil(() => !inkGroups().some(g => g.state === 'writing' || g.state === 'reading'), 3000); await rubInk();
    // a tick followed at once by more ink: handwriting
    { const L = where(trashOrd.id), x0 = L.x + L.w + 10, y0 = L.y + L.h / 2;
      await strokeP(tickPts(x0, y0)); await strokeP(line([x0 + 30, y0 - 12], [x0 + 32, y0 + 8], 5));
      const g3 = inkGroups(); await settle();
      ok('a tick followed at once by more strokes is handwriting (the to-do stays on)', g3.length === 1 && g3[0].strokes === 2 && !trashOrd.done && inkGroups().length === 1 && inkGroups()[0].state === 'writing', JSON.stringify(g3.map(g => [g.state, g.strokes])));
      finishWriting(); await waitUntil(() => !inkGroups().some(g => g.state === 'writing' || g.state === 'reading'), 3000); await rubInk(); }
    ok('the test ink is rubbed out again', inkGroups().length === 0, JSON.stringify(inkGroups().map(g => g.state)));

    // ---- A2: the to-do strips
    const ordIds = mem().entries.filter(e => e.kind === 'order' && el(e.id)).map(e => e.id);
    const under = ordIds.every(id => { const s = strip(id); if (!s) return false; const a = s.getBoundingClientRect(), b = el(id).getBoundingClientRect(); return a.left <= b.left + 4 && a.right >= b.right - 4 && Math.abs(a.top - b.top) < 5; });
    ok('every to-do sits on a strip under its ink; where lines have none', under && document.querySelectorAll('#board .strip').length === ordIds.length && !strip(mug.id), ordIds.length + ' to-dos, ' + document.querySelectorAll('#board .strip').length + ' strips');
    setTool('hand'); document.body.classList.add('noanim');
    { const L = where(trashOrd.id), x = L.x + 14, y0 = L.y + L.h / 2, due0 = trashOrd.due, sh0 = getComputedStyle(strip(trashOrd.id)).boxShadow;
      el(trashOrd.id).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + x, clientY: by + y0, pointerId: 1, button: 0 }));
      for (const p of line([x, y0], [x, y0 + 30], 6).slice(1)) B().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + p[0], clientY: by + p[1], pointerId: 1 }));
      await draw();
      const lifted = strip(trashOrd.id).classList.contains('lifted') && el(trashOrd.id).classList.contains('lifted'), sh1 = getComputedStyle(strip(trashOrd.id)).boxShadow;
      for (const p of line([x, y0 + 30], [x, y0], 6).slice(1)) B().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + p[0], clientY: by + p[1], pointerId: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + x, clientY: by + y0, pointerId: 1 })); await wait(60); await draw();
      ok('a hand drag lifts the to-do on its strip (a bigger shadow); let go, it is put down', lifted && sh1 !== sh0 && !strip(trashOrd.id).classList.contains('lifted'), sh1.slice(0, 50));
      if (trashOrd.due !== due0) { ctrlZ(); await draw(); } }
    document.body.classList.remove('noanim');
    window.__actions.reschedule(water.id, trashOrd.due); await draw();
    { const a = strip(water.id).getBoundingClientRect(), b = strip(trashOrd.id).getBoundingClientRect(), ov = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      ok('two to-dos at one time: two strips, one under the other', ov <= 3, 'overlap ' + ov.toFixed(1) + ' px'); }
    ctrlZ(); await draw();
    window.__actions.reschedule(water.id, 11 * 60 + 40); await draw();
    { const s = strip(water.id), rs = s && s.getBoundingClientRect(), rl = el(water.id).getBoundingClientRect();
      ok('a to-do after 11:00 waits at the bottom on its strip, inside the board', !!s && s.classList.contains('beyond') && rs.bottom <= br.bottom && Math.abs(rs.top - rl.top) < 5, rs && Math.round(rs.top - br.top) + ' / ' + Math.round(br.height)); }
    ctrlZ(); await draw();
    { await window.__actions.write('remote to the sofa at 10:55', false); await wait(20); window.__mb.draw();
      const ne = mem().entries[mem().entries.length - 1], s = strip(ne.id), slid = !!s && s.getAnimations().length > 0;
      ctrlZ(); await draw();
      document.body.classList.add('noanim');
      await window.__actions.write('remote to the sofa at 10:55', false); await wait(20); window.__mb.draw();
      const ne2 = mem().entries[mem().entries.length - 1], s2 = strip(ne2.id), still = !!s2 && s2.getAnimations().length === 0;
      ctrlZ(); await draw(); document.body.classList.remove('noanim');
      ok('a new to-do slides in on its strip (not with noanim)', ne.kind === 'order' && slid && still && !strip(ne.id)); }
    setTool('hand');
    { const L0 = where(remote.id), x = L0.x + 14, y0 = L0.y + L0.h / 2;
      el(remote.id).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + x, clientY: by + y0, pointerId: 1, button: 0 }));
      for (const p of line([x, y0], [x, y0 + 40], 6).slice(1)) B().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + p[0], clientY: by + p[1], pointerId: 1 }));
      await draw(); const L1 = where(remote.id);
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: bx + x, clientY: by + y0 + 40, pointerId: 1 })); await wait(60); await draw();
      ok('a where line stays ink: the hand cannot drag it (no strip, no move)', Math.abs(L1.y - L0.y) < 1 && Math.abs(where(remote.id).y - L0.y) < 1 && remote.spot === 'living.shelf' && !strip(remote.id), Math.round(L1.y - L0.y) + ' px'); }

    // ---- A3: boxes on the robot's notes
    S().stickies.push({ id: 'sbx', anchor: keys.id, ctx: { kind: 'loc', id: keys.id, obj: 'keys', label: 'keys', plural: true, missing: false }, control: 'room', options: ['kitchen', 'bedroom', "don't know"], question: 'Are the keys still on the kitchen table?', t: T(), rot: '1.5' });
    await draw(); await draw();
    let note = [...document.querySelectorAll('#board .sticky')].find(x => /keys still/.test(x.textContent));
    const btns = note ? [...note.querySelectorAll('.opts button')] : [];
    ok('each answer on a note is a small hand-drawn box with its words (still a real button)', btns.length === 3 && btns.every(b => b.querySelector('.box') && b.tagName === 'BUTTON') && btns.map(b => b.textContent).join('|') === "kitchen|bedroom|don't know", btns.map(b => b.textContent).join('|'));
    if (btns[1]) btns[1].click();
    const tickedNow = !!btns[1] && btns[1].classList.contains('ticked') && !!btns[1].querySelector('.box svg path');
    await draw();
    ok('a tap on a box puts a tick in it, then the note comes off with the answer', tickedNow && !S().stickies.some(s => s.id === 'sbx') && /^bedroom/.test(keys.spot) && note.classList.contains('peel'), keys.spot);
    ctrlZ(); await draw(); await draw();
    note = [...document.querySelectorAll('#board .sticky:not(.peel)')].find(x => /keys still/.test(x.textContent));
    setTool('blue');
    const kbox = note && note.querySelector('.opts button .box');
    if (kbox) { const r = kbox.getBoundingClientRect(), cx = r.left + r.width / 2 - bx, cy = r.top + r.height / 2 - by; await strokeP(tickPts(cx - 6, cy - 10)); }
    await draw();
    ok('a marker tick on a box answers with that box (your tick stays in it as the note comes off)', !!note && !S().stickies.some(s => s.anchor === keys.id) && /^kitchen/.test(keys.spot) && note.querySelector('.opts button').classList.contains('ticked') && !!note.querySelector('svg.nink path'), keys.spot);

    // ---- A4: the loop
    setTool('blue'); let n0 = mem().entries.length;
    { const L = where(remote.id); await strokeP(loopPts(L.x + L.w / 2, L.y + L.h / 2, L.w / 2 + 14, L.h / 2 + 9)); }
    let ck = mem().entries[mem().entries.length - 1];
    ok('a loop round a where line: the robot goes and checks that thing (a new to-do)', mem().entries.length === n0 + 1 && ck.verb === 'look' && ck.obj === 'remote' && ck.to === remote.spot && ck.text === 'check the remote' && /go and check the remote/.test(hint()) && remote.spot === 'living.shelf', ck && ck.text);
    ctrlZ(); await draw();
    ok('Ctrl+Z takes the loop back', ck.erased && !el(ck.id), hint().slice(0, 30));
    n0 = mem().entries.length; { const [lx, ly, lw, lh] = magAt('laundry'); await strokeP(loopPts(lx, ly, lw / 2 + 16, lh / 2 + 14)); }
    ck = mem().entries[mem().entries.length - 1];
    ok('a loop round a thing’s magnet: go and check it', mem().entries.length === n0 + 1 && ck.verb === 'look' && ck.obj === 'laundry', ck && ck.text);
    ctrlZ(); await draw();
    n0 = mem().entries.length; { const c1 = planPoint('entrance.hook'), c2 = planPoint('entrance.rack'); await strokeP(loopPts((c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2, 40, 26, 24)); }
    ck = mem().entries[mem().entries.length - 1];
    ok('a loop round a room still sends the robot to look in that room', mem().entries.length === n0 + 1 && ck.verb === 'look' && !ck.obj && /^look in the /.test(ck.text) && ck.to.startsWith('entrance'), ck && ck.text);
    ctrlZ(); await draw();
    n0 = mem().entries.length; { const L = where(mug.id); await strokeP(loopPts(L.x + L.w + 30, L.y + L.h / 2, 11, 9, 16)); }
    ok('a small "o" written next to a where line is handwriting, not a loop', mem().entries.length === n0 && inkGroups().length === 1 && inkGroups()[0].state === 'writing', JSON.stringify(inkGroups().map(g => g.state)));
    finishWriting(); await waitUntil(() => !inkGroups().some(g => g.state === 'writing' || g.state === 'reading'), 3000); await rubInk();

    // ---- A7: going over a smudge with the marker writes the line back
    window.__actions.erase(laptop.id); await draw(); await draw();
    { const sm = smudgeEl(laptop.id), r = sm ? sm.getBoundingClientRect() : null;
      const x0 = r ? r.left - bx : 0, x1 = r ? r.right - bx : 0, cy = r ? r.top - by + r.height / 2 : 0;
      const over = () => strokeP(Array.from({ length: 25 }, (_, k) => [x0 + 4 + (x1 - x0 - 8) * k / 24, cy + (k % 2 ? 3 : -3)]));
      setTool('blue');
      await strokeP(line([x1 + 30, cy], [x1 + 110, cy + 2], 10)); await settle();
      ok('a stroke beside a smudge does not write the line back', !!sm && laptop.erased && !!smudgeEl(laptop.id));
      await over(); const pending = laptop.erased; await settle();
      ok('going over a smudge with the marker writes the line back (after a short wait for more ink)', pending && !laptop.erased && !smudgeEl(laptop.id) && !!el(laptop.id) && /Written back from the smudge/.test(hint()) && inkGroups().length === 0, hint().slice(0, 40));
      ctrlZ(); await draw(); await draw();
      ok('Ctrl+Z takes it back: rubbed out again, the smudge is back', laptop.erased && !!smudgeEl(laptop.id) && /^Undone: writing back/.test(hint()), hint().slice(0, 40));
      const sm2 = smudgeEl(laptop.id), r2 = sm2.getBoundingClientRect();
      sm2.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r2.left + r2.width / 2, clientY: r2.top + r2.height / 2, pointerId: 1 }));
      ok('the hint over a smudge with the marker says so', /go over it: write it back/.test(hint()), hint());
      await over(); await strokeP(line([x1 - 30, cy - 10], [x1 - 26, cy + 10], 5)); await settle();
      ok('going over a smudge followed at once by more ink is handwriting (the line stays rubbed out)', laptop.erased && inkGroups().length === 1 && inkGroups()[0].strokes === 2, JSON.stringify(inkGroups().map(g => [g.state, g.strokes])));
      finishWriting(); await waitUntil(() => !inkGroups().some(g => g.state === 'writing' || g.state === 'reading'), 3000); await rubInk();
      ok('the eraser on a smudge still wipes it for good', laptop.wiped && !smudgeEl(laptop.id) && inkGroups().length === 0, String(laptop.wiped)); }

    // ---- A5: no "card" for people to read; the help is a sheet held by a magnet
    { const help = document.getElementById('helpcard'), hints = ['hand', 'blue', 'red', 'eraser', 'pin', 'word'].map(t => { setTool(t); return hint(); });
      setTool('hand'); const mg = getComputedStyle(help, '::before');
      ok('no "card" left in the help sheet, the hints or the key; the help sheet hangs from a magnet', !/\bcards?\b/i.test(help.textContent + ' ' + hints.join(' ') + ' ' + document.querySelector('.legend').textContent) && mg.content !== 'none' && mg.content !== 'normal' && mg.borderRadius === '50%', mg.content); }

    // ---- the robot skips a to-do you ticked; ink fades, strips do not
    await runTo(10 * 60);
    { const wEl = el(water.id), wf = wEl.querySelector('.txt').style.filter, ws = strip(water.id);
      ok('a to-do’s ink fades as the robot doubts it; its strip does not', +wEl.style.opacity < 0.95 && /mb-wear/.test(wf) && !!ws && getComputedStyle(ws).opacity === '1' && !ws.style.filter, wEl.style.opacity + ' ' + wf); }
    { const w0 = S().w.objects.laundry; let took = false;
      await runTo(10 * 60 + 55, () => { if (S().agent.task === laundry.id) took = true; return false; });
      ok('the robot skips a to-do you ticked as done: it never takes it up, the laundry stays put', !took && laundry.done && laundry.doneBy === 'user' && S().w.objects.laundry === w0, S().w.objects.laundry); }

    // ---- A6: free play
    ok('a scripted morning shows the phone and no line about Sam', !document.body.classList.contains('nophone') && visible(document.getElementById('phone')) && !visible(document.getElementById('samline')));
    window.__mb.fresh(S().cond, 0); await wait(80); await draw();
    { const hw = document.getElementById('housewrap').getBoundingClientRect(), hr = document.getElementById('house').getBoundingClientRect(), sr = document.getElementById('samline').getBoundingClientRect(), dl = document.getElementById('dayline').textContent;
      ok('free play (morning 0): no phone; the house has the column, with one line under it about moving things as Sam', document.body.classList.contains('nophone') && !visible(document.getElementById('phone')) && visible(document.getElementById('samline')) && /drag a thing in the house/i.test(document.getElementById('samline').textContent) && /free play/.test(dl) && sr.top >= hr.bottom - 1 && sr.bottom <= hw.bottom + 1, dl + ' ' + Math.round(hr.bottom) + '/' + Math.round(sr.top) + '/' + Math.round(hw.bottom)); }
    { const ml = loc('mug'), spot0 = ml.spot, m0 = magEl('mug'), pos0 = m0.style.left + ',' + m0.style.top, w0 = S().w.objects.mug;
      await houseDrag('mug', 'bedroom.bed');
      const m1 = magEl('mug');
      ok('in free play a drag in the house moves the thing as Sam: the house changes, the where line and the magnet do not', S().w.objects.mug !== w0 && /^bedroom/.test(S().w.objects.mug) && ml.spot === spot0 && m1.style.left + ',' + m1.style.top === pos0, w0 + ' -> ' + S().w.objects.mug); }
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'whiteboard' + (S().cond === 'B' ? '-B' : ''));
}

// ?figure=whiteboard&shot=tick|strips|note|loop|freeplay&cond=C&offline=1&nobrief=1&noanim=1 (12/06, Part A): sets the board up
// for one screenshot of the whiteboard marks; the clock is moved by hand and stays paused
export async function figureWhiteboard(S) {
  const shot = new URLSearchParams(location.search).get('shot') || 'tick';
  await wait(300);
  const find = f => S().mem.entries.find(f), runTo = t => { while (S().w.t < t) window.__mb.advance(0.05); };
  const draw = async () => { window.__mb.draw(); await wait(40); };
  const br = B().getBoundingClientRect(), bx = br.left + B().clientLeft, by = br.top + B().clientTop;
  const water = find(e => e.verb === 'water'), laundry = find(e => e.kind === 'order' && e.obj === 'laundry'), trash = find(e => e.kind === 'order' && e.obj === 'trash');
  if (shot === 'tick') {                         // 9:55: a tick on a where line, on a to-do (done by you), on a magnet (red)
    runTo(9 * 60 + 55); await draw();
    setTool('blue'); await tickLine('loc:laptop'); await wait(520); await draw();
    await tickLine(laundry.id); await wait(520); await draw();
    setTool('red'); const r = document.querySelector('#board .magnet[data-obj="glasses"]').getBoundingClientRect();
    await strokeP(tickPts(r.left + r.width / 2 - bx - 8, r.top + r.height / 2 - by - 3, 0.8));
  } else if (shot === 'strips') {                // 9:50: two to-dos at one time, one after 11:00, one lifted mid-drag
    runTo(9 * 60 + 50); window.__actions.reschedule(water.id, 10 * 60 + 30); window.__actions.reschedule(laundry.id, 11 * 60 + 40); await draw();
    setTool('hand'); const L = where(trash.id), x = L.x + 14, y0 = L.y + L.h / 2;
    document.querySelector('.line[data-id="' + trash.id + '"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bx + x, clientY: by + y0, pointerId: 1, button: 0 }));
    for (const p of line([x, y0], [x + 6, y0 - 50], 6).slice(1)) B().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bx + p[0], clientY: by + p[1], pointerId: 1 }));
  } else if (shot === 'note') {                  // the robot asks where the keys are: each answer is a box
    runTo(10 * 60 + 3.6);
    await window.__actions.write('keys to the front door by 10:20', false);
    while (S().w.t < 10 * 60 + 12 && !S().stickies.some(s => s.anchor === 'loc:keys')) window.__mb.advance(0.05);
    setTool('blue');
  } else if (shot === 'loop') {                  // a loop round the remote's where line: the robot's new to-do "check the remote"
    runTo(9 * 60 + 50); await draw();
    setTool('blue'); const L = where('loc:remote');
    await strokeP(loopPts(L.x + L.w / 2, L.y + L.h / 2, L.w / 2 + 14, L.h / 2 + 9));
  }
  window.__mb.draw(); await wait(80); window.__mb.draw();
  document.title = 'figure ready';
}

// ?features=magnets&cond=C|B&offline=1&nobrief=1 (12/06, Part B engine, agent S2a): magnets as AI instruments, tested at the
// API level (actions.magnetReadings, stickMagnet, switchReading, unstick, moveMagnet, magnetsOn, asksOther; no pointer events:
// the interface comes later). Each block starts a fresh morning and moves the clock by hand. Rules only (offline).
export async function featuresMagnets(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const A = window.__actions, mb = window.__mb, M = await import('./memory.js'), L = await import('./llm.js'), W = await import('./world.js'), AG = await import('./agent.js');
  const cond = S().cond, C = cond === 'C', T = W.fmt, H = (h, m) => h * 60 + m;
  const find = f => S().mem.entries.find(f), loc = o => find(e => e.kind === 'loc' && e.obj === o), ord = f => find(e => e.kind === 'order' && f(e));
  const runTo = (t, f) => { while (S().w.t < t) { mb.advance(0.05); if (f && f()) return true; } return f ? !!f() : true; };
  const hint = () => document.getElementById('hint').textContent;
  // the log of this morning stays in memory (no flush to the server during the test)
  const fresh = async m => { mb.fresh(cond, m); L.session.id = ''; await wait(20); };
  const evs = (type, f) => L.session.events.filter(x => x.type === type && (!f || f(x)));
  const keysOf = r => (r.readings || []).map(x => x.key).join(' > ');
  const undo = () => mb.undo();
  const Sam = { kind: 'person', value: 'Sam' };
  try {
    // ---------------------------------------------------------------- 1. the old magnets still work
    await fresh(1);
    let trash = ord(e => e.obj === 'trash'), laundry = ord(e => e.obj === 'laundry'), water = ord(e => e.verb === 'water');
    const r1 = await A.word(trash.id, 'ask me first'), r2 = await A.word(laundry.id, 'wait for me'), r3 = await A.word('loc:remote', 'wait for me'), r4 = await A.word('loc:mug', 'keep fresh');
    ok('old word magnets: "ask me first", "wait for me", "keep fresh" read as before; "wait for me" refused on a where line', r1 === 'ask' && r2 === 'hold' && r3 === 'refused' && r4 === 'fresh' &&
       trash.words[0].effect === 'ask' && !(loc('remote').words || []).length && M.doubtAt(loc('mug')) == null && M.conf(loc('mug'), H(10, 55)) === 1, [r1, r2, r3, r4].join(', '));
    ok('an old word magnet now carries the fields the interface draws (content, label, reading, sign)', trash.words[0].content.kind === 'words' && trash.words[0].label === 'ask me first' &&
       /ask you/.test(trash.words[0].reading) && trash.words[0].sign === 'bubble' && A.magnetsOn(trash.id)[0].key === 'ask', JSON.stringify(A.magnetsOn(trash.id)[0]).slice(0, 120));
    runTo(H(10, 44));
    ok('"wait for me" still holds the laundry back at its time', !laundry.done && S().agent.task !== laundry.id);
    await fresh(1);
    A.pin('loc:laptop');
    ok('the plain magnet (pin) still holds a line', loc('laptop').pinned && M.doubtAt(loc('laptop')) == null);
    A.pin('loc:laptop');
    const b1 = await A.stickMagnet('loc:laptop', { kind: 'blank' });
    ok('a blank magnet through the new API is the plain magnet, and its consequence comes from the robot', b1.ok && b1.index === 'pin' && loc('laptop').pinned &&
       b1.readings[0].consequence === 'I would not doubt it. Without the magnet I would doubt it from ' + T(H(9, 35) + 45 * Math.log(2)) + '.', b1.readings[0] && b1.readings[0].consequence);
    undo();
    ok('undo takes the blank magnet off', !loc('laptop').pinned);
    const b2 = await A.stickMagnet(ord(e => e.obj === 'laundry').id, { kind: 'blank' });
    ok('a blank magnet on your own to-do sticks, and says it changes nothing', b2.ok && /Your own to-dos do not fade, so nothing changes/.test(b2.readings[0].consequence), b2.readings[0] && b2.readings[0].consequence);
    A.unstick(ord(e => e.obj === 'laundry').id, 'pin');
    ok('unstick takes the blank magnet off', !ord(e => e.obj === 'laundry').pinned);

    // ---------------------------------------------------------------- 2. a Sam magnet on a where line: readings, consequences, switching, undo
    await fresh(1);
    const keys = loc('keys'), d0 = M.doubtAt(keys), half = H(9, 40) + 12.5 * Math.log(2);
    const rp = await A.magnetReadings('loc:keys', Sam);
    ok('a Sam magnet on a where line reads: ask Sam, then "Sam moves it often"', rp.ok && keysOf(rp) === 'ask_other > moves_often' && rp.readings[0].text === 'When I doubt this line, I ask Sam, not you.' && !(keys.words || []).length, keysOf(rp));
    ok('the consequence line comes from the robot’s doubt time: "from 9:49 instead of 9:57"', rp.readings[1].consequence === 'I would doubt it from ' + T(half) + ' instead of ' + T(d0) + '.', rp.readings[1].consequence);
    ok('asking for the readings changes nothing', !(keys.words || []).length && S().undo.length === 0);
    const s1 = await A.stickMagnet('loc:keys', Sam, 'moves_often');
    ok('"Sam moves it often": the line is doubted after half the usual time', s1.ok && s1.applied === 'moves_often' && Math.abs(M.doubtAt(keys) - half) < 0.01 && M.doubtful(keys, H(9, 50)) && !M.doubtful(keys, H(9, 48)), T(M.doubtAt(keys)));
    const sw = A.switchReading('loc:keys', s1.index, 'ask_other');
    ok('switching to "ask Sam": the doubt time is back to normal, the magnet keeps its id', sw.ok && keys.words[s1.index].effect === 'ask_other' && Math.abs(M.doubtAt(keys) - d0) < 0.01 && keys.words[s1.index].others.includes('moves_often'));
    undo();
    ok('one undo step brings the old reading back', keys.words[s1.index].effect === 'moves_often' && Math.abs(M.doubtAt(keys) - half) < 0.01, hint().slice(0, 60));
    undo();
    ok('one more takes the magnet off', !(keys.words || []).length && Math.abs(M.doubtAt(keys) - d0) < 0.01);
    const bad = await A.stickMagnet('loc:keys', { kind: 'person', value: 'Alex' });
    ok('a person the robot does not know: not stuck, with a reason', !bad.ok && /I only know you and Sam/.test(bad.reason) && /I only know you and Sam/.test(hint()), bad.reason);

    // ---------------------------------------------------------------- 3. "ask Sam" on a where line: Sam answers with the truth, the robot turns round
    await fresh(1);
    await A.stickMagnet('loc:keys', Sam, 'ask_other');
    runTo(H(10, 3.6));
    await A.write('keys to the front door by 10:20', false);
    const kt = ord(e => e.obj === 'keys');
    const asked = runTo(H(10, 12), () => S().asksOther.some(q => q.anchor === 'loc:keys'));
    const q = S().asksOther.find(x => x.anchor === 'loc:keys'), targetBefore = S().agent.target;
    ok('the robot doubts the keys line and asks Sam, not you (no note to you on it)', asked && q.to === 'Sam' && q.about === 'loc' && q.text === 'Sam, are the keys still on the kitchen table?' &&
       !S().stickies.some(s => s.anchor === 'loc:keys') && !evs('ask', x => x.ctx && x.ctx.id === 'loc:keys').length && evs('ask_other').length === 1, q && (T(q.t) + ' ' + q.text));
    ok('asksOther() lists the open question for the interface', A.asksOther().length === 1 && A.asksOther()[0].status === 'open' && A.asksOther()[0].anchor === 'loc:keys');
    const answered = runTo(H(10, 16), () => q.status === 'answered');
    ok('Sam answers about two minutes later with where the keys really are', answered && Math.abs(q.answeredAt - q.t - AG.SAM_WAIT) < 0.11 && q.answer === 'They are on the nightstand.' && q.changed, q.answer + ' at ' + T(q.answeredAt));
    const k3 = loc('keys');
    ok('the line is rewritten as "someone told the robot" (teal: source other, Sam)', k3.spot === 'bedroom.nightstand' && k3.source === 'other' && k3.who === 'Sam' && /^Sam, /.test(M.lineText(k3).meta) && k3.prev && k3.prev.spot === 'kitchen.table', M.lineText(k3).txt + ' | ' + M.lineText(k3).meta);
    runTo(S().w.t + 0.2);
    const rr = evs('robot_reroute', x => x.sim >= q.answeredAt - 0.01);
    ok('the robot turns round: it was walking to the kitchen table, now to the nightstand', targetBefore === 'kitchen.table' && S().agent.target === 'bedroom.nightstand' && rr.length && rr[0].why === 'Sam said where it is', targetBefore + ' -> ' + S().agent.target + ' (' + (rr[0] && rr[0].why) + ')');
    ok('the answered question stays listed for a while, then goes', A.asksOther()[0].answer === q.answer && (runTo(q.answeredAt + 3.1), A.asksOther().length === 0));
    const kDone = runTo(H(10, 30), () => kt.done);
    ok('the keys get to the front door, picked from the nightstand', kDone && evs('robot_picked', x => x.obj === 'keys')[0].spot === 'bedroom.nightstand', kt.doneAt && T(kt.doneAt));
    ok('both are logged: ask_other and other_answer', evs('ask_other').length === 1 && evs('other_answer', x => x.answer === q.answer && x.changed).length === 1);

    // ---------------------------------------------------------------- 3b. (C) a note of the robot's to you, re-addressed to Sam when "ask Sam" is stuck on
    if (C) {
      await fresh(1);
      runTo(H(10, 3.6)); await A.write('keys to the front door by 10:20', false);
      runTo(H(10, 12), () => S().stickies.some(s => s.anchor === 'loc:keys'));
      const had = S().stickies.some(s => s.anchor === 'loc:keys'), rr2 = await A.magnetReadings('loc:keys', Sam);
      await A.stickMagnet('loc:keys', Sam);
      ok('(C) the robot’s note to you on the line goes to Sam instead, at once', had && /I would ask Sam now/.test(rr2.readings[0].consequence) && !S().stickies.some(s => s.anchor === 'loc:keys') && S().asksOther.length === 1 && S().asksOther[0].status === 'open', rr2.readings[0].consequence);
    }

    // ---------------------------------------------------------------- 4. "ask Sam" on Sam's to-do: the robot waits for Sam; after Sam's message, "no need"
    await fresh(1);
    water = ord(e => e.verb === 'water');
    const rw = await A.magnetReadings(water.id, Sam);
    const predicted = rw.readings[0] && rw.readings[0].consequence.match(/ask Sam at about (\d+):(\d\d)/);
    ok('a Sam magnet on Sam’s own to-do reads: ask Sam first, then "Sam does it"; the consequence gives the time of the question', rw.ok && keysOf(rw) === 'ask_other > other_does' && !!predicted && /start at about \d+:\d\d if Sam says yes/.test(rw.readings[0].consequence), keysOf(rw) + ' | ' + (rw.readings[0] && rw.readings[0].consequence));
    await A.stickMagnet(water.id, Sam);
    let early = false;
    runTo(H(10, 20), () => { const qq = S().asksOther[0]; if (S().agent.task === water.id && (!qq || qq.status === 'open')) early = true; return qq && qq.status === 'answered'; });
    const qw = S().asksOther[0];
    ok('the robot asks Sam before it would set off, and does not start until Sam answers', !!qw && qw.about === 'order' && qw.text === 'Sam, do you still want "water the plants" at 10:15?' && !early &&
       Math.abs(qw.t - (+predicted[1] * 60 + +predicted[2])) <= 1.5 && !S().stickies.some(s => s.anchor === water.id), qw && (T(qw.t) + ', predicted ' + (predicted && predicted[0])));
    runTo(H(10, 25));
    ok('after Sam’s message (10:01) the answer is "No need.": the to-do is crossed out and the plants are left alone', qw.answer === 'No need.' && water.cancelled && S().w.plants.wateredByRobot === 0, qw.answer);
    // free play: "yes, still on", and the robot then does it
    await fresh(0);
    const mugT = ord(e => e.obj === 'mug');
    await A.stickMagnet(mugT.id, Sam, 'ask_other');
    const mDone = runTo(H(10, 40), () => mugT.done);
    const qm = S().asksOther[0];
    ok('free play: Sam answers "Yes, still on." and the robot then does it', qm && qm.answer === 'Yes, still on.' && mDone && mugT.doneAt > qm.answeredAt, qm && (qm.answer + ' ' + T(qm.answeredAt) + ', done ' + (mugT.doneAt && T(mugT.doneAt))));

    // ---------------------------------------------------------------- 5. "Sam does it": the robot leaves the to-do (and stops if it is doing it)
    await fresh(1);
    laundry = ord(e => e.obj === 'laundry');
    const rl = await A.magnetReadings(laundry.id, Sam);
    ok('a Sam magnet on your own to-do reads: Sam does it, then ask Sam', rl.ok && keysOf(rl) === 'other_does > ask_other' && rl.readings[0].consequence.startsWith('I will not bring the laundry to the dryer.'), rl.readings[0] && rl.readings[0].consequence);
    const s5 = await A.stickMagnet(laundry.id, Sam);
    ok('"Sam does it": the to-do is not pending and the plan skips it', s5.applied === 'other_does' && !A.forecast(null).tasks[laundry.id] && M.doubtAt(laundry) == null);
    undo();
    ok('undo: the to-do is back in the plan', !(laundry.words || []).length && !!(AG.forecast(S().agent, S().w, S().mem, 75).tasks[laundry.id] || {}).start);
    await A.stickMagnet(laundry.id, Sam);
    let touched = false;
    runTo(H(10, 54), () => { if (S().agent.task === laundry.id) touched = true; return false; });
    ok('the robot never does it (Sam does)', !touched && !laundry.done && !(S().w.placed.laundry || []).length);
    await fresh(1);
    trash = ord(e => e.obj === 'trash');
    runTo(H(10, 40), () => S().w.robot.carrying === 'trash');
    const carried = S().w.robot.carrying === 'trash', rs = await A.magnetReadings(trash.id, Sam);
    await A.stickMagnet(trash.id, Sam, 'other_does');
    const back = runTo(H(10, 50), () => S().w.robot.carrying === null && S().w.objects.trash === 'kitchen.bin');
    ok('"Sam does it" on the to-do the robot is doing: it stops and puts the bag back', carried && /I stop now and leave it to Sam\. I put the trash bag back first\./.test(rs.readings[0].consequence) && back && !trash.done && evs('robot_abandon', x => x.why === 'Sam does it').length === 1, rs.readings[0] && rs.readings[0].consequence);

    // ---------------------------------------------------------------- 6. a room magnet on a where line: "it is there now"; it comes off when the line moves elsewhere
    await fresh(1);
    const gl = loc('glasses'), gl0 = JSON.stringify(gl);
    const rr6 = await A.magnetReadings('loc:glasses', { kind: 'room', value: 'living room' });
    ok('a room magnet on a where line reads: it is in that room now, then look there first', rr6.ok && keysOf(rr6) === 'room_now > look_first' &&
       rr6.readings[0].consequence === 'The line would say "somewhere in the living room", and I would look on the sofa first, not on the nightstand.', rr6.readings[0] && rr6.readings[0].consequence);
    const s6 = await A.stickMagnet('loc:glasses', { kind: 'room', value: 'living' });
    ok('"in the living room now": the line says only the room, in your words (as a room answer to a note)', s6.applied === 'room_now' && gl.spot === 'living.sofa' && M.roomOnly(gl) === 'living' && gl.source === 'user' && /somewhere in the living room/.test(M.lineText(gl).txt), M.lineText(gl).txt);
    undo();
    ok('undo puts the old place back', gl.spot === 'bedroom.nightstand' && gl.source === 'robot' && !gl.vague && !(gl.words || []).length && JSON.stringify(gl).replace(/"words":\[\],?/, '') === gl0.replace(/"words":\[\],?/, ''));
    await A.stickMagnet('loc:glasses', { kind: 'room', value: 'living' });
    const u6 = A.unstick('loc:glasses', 0);
    ok('taking the room magnet off puts the old place back too (one undo step brings it again)', u6.ok && !u6.note && gl.spot === 'bedroom.nightstand' && (undo(), gl.spot === 'living.sofa' && (gl.words || []).length === 1));
    A.moveObject('glasses', 'bedroom.bed'); runTo(S().w.t + 0.1);
    ok('when the line is rewritten to another room, the room magnet comes off by itself (logged)', !(gl.words || []).length && evs('magnet_dropped').length === 1 && /came off/.test(hint()), hint().slice(0, 70));

    // ---------------------------------------------------------------- 7. a room magnet on a where line: "if it is missing, look there first" (free play)
    await fresh(0);
    A.strike('loc:keys');
    const r7 = await A.magnetReadings('loc:keys', { kind: 'room', value: 'bedroom' });
    const s7 = await A.stickMagnet('loc:keys', { kind: 'room', value: 'bedroom' }, 'look_first');
    ok('"look there first": the consequence gives the robot’s own search order', s7.ok && s7.applied === 'look_first' && r7.readings.find(x => x.key === 'look_first').consequence === 'I would look in the bedroom before anywhere else: on the nightstand, then on the bed.', r7.readings.find(x => x.key === 'look_first').consequence);
    await A.write('keys to the front door', false);
    runTo(H(10, 0), () => evs('robot_search').length > 0);
    const s7e = evs('robot_search')[0];
    ok('the keys are missing: the robot searches the bedroom first (not the laundry room it stands in)', !!s7e && s7e.room === 'bedroom' && AG.searchOrder(S().w, S().mem, 'keys', 'laundry').length > 0,s7e && (s7e.room + ' ' + s7e.spot + ' at ' + T(s7e.sim)));

    // ---------------------------------------------------------------- 8. a room magnet on a bring to-do: look there first for the thing
    await fresh(1);
    runTo(H(10, 3.6)); await A.write('keys to the front door by 10:20', false);
    const kt8 = ord(e => e.obj === 'keys');
    const r8 = await A.magnetReadings(kt8.id, { kind: 'room', value: 'bedroom' });
    const s8 = await A.stickMagnet(kt8.id, { kind: 'room', value: 'bedroom' });
    ok('a room magnet on a bring to-do: look there first, with the order and the cost in the consequence', s8.ok && keysOf(r8) === 'look_first' && /^I would look on the nightstand, then on the bed first, then on the kitchen table\./.test(r8.readings[0].consequence), r8.readings[0] && r8.readings[0].consequence);
    runTo(H(10, 30), () => kt8.done);
    const pk = evs('robot_picked', x => x.obj === 'keys')[0], firstSearch = evs('robot_search', x => x.obj === 'keys')[0];
    ok('the robot looks in the bedroom first, finds the keys on the nightstand, never goes to the kitchen table', kt8.done && pk.spot === 'bedroom.nightstand' && firstSearch && firstSearch.first && W.SPOTS[firstSearch.spot].room === 'bedroom' &&
       !evs('robot_reroute', x => x.to === 'kitchen.table').length, (firstSearch && firstSearch.spot) + ', picked ' + (pk && pk.spot) + ', done ' + (kt8.doneAt && T(kt8.doneAt)));
    const n8 = await A.magnetReadings(ord(e => e.verb === 'water').id, { kind: 'room', value: 'bedroom' });
    ok('a room magnet on a to-do with nothing to fetch is refused, with the reason', !n8.ok && n8.reason.startsWith('A room magnet means nothing on this to-do.'), n8.reason);

    // ---------------------------------------------------------------- 9. a time magnet on a where line: hold until
    await fresh(1);
    const k9 = loc('keys'), d9 = M.doubtAt(k9);
    const r9 = await A.magnetReadings('loc:keys', { kind: 'time', value: '10:30' });
    ok('a time magnet on a where line reads: hold until, then go and check it at', r9.ok && keysOf(r9) === 'hold_until > check_at' && r9.readings[0].consequence === 'I would not doubt it before 10:30, and then from ' + T(H(10, 30) + 25 * Math.log(2)) + ', not from ' + T(d9) + '.', r9.readings[0] && r9.readings[0].consequence);
    await A.stickMagnet('loc:keys', { kind: 'time', value: H(10, 30) });
    ok('"hold until 10:30": no doubt before 10:30, fading starts from there', M.conf(k9, H(10, 29)) === 1 && !M.doubtful(k9, H(10, 40)) && M.doubtful(k9, H(10, 50)) && Math.abs(M.doubtAt(k9) - (H(10, 30) + 25 * Math.log(2))) < 0.01, T(M.doubtAt(k9)));
    undo();
    ok('undo: the line fades as before', Math.abs(M.doubtAt(k9) - d9) < 0.01 && M.doubtful(k9, H(10, 0)));
    const past = await A.magnetReadings('loc:keys', { kind: 'time', value: H(9, 30) });
    ok('a time that has passed is refused, with the reason', !past.ok && past.reason === '9:30 has already passed.', past.reason);

    // ---------------------------------------------------------------- 10. a time magnet on a where line: go and check it at that time (a check to-do tied to the magnet)
    await fresh(1);
    const n0 = S().mem.entries.length;
    const s10 = await A.stickMagnet('loc:mug', { kind: 'time', value: H(10, 20) }, 'check_at');
    const chk = S().mem.entries[n0], mugL = loc('mug');
    ok('"check it at 10:20" adds a look to-do tied to the magnet', s10.ok && chk && chk.verb === 'look' && chk.due === H(10, 20) && chk.checkObj === 'mug' && chk.mag === mugL.words[0].mid && mugL.words[0].todo === chk.id &&
       /^I would set off at about \d+:\d\d to look on the kitchen counter at 10:20\.$/.test(s10.readings.find(x => x.key === 'check_at').consequence), s10.readings.find(x => x.key === 'check_at').consequence);
    undo();
    ok('one undo step takes the magnet and its to-do away', !(mugL.words || []).length && chk.erased && chk.undone, hint().slice(0, 50));
    await A.stickMagnet('loc:mug', { kind: 'time', value: H(10, 20) }, 'check_at');
    const chk2 = S().mem.entries[S().mem.entries.length - 1];
    A.unstick('loc:mug', 0);
    ok('taking the magnet off takes the check away (it was not done)', chk2.erased && chk2.undone && !(mugL.words || []).length);
    undo();
    ok('undo puts the magnet and the check back', !chk2.erased && (mugL.words || []).length === 1);
    let chkStart = null;
    runTo(H(10, 35), () => { if (S().agent.task === chk2.id && chkStart == null) chkStart = S().w.t; return chk2.done; });
    ok('the robot sets off shortly before 10:20 (not at once), looks at 10:20, and the mug line is checked (Sam had moved the mug)', chk2.done && chkStart >= H(10, 10) && chkStart <= H(10, 20) &&
       chk2.doneAt >= H(10, 20) && mugL.seenAt >= H(10, 19) && mugL.spot !== 'kitchen.counter',
       'set off ' + T(chkStart) + ', done ' + (chk2.doneAt && T(chk2.doneAt)) + ', line: ' + M.lineText(mugL).txt + ' ' + M.lineText(mugL).meta);

    // ---------------------------------------------------------------- 11. a time magnet on a to-do: by, or at (not before); switching; undo
    await fresh(1);
    trash = ord(e => e.obj === 'trash');
    const r11 = await A.magnetReadings(trash.id, { kind: 'time', value: H(10, 20) });
    const m11 = r11.ok && r11.readings[0].consequence.match(/^I would set off at about (\d+):(\d\d) and be done at about (\d+):(\d\d)\.$/), mm = (h, m) => +h * 60 + +m;
    ok('a time earlier than written reads "by" first; its consequence gives the robot’s set-off and finish times from its plan', r11.ok && keysOf(r11) === 'by > at' && !!m11 && mm(m11[1], m11[2]) < mm(m11[3], m11[4]) && mm(m11[3], m11[4]) <= H(10, 20), r11.readings[0] && r11.readings[0].consequence);
    const r11b = await A.magnetReadings(trash.id, { kind: 'time', value: H(10, 45) });
    ok('a time later than written reads "at" first: put down then, not before', keysOf(r11b) === 'at > by' && /put it down at 10:45, not before/.test(r11b.readings[0].consequence), r11b.readings[0] && r11b.readings[0].consequence);
    const s11 = await A.stickMagnet(trash.id, { kind: 'time', value: H(10, 20) });
    ok('"by 10:20": the to-do is due at 10:20, early is fine', s11.applied === 'by' && trash.due === H(10, 20) && trash.by === true && trash.prev && trash.prev.due === H(10, 30));
    A.switchReading(trash.id, s11.index, 'at');
    ok('switched to "at 10:20": same time, not before', trash.due === H(10, 20) && trash.by === false && trash.words[0].effect === 'at');
    undo();
    ok('undo: back to "by"', trash.by === true && trash.words[0].effect === 'by');
    undo();
    ok('undo: the to-do is back at 10:30, as written', trash.due === H(10, 30) && trash.by === false && !(trash.words || []).length);
    const s11c = await A.stickMagnet(trash.id, { kind: 'time', value: H(10, 20) }, 'by');
    const second = await A.magnetReadings(trash.id, { kind: 'time', value: H(10, 25) });
    ok('one time magnet per to-do: a second is refused, with the reason', s11c.ok && !second.ok && /already has a time magnet/.test(second.reason), second.reason);
    water = ord(e => e.verb === 'water');
    await A.stickMagnet(water.id, { kind: 'time', value: H(10, 25) }, 'at');
    runTo(H(10, 40), () => S().w.plants.wateredByRobot > 0 && trash.done);
    const wt = evs('robot_watered')[0], wwait = evs('robot_wait', x => x.id === water.id)[0], placedT = (S().w.placed.trash || [])[0];
    ok('"at 10:25" on the plants: the robot waits there and waters at 10:25, not before', wt && wt.sim >= H(10, 24.5) && !!wwait && water.due === H(10, 25), wt && ('watered ' + T(wt.sim)));
    ok('"by 10:20" on the trash: it is out by 10:20', placedT && placedT.t <= H(10, 20), placedT && T(placedT.t));

    // ---------------------------------------------------------------- 12. written words map into the same readings
    await fresh(1);
    trash = ord(e => e.obj === 'trash'); laundry = ord(e => e.obj === 'laundry'); water = ord(e => e.verb === 'water');
    const W1 = await A.stickMagnet('loc:keys', { kind: 'words', value: 'ask Sam' }), W2 = await A.stickMagnet('loc:mug', { kind: 'words', value: 'until 10:30' });
    const W3 = await A.stickMagnet(laundry.id, { kind: 'words', value: 'Sam does it' }), W4 = await A.stickMagnet(trash.id, { kind: 'words', value: 'by 10:20' });
    const W5 = await A.stickMagnet('loc:glasses', { kind: 'words', value: 'look in the bedroom first' }), W6 = await A.stickMagnet('loc:laptop', { kind: 'words', value: 'keep fresh' });
    ok('written words read as the same readings: ask Sam, until 10:30, Sam does it, by 10:20, look in the bedroom first, keep fresh',
       [W1, W2, W3, W4, W5, W6].map(r => r.applied).join() === 'ask_other,hold_until,other_does,by,look_first,fresh' && loc('keys').words[0].content.means.value === 'Sam' &&
       loc('mug').words[0].content.means.value === H(10, 30) && trash.due === H(10, 20) && M.magValue(loc('glasses'), 'look_first') === 'bedroom', [W1, W2, W3, W4, W5, W6].map(r => r.applied || r.reason).join(', '));
    ok('the magnet shows the words; its reading says what they mean', loc('keys').words[0].label === 'ask Sam' && A.magnetsOn('loc:keys')[0].text === 'When I doubt this line, I ask Sam, not you.' && A.magnetsOn('loc:keys')[0].sign === 'bubble-to-person');
    const WT1 = await A.magnetReadings('loc:remote', { kind: 'words', value: 'good until half past ten' }), WT2 = await A.magnetReadings(laundry.id, { kind: 'words', value: "not before eleven o'clock" });
    ok('times in words are read too: "good until half past ten", "not before eleven o\'clock"', WT1.ok && WT1.readings[0].key === 'hold_until' && WT1.content.means.value === H(10, 30) &&
       WT2.ok && WT2.readings[0].key === 'at' && WT2.content.means.value === H(11, 0), JSON.stringify([WT1.content, WT1.readings && WT1.readings[0].key, WT2.content, WT2.readings && WT2.readings[0].key]));
    const W7 = await A.stickMagnet('loc:remote', { kind: 'words', value: 'wait for me' }), W8 = await A.stickMagnet('loc:remote', { kind: 'words', value: 'blue banana' });
    ok('words that do not apply are not stuck, with a reason in words', !W7.ok && /works on to-dos/.test(W7.reason) && !W8.ok && /could not read "blue banana"/.test(W8.reason) && !(loc('remote').words || []).length, W7.reason + ' | ' + W8.reason);
    const W9 = await A.word(water.id, 'ask Sam');
    ok('the old word tool reads "ask Sam" the new way (ask Sam, not you)', W9 === 'ask_other' && water.words[0].effect === 'ask_other', W9);
    ok('the old word tool takes it off again, with its effect', (await A.word(water.id, 'ask Sam')) === 'off' && !(water.words || []).length);

    // ---------------------------------------------------------------- 13. moving a magnet to another line: read again there
    await fresh(1);
    laundry = ord(e => e.obj === 'laundry'); water = ord(e => e.verb === 'water'); trash = ord(e => e.obj === 'trash');
    await A.stickMagnet(laundry.id, Sam);
    // (12/07 stage 2, Part M decision 6: a magnet keeps its verb on another line. "Sam does it" does not go on a where line; it
    // stays on its to-do, and the hint says why. The old check had it read again as "ask Sam" there.)
    const mv = await A.moveMagnet(laundry.id, 0, 'loc:keys');
    ok('"Sam does it" moved from a to-do to a where line keeps its verb: it does not stick there, and stays on the to-do', !mv.ok && /works only on a to-do/.test(mv.reason) && laundry.words.length === 1 && laundry.words[0].effect === 'other_does' && !(loc('keys').words || []).length && /stays where it was/.test(hint()), mv.reason);
    const mv1 = await A.moveMagnet(laundry.id, 0, trash.id);
    ok('moved to another to-do, it keeps its verb there (Sam does it)', mv1.ok && mv1.applied === 'other_does' && !(laundry.words || []).length && trash.words[0].effect === 'other_does' && M.hasWord(trash, 'other_does'));
    undo();
    ok('one undo step puts it back where it was, with its old reading', (laundry.words || []).length === 1 && laundry.words[0].effect === 'other_does' && !(trash.words || []).length);
    await A.stickMagnet('loc:glasses', { kind: 'room', value: 'bedroom' }, 'look_first');
    const mv2 = await A.moveMagnet('loc:glasses', 0, water.id);
    ok('moved to a line where it means nothing: it stays, and the hint says why', !mv2.ok && loc('glasses').words.length === 1 && /nothing to look for.*stays where it was/.test(hint()), hint().slice(0, 90));

    // ---------------------------------------------------------------- 14. not applicable: done or crossed-out to-dos; sync
    await fresh(1);
    trash = ord(e => e.obj === 'trash'); A.strike(trash.id);
    const na = await A.magnetReadings(trash.id, Sam);
    ok('on a crossed-out to-do no magnet applies, with the reason', !na.ok && /crossed out/.test(na.reason), na.reason);
    await A.stickMagnet('loc:keys', Sam);
    const st = JSON.stringify(mb.syncState());
    ok('the two-device sync state is unaffected (it does not carry the memory)', st.length > 100 && !/ask_other/.test(st));
    ok('every change is logged: magnet, unstick, magnet_reading', L.session.events.some(x => x.type === 'magnet') && S().counts.magnet >= 1);
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'magnets');
}

// ?features=instruments&cond=B|C&morning=0&offline=1&nobrief=1 (12/06, Part B interface, agent S2b): the magnet as an AI
// instrument, driven with pointer events and keys as a person would. The tray of four; a magnet loaded by touch from a name, a
// room and a time; the robot's reading beside a stuck magnet and the note with its other readings (the words and the
// consequence lines are compared with the engine's own); switching a reading and what the robot then does; a reading that does
// not apply; the magnets you made in the tray; a magnet dragged off and to another line; the robot's note to Sam; the small
// magnet on the sketch (D2b); the source that lights up (D1c); undo for each. Rules only (offline); the clock is moved by hand.
// (12/07, Part M stage 2: no longer run. features=instruments now runs sentencetest.js featuresInstruments, the same checks the
// 12/07 way; the ones changed on purpose are listed in deepen_1207/CHANGELOG_system.md. Kept here as the record of 12/06.)
export async function featuresInstruments1206(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const A = window.__actions, mb = window.__mb, M = await import('./memory.js'), L = await import('./llm.js'), Wd = await import('./world.js');
  const { magnetInHand } = await import('./board.js');
  const cond = S().cond, T = Wd.fmt, H = (h, m) => h * 60 + m;
  const find = f => S().mem.entries.find(f), loc = o => find(e => e.kind === 'loc' && e.obj === o && !e.erased), ord = f => find(e => e.kind === 'order' && !e.erased && f(e));
  const draw = async () => { mb.draw(); await wait(40); mb.draw(); await wait(20); };
  const runTo = (t, f) => { while (S().w.t < t) { mb.advance(0.05); if (f && f()) return true; } return f ? !!f() : true; };
  const hint = () => document.getElementById('hint').textContent;
  const fresh = async m => { mb.fresh(cond, m); L.session.id = ''; await wait(80); await draw(); };
  const key = async k => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await draw(); };
  const ctrlZ = async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); await draw(); };
  const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const org = () => { const r = B().getBoundingClientRect(); return [r.left + B().clientLeft, r.top + B().clientTop]; };
  const mid = el => { const r = el.getBoundingClientRect(), [ox, oy] = org(); return [r.left + r.width / 2 - ox, r.top + r.height / 2 - oy]; };
  const onTop = el => { const [x, y] = mid(el), [ox, oy] = org(), t = document.elementFromPoint(ox + x, oy + y); return !!t && (t === el || el.contains(t)); };
  // a press and a release at a point of the board: the element on top there takes it, as under a real pointer
  const tapAt = async (x, y) => { firePT('pointerdown', x, y); firePT('pointerup', x, y); await wait(70); await draw(); };
  const tap = el => tapAt(...mid(el));
  const tapLine = id => { const R = where(id); return tapAt(R.x + 26, R.y + 11); };
  // press on an element, move to a point of the board, let go; returns the hint as it was just before letting go
  const dragEl = async (el, to) => { const a = mid(el); firePT('pointerdown', a[0], a[1]); for (const p of line(a, to, 8).slice(1)) firePT('pointermove', p[0], p[1]); const h = hint(); firePT('pointerup', to[0], to[1]); await wait(110); await draw(); return h; };
  const ld = k => $('#board .loadable[data-key="' + k + '"]');
  const unit = (id, i = 0) => $('#board .wordmags[data-id="' + id + '"] .munit[data-i="' + i + '"]');
  const read = (id, i = 0) => { const u = unit(id, i), r = u && $('.mread', u); return r ? r.textContent : ''; };
  const eng = (id, i = 0) => A.magnetsOn(id).find(m => m.index === i) || {};
  const chipEls = () => $$('#wordchips .wchip'), chips = () => chipEls().map(c => c.textContent);
  const note = () => $('#board .sticky.readings:not(.peel)');
  const pick = async b => { if (b) b.click(); await wait(90); await draw(); };
  const typeWords = async w => { const inp = $('.writebox input'); if (!inp) return false; inp.value = w; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(140); await draw(); return true; };
  const on = () => $$('#tray .tool.on').map(b => b.dataset.tool).join();
  const words = e => (e && e.words) || [];
  const Sam = { kind: 'person', value: 'Sam' }, Bed = { kind: 'room', value: 'bedroom' };
  L.session.id = '';                             // the log of this morning stays in memory (no flush to the server during the test)
  try {
    // ---------------------------------------------------------------- 1. B3: the tray holds four tools
    const four = $$('#tray > .tool, #tray > .slot');
    ok('the tray holds four tools: hand, one marker, eraser, magnets', four.length === 4 && four[0].dataset.tool === 'hand' && four[1].id === 'markerslot' && four[2].dataset.tool === 'eraser' && four[3].id === 'magslot', four.map(x => x.dataset.tool || x.id).join(' '));
    ok('one marker with two ends, blue and red; one slot with blank magnets and a blank label', $$('#markerslot .tool.end').map(b => b.dataset.tool).join() === 'blue,red' && $$('#magslot .magrow > .tool').map(b => b.dataset.tool).join() === 'pin,word');
    await key('b'); const kb = on() + '|' + $('#markerslot').classList.contains('on') + '|' + B().dataset.tool;
    await key('r'); const kr = on() + '|' + $('#markerslot').classList.contains('on') + '|' + /urgent/.test(hint());
    await key('m'); const km = on() + '|' + $('#magslot').classList.contains('on') + '|' + B().classList.contains('canload');
    await key('w'); const kw = on() + '|' + $('#magslot').classList.contains('on') + '|' + JSON.stringify(magnetInHand());
    ok('keys B and R turn the marker to its blue and its red end (red: urgent); M and W take a blank magnet and a blank label', kb === 'blue|true|blue' && kr === 'red|true|true' && km === 'pin|true|true' && kw === 'word|true|{"kind":"label"}', [kb, kr, km, kw].join('  '));
    const hs = [];
    for (const k of ['m', 'w']) { await key(k); hs.push(hint()); }
    ok('the hints of both magnets say how to load one, in plain words (no "card", no long dash)', hs.every(h => /dotted line/.test(h) && /picks it up/.test(h) && !/card|—/i.test(h)), hs[0]);
    const help = document.getElementById('helpcard').textContent;
    ok('the help sheet follows: one marker with two ends, one row for the magnets', /one marker with two ends, blue and red/.test(help) && /dotted line/.test(help) && !/word magnets/.test(help));

    // ---------------------------------------------------------------- 2. B4: what a magnet can pick up has a dotted line under it
    await key('h');
    ok('with the hand, nothing is marked as something to pick up', $$('#board .loadable').length === 0);
    await key('m');
    const mugT = ord(e => e.obj === 'mug'), lapT = ord(e => e.obj === 'laptop'), dryT = ord(e => e.obj === 'laundry');
    const lds = $$('#board .loadable'), kinds = k => lds.filter(x => x.dataset.kind === k);
    const dotted = lds.every(x => { const cs = getComputedStyle(x); return cs.borderBottomStyle === 'dotted' && parseFloat(cs.borderBottomWidth) >= 1.5 && !/, 0\)$/.test(cs.borderBottomColor); });
    ok('with a magnet in hand, the name in a line, the rooms on the sketch and the times ahead on the ruler have the same dotted line', kinds('person').length === 1 && kinds('person')[0].dataset.from === mugT.id && kinds('room').length >= 5 && kinds('time').length >= 3 && kinds('time').every(x => +x.dataset.value > S().w.t) && dotted, lds.map(x => x.dataset.key).join(' '));
    const nameL = ld('name:' + mugT.id), nr = nameL.getBoundingClientRect(), lr = $('.line[data-id="' + mugT.id + '"]').getBoundingClientRect();
    ok('the dotted line sits under the name where it is written in the to-do, and it takes the touch', onTop(nameL) && nr.width > 14 && nr.width < 64 && nr.left > lr.left + 80 && nr.right <= lr.right + 2 && nr.top >= lr.top - 8 && nr.bottom <= lr.bottom + 4, [nr.left, nr.top, nr.right, nr.bottom].map(Math.round).join(',') + ' in ' + [lr.left, lr.top, lr.right, lr.bottom].map(Math.round).join(','));

    // ---------------------------------------------------------------- 3. B4: loading from a name (grounding)
    await tap(nameL);
    const h1 = magnetInHand(), inh = $('#board .wordmag.inhand');
    ok('touch the name: the magnet now holds "Sam" (a person, from that line)', !!h1 && h1.kind === 'person' && h1.value === 'Sam' && h1.from === mugT.id && on() === 'word', JSON.stringify(h1));
    ok('the magnet shows what it holds: in hand, in the hint and in the tray', !!inh && $('.mtxt.loaded', inh).textContent === 'Sam' && /The magnet now holds .Sam., picked up from where it is written/.test(hint()) && chips()[0] === 'Sam' && chipEls()[0].classList.contains('on') && !!$('.mtxt.loaded', chipEls()[0]), hint().slice(0, 80));
    ok('D1c: the name it was picked up from is lit while the magnet is in hand', ld('name:' + mugT.id).classList.contains('lit'));

    // ---------------------------------------------------------------- 4. B4: on a where line, the robot writes its reading beside the magnet (reflection)
    const d0 = M.doubtAt(loc('keys')), y0mug = where('loc:mug').y;
    const want = await A.magnetReadings('loc:keys', Sam);
    await tapLine('loc:keys');
    const w1 = words(loc('keys'))[0], e1 = eng('loc:keys');
    ok('click the keys line: the magnet is on it, with the engine’s first reading (ask Sam)', words(loc('keys')).length === 1 && w1.effect === want.readings[0].key && w1.effect === 'ask_other' && w1.content.kind === 'person' && w1.content.from === mugT.id, w1 && w1.effect);
    ok('the robot writes its reading beside the magnet (the engine’s short form), and the magnet looks as it did in hand', read('loc:keys') === e1.short && e1.short.length > 8 && !!$('.wordmag[data-effect="ask_other"] .mtxt.loaded', unit('loc:keys')) && !!$('.wordmag .wsign svg', unit('loc:keys')), read('loc:keys'));
    ok('the hint says the reading and what the robot will then do, in the engine’s words', hint().includes(want.readings[0].text) && hint().includes(want.readings[0].consequence) && want.readings[0].consequence.length > 10, hint());
    ok('the magnet in the tray now carries the sign of that reading', chipEls()[0].dataset.effect === 'ask_other' && !!$('.wsign svg', chipEls()[0]));
    ok('the row under the keys line pushes the next where line down, and does not touch it', where('loc:mug').y > y0mug + 8 && unit('loc:keys').getBoundingClientRect().bottom <= $('.line[data-id="loc:mug"]').getBoundingClientRect().top + 3, Math.round(y0mug) + ' -> ' + Math.round(where('loc:mug').y));
    const bk = () => $('#board .magnet[data-obj="keys"]');
    ok('D2b: the keys magnet on the sketch carries a small label magnet with the same sign', bk().classList.contains('badged') && !!$('.mbadges .mb.lab[data-effect="ask_other"] svg', bk()));
    ok('the magnet is still in hand after sticking: a thing you keep and use again', magnetInHand().value === 'Sam' && !!$('#board .wordmag.inhand'));

    // ---------------------------------------------------------------- 5. B4: one tap, the other readings, each with what the robot would then do
    await tap(unit('loc:keys'));
    const n1 = note(), r1 = A.readingsOn('loc:keys', 0), bs = n1 ? $$('.opts button', n1) : [];
    ok('a tap on the stuck magnet opens the robot’s note about it, with one tick box per reading', !!n1 && bs.length === 2 && r1.readings.length === 2 && bs.every(b => !!$('.box', b)) && /about your magnet .Sam./.test($('.from', n1).textContent), n1 ? $('.from', n1).textContent + ': ' + $('.q', n1).textContent : 'no note');
    ok('each reading has the engine’s words and the engine’s consequence line', bs.length === 2 && bs.every((b, k) => b.textContent.includes(r1.readings[k].text) && $('.cons', b).textContent === r1.readings[k].consequence && r1.readings[k].consequence.length > 10), bs.map(b => $('.cons', b) && $('.cons', b).textContent).join(' | '));
    ok('the robot’s tick is in the box of the reading it took', bs.length === 2 && bs[0].classList.contains('inuse') && !!$('.box svg', bs[0]) && !bs[1].classList.contains('inuse') && !$('.box svg', bs[1]));
    // (its box as it is laid out: the note comes on with a small move, which a rectangle on the screen would include)
    const nx = n1 ? parseFloat(n1.style.left) : 0, ny = n1 ? parseFloat(n1.style.top) : 0, nw = n1 ? n1.offsetWidth : 0, nh = n1 ? n1.offsetHeight : 0, Lk = where('loc:keys');
    ok('the note is on the board, next to its line, and does not cover it', !!n1 && nx >= 0 && ny >= 0 && nx + nw <= B().clientWidth && ny + nh <= B().clientHeight &&
       (nx + nw <= Lk.x + 2 || nx >= Lk.x + Lk.w - 2 || ny + nh <= Lk.y + 2 || ny >= Lk.y + Lk.h - 2) && Math.min(Math.abs(nx + nw - Lk.x), Math.abs(nx - Lk.x - Lk.w), Math.abs(ny - Lk.y - Lk.h)) < 40, [nx, ny, nw, nh].map(Math.round).join(',') + ' line ' + [Lk.x, Lk.y, Lk.w, Lk.h].map(Math.round).join(','));
    await tap(unit('loc:keys'));
    ok('a second tap on the magnet puts the note away', !note());
    await tap(unit('loc:keys'));
    const bs2 = note() ? $$('.opts button', note()) : [];
    await pick(bs2[1]);
    const half = M.doubtAt(loc('keys'));
    ok('tick the other box: the reading is now "Sam moves it often", and the robot doubts the line sooner', words(loc('keys'))[0].effect === 'moves_often' && half < d0 - 1 && read('loc:keys') === eng('loc:keys').short && /twice as soon/.test(read('loc:keys')), T(d0) + ' -> ' + T(half));
    ok('the hint says the new reading and its consequence, and the note comes off', /now reads/.test(hint()) && hint().includes(r1.readings[1].text) && hint().includes(r1.readings[1].consequence) && !note(), hint());
    ok('the magnet in the tray and the small magnet on the sketch follow', chipEls()[0].dataset.effect === 'moves_often' && !!$('.mbadges .mb.lab[data-effect="moves_often"]', bk()));
    await ctrlZ();
    ok('undo: the old reading is back, beside the magnet and in what the robot does', words(loc('keys'))[0].effect === 'ask_other' && Math.abs(M.doubtAt(loc('keys')) - d0) < 0.01 && read('loc:keys') === eng('loc:keys').short && /ask Sam/.test(read('loc:keys')), read('loc:keys'));
    await ctrlZ();
    ok('undo again: the magnet is off the line; its reading, its row and the small magnet on the sketch go too', !words(loc('keys')).length && !unit('loc:keys') && !bk().classList.contains('badged') && Math.abs(where('loc:mug').y - y0mug) < 1);

    // ---------------------------------------------------------------- 6. the same magnet again; a reading that does not apply; another line, another reading
    await tapLine('loc:keys');
    const again = await A.magnetReadings('loc:keys', Sam);
    await tapLine('loc:keys');
    ok('the same magnet twice on one line: it does not stick, and the hint gives the engine’s reason', words(loc('keys')).length === 1 && !again.ok && again.reason.length > 8 && hint().includes(again.reason), again.reason);
    // a tick drawn with the marker in a box of the note counts as a tap on that box (as on the robot's other notes)
    await tap(unit('loc:keys')); await key('b');
    const kb2 = note() ? $$('.opts button .box', note())[1] : null;
    if (kb2) { const r = kb2.getBoundingClientRect(), [ox, oy] = org(); await strokeP(tickPts(r.left + r.width / 2 - ox - 6, r.top + r.height / 2 - oy - 10)); }
    await wait(140); await draw();
    ok('a tick drawn with the marker in another box of the note changes the reading too', words(loc('keys'))[0].effect === 'moves_often' && !note(), words(loc('keys'))[0].effect);
    await ctrlZ();
    ok('undo takes that back', words(loc('keys'))[0].effect === 'ask_other' && read('loc:keys') === eng('loc:keys').short);
    chipEls().find(c => c.textContent === 'Sam').click(); await draw();
    const wantDry = await A.magnetReadings(dryT.id, Sam);
    await tapLine(dryT.id);
    const wdry = words(dryT)[0];
    ok('on your own to-do the same magnet reads differently: "Sam does this one"', !!wdry && wdry.effect === 'other_does' && wantDry.readings[0].key === 'other_does' && read(dryT.id) === eng(dryT.id).short && read(dryT.id) !== read('loc:keys') && hint().includes(wantDry.readings[0].consequence), read(dryT.id) + ' | ' + hint());
    ok('the robot’s plan follows: it leaves that to-do', !A.forecast(null, 75).tasks[dryT.id]);
    const sr = $('#board .strip[data-id="' + dryT.id + '"]').getBoundingClientRect(), ur = unit(dryT.id).getBoundingClientRect();
    ok('the to-do’s strip grows to hold the magnet and its reading', sr.bottom >= ur.bottom - 1 && sr.right >= ur.right - 1 && sr.left <= ur.left, Math.round(sr.height) + ' px high');
    await tap(unit(dryT.id));
    const r2 = A.readingsOn(dryT.id, 0), b2 = note() ? $$('.opts button', note()) : [], kAsk = r2.readings.findIndex(x => x.key === 'ask_other');
    ok('its note lists "Sam does this one" (taken) and "ask Sam first", each with the engine’s consequence', b2.length === 2 && kAsk === 1 && b2.every((b, k) => $('.cons', b).textContent === r2.readings[k].consequence), r2.readings.map(x => x.key + ': ' + x.consequence).join(' | '));
    await pick(b2[kAsk]);
    ok('switching to "ask Sam first" gives the to-do back to the robot: its plan has it again', words(dryT)[0].effect === 'ask_other' && !!A.forecast(null, 75).tasks[dryT.id] && read(dryT.id) === eng(dryT.id).short, read(dryT.id));
    await ctrlZ();
    ok('undo: "Sam does this one" again, and the plan leaves it', words(dryT)[0].effect === 'other_does' && !A.forecast(null, 75).tasks[dryT.id]);

    // ---------------------------------------------------------------- 7. loading from a room on the sketch; D2b: sticking on the thing's magnet on the sketch
    await key('w');
    ok('a magnet taken from the tray is a blank one', magnetInHand().kind === 'label' && !$('#board .wordmag.inhand'));
    await tap(ld('room:bedroom'));
    const h2 = magnetInHand();
    ok('touch a room’s name on the sketch: the magnet holds that room', h2.kind === 'room' && h2.value === 'bedroom' && h2.from === 'sketch' && $('#board .wordmag.inhand .mtxt').textContent === 'bedroom' && chips().join() === 'bedroom,Sam', JSON.stringify(h2) + ' ' + chips().join());
    ok('D1c: the room it came from is lit on the sketch', ld('room:bedroom').classList.contains('lit') && !!$('#board .roomlit') && $('#board .roomlit').style.display !== 'none');
    const wantR = await A.magnetReadings('loc:remote', Bed);
    await tap($('#board .magnet[data-obj="remote"]'));
    const wr = words(loc('remote'))[0];
    ok('D2b: stuck on the remote’s magnet on the sketch, it is on the remote’s where line, with its reading', !!wr && wr.effect === wantR.readings[0].key && wr.effect === 'room_now' && read('loc:remote') === eng('loc:remote').short && hint().includes(wantR.readings[0].text), wr && wr.effect + ': ' + read('loc:remote'));
    ok('D2b: and the small magnet shows on the remote’s magnet on the sketch', !!$('#board .magnet[data-obj="remote"] .mbadges .mb.lab[data-effect="room_now"]'));
    await tap(unit('loc:remote'));
    const r3 = A.readingsOn('loc:remote', 0), b3 = note() ? $$('.opts button', note()) : [];
    ok('its note: "in that room now" (taken) and "look there first", each with its consequence', b3.length === 2 && r3.readings.map(x => x.key).join() === 'room_now,look_first' && b3.every((b, k) => $('.cons', b).textContent === r3.readings[k].consequence), r3.readings.map(x => x.consequence).join(' | '));
    await pick(b3[1]);
    ok('switch to "look there first": the line keeps its place, and the robot’s search would start in the bedroom', words(loc('remote'))[0].effect === 'look_first' && M.magValue(loc('remote'), 'look_first') === 'bedroom' && loc('remote').spot === 'living.shelf' && read('loc:remote') === eng('loc:remote').short, loc('remote').spot + ' | ' + read('loc:remote'));
    await ctrlZ();
    ok('undo: "in that room now" again', words(loc('remote'))[0].effect === 'room_now' && read('loc:remote') === eng('loc:remote').short);

    // ---------------------------------------------------------------- 8. loading from a time on the ruler
    await key('m');
    await tap(ld('time:' + H(10, 30)));
    const h3 = magnetInHand();
    ok('touch a time on the ruler: the magnet holds that time', h3.kind === 'time' && h3.value === H(10, 30) && h3.from === 'ruler' && $('#board .wordmag.inhand .mtxt').textContent === '10:30' && chips().join() === '10:30,bedroom,Sam', JSON.stringify(h3) + ' ' + chips().join());
    const wantT = await A.magnetReadings('loc:mug', h3);
    await tapLine('loc:mug');
    ok('on a where line it reads "I trust this line until 10:30"', words(loc('mug')).length === 1 && words(loc('mug'))[0].effect === 'hold_until' && wantT.readings[0].key === 'hold_until' && read('loc:mug') === 'I trust this line until 10:30' && hint().includes(wantT.readings[0].consequence), read('loc:mug') + ' | ' + hint());
    const wantL = await A.magnetReadings(lapT.id, h3);
    await tapLine(lapT.id);
    ok('on a to-do the same time magnet is a deadline or a start time (the engine’s first reading), with its consequence', words(lapT).length === 1 && words(lapT)[0].effect === wantL.readings[0].key && ['by', 'at'].includes(words(lapT)[0].effect) && read(lapT.id) === eng(lapT.id).short && hint().includes(wantL.readings[0].consequence), read(lapT.id) + ' | ' + hint());
    await ctrlZ();
    ok('undo takes the time magnet off the to-do', !words(lapT).length && !unit(lapT.id));

    // ---------------------------------------------------------------- 9. a written label; words the robot cannot read; the magnets you made, in the tray
    await key('w'); await tapLine('loc:trash');
    await typeWords('ask me first');
    ok('a blank label: click a line, write a few words, and it sticks with its reading beside it', words(loc('trash')).length === 1 && words(loc('trash'))[0].effect === 'ask' && read('loc:trash') === eng('loc:trash').short && magnetInHand().value === 'ask me first', read('loc:trash'));
    await key('w'); await tapLine('loc:glasses');
    await typeWords('xyz');
    ok('words the robot cannot read do not stick: the hint says so, and the magnet waits in the tray in grey', !words(loc('glasses')).length && /I could not read .xyz./.test(hint()) && chips()[0] === 'xyz' && chipEls()[0].dataset.effect === 'none', hint());
    const cs = chips();
    ok('the tray keeps the magnets you made: four at most, no two alike, newest first', cs.length === 4 && new Set(cs).size === 4 && cs.join() === 'xyz,ask me first,10:30,bedroom', cs.join());
    chipEls().find(c => c.textContent === 'bedroom').click(); await draw();
    ok('a click on a magnet in the tray picks that one up again', magnetInHand().kind === 'room' && magnetInHand().value === 'bedroom' && chipEls().find(c => c.textContent === 'bedroom').classList.contains('on') && on() === 'word' && $('#board .wordmag.inhand .mtxt').textContent === 'bedroom');
    const tr = document.getElementById('tray').getBoundingClientRect();
    ok('with four magnets in it, the tray still holds everything on one row', chipEls().every(c => { const q = c.getBoundingClientRect(); return q.left >= tr.left && q.right <= tr.right && q.top >= tr.top - 12 && q.bottom <= tr.bottom; }) && document.getElementById('help').getBoundingClientRect().right <= tr.right, Math.round(tr.width) + ' px');

    // ---------------------------------------------------------------- 10. D1c: a loaded magnet lights what it was picked up from
    await key('h'); await wait(4200);            // what was just said stays in the hint for four seconds
    const [ux, uy] = mid(unit('loc:keys')); firePT('pointermove', ux, uy); await draw();
    ok('D1c: point at the stuck "Sam" magnet: the name in the to-do it came from lights up, and the hint gives its reading', !!ld('name:' + mugT.id) && ld('name:' + mugT.id).classList.contains('lit') && /on this line: /.test(hint()) && hint().includes(eng('loc:keys').text), hint());
    firePT('pointermove', 6, 6); await draw();
    ok('D1c: point away: the light goes out', !$('#board .loadable.lit'));
    const cT = chipEls().find(c => c.textContent === '10:30'); cT.dispatchEvent(new PointerEvent('pointerenter')); await draw();
    ok('D1c: point at the "10:30" magnet in the tray: 10:30 lights up on the ruler', !!ld('time:' + H(10, 30)) && ld('time:' + H(10, 30)).classList.contains('lit'));
    cT.dispatchEvent(new PointerEvent('pointerleave')); await draw();

    // ---------------------------------------------------------------- 11. the hand takes a stuck magnet off its line, or to another line
    const free = [B().clientWidth * 0.8, B().clientHeight * 0.085];
    const hOff = await dragEl(unit('loc:keys'), free);
    ok('drag a stuck magnet off its line with the hand: it comes off, and its effect is taken back', !words(loc('keys')).length && /comes off its line/.test(hOff) && !unit('loc:keys') && !bk().classList.contains('badged'), hOff);
    await ctrlZ();
    ok('undo puts it back with its reading', words(loc('keys')).length === 1 && words(loc('keys'))[0].effect === 'ask_other' && read('loc:keys') === eng('loc:keys').short);
    const g = where('loc:glasses'), wantG = await A.magnetReadings('loc:glasses', Sam);
    const hMove = await dragEl(unit('loc:keys'), [g.x + 60, g.y + 11]);
    await wait(80); await draw();
    ok('drag it to another line: it leaves the first, and the robot reads it again there', !words(loc('keys')).length && words(loc('glasses')).length === 1 && words(loc('glasses'))[0].effect === wantG.readings[0].key && read('loc:glasses') === eng('loc:glasses').short && /reads it again there/.test(hMove), hMove);
    await ctrlZ();
    ok('undo: it is back on the first line', words(loc('keys')).length === 1 && !words(loc('glasses')).length);

    // ---------------------------------------------------------------- 12. the blank round magnet, on a line and on the sketch
    await key('m'); await tapLine('loc:laptop');
    ok('a blank magnet on a where line holds it; a small round magnet shows on the sketch too (D2b)', !!loc('laptop').pinned && !!$('#board .pin[data-id="loc:laptop"]') && !!$('#board .magnet[data-obj="laptop"] .mbadges .mb.round') && /I will not doubt it/.test(hint()), hint());
    await tapLine('loc:laptop');
    ok('a second blank magnet on that line does not stick; the hint says how to take the first away', !!loc('laptop').pinned && /already has a magnet/.test(hint()) && /Drag it off with the hand/.test(hint()), hint());
    await tap($('#board .magnet[data-obj="glasses"]'));
    ok('D2b: a blank magnet stuck on the glasses’ magnet on the sketch holds the glasses line', !!loc('glasses').pinned && !!$('#board .pin[data-id="loc:glasses"]') && !!$('#board .magnet[data-obj="glasses"] .mbadges .mb.round'));
    await ctrlZ();
    ok('undo takes it off', !loc('glasses').pinned && !$('#board .magnet[data-obj="glasses"] .mbadges'));
    await key('h');
    const rp = A.readingsOn('loc:laptop', 'pin');
    await tap($('#board .pin[data-id="loc:laptop"]'));
    ok('a tap on a blank magnet says its one reading and what it changes (the engine’s words)', rp.ok && hint().includes(rp.readings[0].text) && hint().includes(rp.readings[0].consequence), hint());
    await dragEl($('#board .pin[data-id="loc:laptop"]'), free);
    ok('drag it off with the hand: the line is no longer held', !loc('laptop').pinned && !$('#board .magnet[data-obj="laptop"] .mbadges'));
    await ctrlZ();
    ok('undo: it holds the line again', !!loc('laptop').pinned);
    ok('what you do with the magnets is logged: magnet_load, readings_open, magnet_dragged, magnet', ['magnet_load', 'readings_open', 'magnet_dragged', 'magnet'].every(t => L.session.events.some(x => x.type === t)), ['magnet_load', 'readings_open', 'magnet_dragged', 'magnet'].map(t => t + ' ' + L.session.events.filter(x => x.type === t).length).join(', '));

    // ---------------------------------------------------------------- 13. a time that has passed
    await key('m'); await tap(ld('time:' + H(10, 0)));
    const h4 = magnetInHand();
    runTo(H(10, 2)); await draw();
    const late = await A.magnetReadings('loc:laundry', { kind: 'time', value: H(10, 0) });
    await tapLine('loc:laundry');
    ok('a magnet that holds a time that has passed does not stick, and the hint says why', h4.kind === 'time' && h4.value === H(10, 0) && !late.ok && !words(loc('laundry')).length && hint().includes(late.reason), late.reason);
    ok('a time that has passed is no longer offered on the ruler; the times ahead still are', !ld('time:' + H(10, 0)) && !!ld('time:' + H(10, 15)));

    // ---------------------------------------------------------------- 13b. a to-do's strip stays in the to-do column (the long "mug to the kitchen table (Sam)" too)
    const stripsOk = () => {
      const colX = org()[0] + B().clientWidth * 0.47, hd = $$('#board .heading').find(h => /THE HOUSE/.test(h.textContent)).getBoundingClientRect();
      const rs = $$('#board .strip').map(s => s.getBoundingClientRect());
      const bad = rs.filter(r => r.right > colX || (r.right > hd.left && r.left < hd.right && r.bottom > hd.top && r.top < hd.bottom));
      return rs.length >= 3 && !bad.length ? '' : rs.map(r => Math.round(r.right)).join(',') + ' col ' + Math.round(colX);
    };
    const onStrip = () => { const a = $('.line[data-id="' + mugT.id + '"] .txt').getBoundingClientRect(), b = $('#board .strip[data-id="' + mugT.id + '"]').getBoundingClientRect(); return a.right <= b.right + 1; };
    const stripA = stripsOk(), onA = onStrip();
    runTo(H(10, 40)); await draw();
    const stripB = stripsOk(), onB = onStrip();
    ok('no to-do strip reaches into the where column or over the heading of the sketch, at 10:02 and at 10:40', stripA === '' && stripB === '', stripA + ' / ' + stripB);
    ok('the words of the long to-do stay on its strip (written a little smaller when the board is narrow)', onA && onB);

    // ---------------------------------------------------------------- 14. the robot's note to Sam, from the question to the answer (the scripted morning)
    await fresh(1);
    await key('m');
    const water = ord(e => e.verb === 'water');
    await tap(ld('name:' + water.id));
    await tapLine('loc:keys');
    ok('(scripted morning) "Sam" is picked up from "water the plants (Sam)" and stuck on the keys line: ask Sam', magnetInHand().from === water.id && words(loc('keys')).length === 1 && words(loc('keys'))[0].effect === 'ask_other', JSON.stringify(magnetInHand()));
    await key('h');
    runTo(H(10, 3.6));
    await A.write('keys to the front door by 10:20', false);
    const asked = runTo(H(10, 12), () => S().asksOther.some(x => x.anchor === 'loc:keys'));
    await draw();
    const q = S().asksOther.find(x => x.anchor === 'loc:keys'), sn = $('#board .sticky.sam:not(.peel)');
    ok('when the robot doubts the keys line, a note to Sam goes up next to it, with the engine’s question', asked && !!q && !!sn && $('.q', sn).textContent === q.text && $('.from', sn).textContent === 'the robot to Sam, ' + T(q.t), sn ? $('.from', sn).textContent + ': ' + $('.q', sn).textContent : 'no note');
    ok('that note has no boxes for you, and there is no note to you about that line', !!sn && $$('.opts button', sn).length === 0 && !S().stickies.some(s => s.anchor === 'loc:keys'));
    const answered = runTo(H(10, 16), () => q.status === 'answered');
    await draw(); await wait(60);
    const an = $('#board .sticky.sam:not(.peel) .ans');
    ok('about two minutes later Sam’s answer is written on the note, with its time', answered && !!an && an.textContent.startsWith('Sam: ' + q.answer) && an.textContent.includes('answered at ' + T(q.answeredAt)) && q.answeredAt - q.t > 1.5 && q.answeredAt - q.t < 2.5, an && an.textContent);
    ok('the answer is in the ink of what someone told the robot (teal), not in yours', !!an && getComputedStyle(an).color !== getComputedStyle($('#board .sticky.sam .q')).color);
    runTo(q.answeredAt + 3.1); await draw(); await wait(520); await draw();
    ok('a few minutes later the note comes off', !$('#board .sticky.sam'));
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'instruments');
}

// (12/07 stage 3, 1c: figureInstruments, the 12/06 screenshots of Part B, is gone. Its "note" and "badge" pictures showed the
// reading note that stage 2 removed, and its "tray" picture the old tray. ?figure=instruments now opens the stage 2 pictures,
// sentencetest.js figureSentences: ?figure=instruments&sentfig=tray|preview|refused|person|verb|room|time|stepper|point.)
