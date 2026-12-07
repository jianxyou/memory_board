// 12/07 (deepen_1207/SPEC.md, Part M, stage 2): the tests of the sentence magnet, in headless Chrome. Each check writes one
// PASS or FAIL line into <pre id="selftest">, as in selftest.js.
//   ?features=instruments&cond=B|C&morning=0&offline=1&nobrief=1   the magnets of Part B (12/06), checked again the 12/07 way
//   ?features=sentences&cond=B|C&morning=0&offline=1&nobrief=1     the new behaviour of Part M: the drag from the tray, the
//        preview and its leaving no trace, refusals, the pickers, the tray, attribution, the keyboard, the layout
//        (&study=1: the same under the study flag; &look=classic: the old look)
// The checks of 12/06 that were changed on purpose are named in deepen_1207/CHANGELOG_system.md (## Stage 2).
import { where, magnetInHand, wordChipTexts, trayFaces, setTool, planText } from './board.js';

const B = () => document.getElementById('board');
const wait = ms => new Promise(r => setTimeout(r, ms));
const line = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
const result = (out, name) => { const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res); document.title = name + ' ' + (out.every(x => x.startsWith('PASS')) ? 'ok' : 'FAILED'); };
// a pointer event at a point of the board (board px); pointerup goes to the window, as a real release does
const firePT = (type, x, y, o = {}, target) => {
  const r = B().getBoundingClientRect(), bx = B().clientLeft, by = B().clientTop;
  const ev = new PointerEvent(type, { bubbles: true, clientX: r.left + bx + x, clientY: r.top + by + y, pointerId: o.id || 7, isPrimary: true, button: 0, pointerType: o.type || 'mouse', pressure: 0.5 });
  (target || (type === 'pointerup' ? window : document.elementFromPoint(r.left + bx + x, r.top + by + y)) || B()).dispatchEvent(ev);
};
// the same at a point of the window (the tray is outside the board)
const fireC = (type, cx, cy, target) => {
  const ev = new PointerEvent(type, { bubbles: true, clientX: cx, clientY: cy, pointerId: 5, isPrimary: true, button: 0, pointerType: 'mouse', pressure: 0.5 });
  (target || (type === 'pointerup' ? window : document.elementFromPoint(cx, cy)) || document.body).dispatchEvent(ev);
};

// the tools shared by both suites (and, since stage 3, by malleabletest.js)
export { firePT, fireC, wait, result };
export function kit(S) {
  const A = window.__actions, mb = window.__mb;
  const find = f => S().mem.entries.find(f), loc = o => find(e => e.kind === 'loc' && e.obj === o && !e.erased), ord = f => find(e => e.kind === 'order' && !e.erased && f(e));
  const draw = async () => { mb.draw(); await wait(40); mb.draw(); await wait(20); };
  const runTo = (t, f) => { while (S().w.t < t) { mb.advance(0.05); if (f && f()) return true; } return f ? !!f() : true; };
  const hint = () => document.getElementById('hint').textContent;
  const key = async (k, o = {}) => { document.body.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, o))); await draw(); };
  const ctrlZ = async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); await draw(); };
  const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const org = () => { const r = B().getBoundingClientRect(); return [r.left + B().clientLeft, r.top + B().clientTop]; };
  const mid = el => { const r = el.getBoundingClientRect(), [ox, oy] = org(); return [r.left + r.width / 2 - ox, r.top + r.height / 2 - oy]; };
  const ctr = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const onTop = el => { const [x, y] = mid(el), [ox, oy] = org(), t = document.elementFromPoint(ox + x, oy + y); return !!t && (t === el || el.contains(t)); };
  const tapAt = async (x, y) => { firePT('pointerdown', x, y); firePT('pointerup', x, y); await wait(70); await draw(); };
  const tap = el => tapAt(...mid(el));
  const linePt = id => { const R = where(id); return [R.x + 26, R.y + 11]; };
  const tapLine = id => tapAt(...linePt(id));
  const pointAt = async (x, y) => { firePT('pointermove', x, y); await draw(); };
  const away = () => pointAt(B().clientWidth * 0.46, 4);
  // a press on an element of the board, a move to a point, a release; returns the hint just before letting go
  const dragEl = async (el, to) => { const a = mid(el); firePT('pointerdown', a[0], a[1]); for (const p of line(a, to, 8).slice(1)) firePT('pointermove', p[0], p[1]); await draw(); const h = hint(); firePT('pointerup', to[0], to[1]); await wait(110); await draw(); return h; };
  const ld = k => $('#board .loadable[data-key="' + k + '"]');
  const units = id => $$('#board .wordmags[data-id="' + id + '"] .munit:not(.pv)');
  const unit = (id, i = 0) => $('#board .wordmags[data-id="' + id + '"] .munit[data-i="' + i + '"]');
  const pvUnit = id => $('#board .wordmags[data-id="' + id + '"] .munit.pv');
  const faceText = el => el ? el.textContent.replace(/▾/g, '').replace(/\s+/g, ' ').trim() : '';
  const eng = (id, i = 0) => A.magnetsOn(id).find(m => String(m.index) === String(i)) || {};
  const words = e => (e && e.words) || [];
  const tiles = () => $$('#magtiles .mtile'), tile = (src, i) => $('#magtiles .mtile.' + src + '[data-i="' + i + '"]');
  const madeTile = face => tiles().find(t => t.classList.contains('made') && faceText(t) === face);
  const starter = face => tiles().find(t => t.classList.contains('starter') && faceText(t) === face);
  // a click on a part of a tray tile (its value, its caret, or the tile): press there, let go at once
  const clickTile = async (t, part = null) => { const el = part ? $(part, t) : t, r = el.getBoundingClientRect(), p = part ? ctr(el) : [r.left + 9, r.top + r.height / 2];
    fireC('pointerdown', p[0], p[1], el); fireC('pointerup', p[0], p[1]); await wait(60); await draw(); };
  // a drag of a tray tile to a point of the board; what the board shows just before letting go is returned
  const dragTile = async (t, to, { hold = false, steps = 10 } = {}) => {
    const r = t.getBoundingClientRect(), a = [r.left + 9, r.top + r.height / 2], [ox, oy] = org(), b = [ox + to[0], oy + to[1]];
    fireC('pointerdown', a[0], a[1], t);
    for (const p of line(a, b, steps).slice(1)) fireC('pointermove', p[0], p[1]);
    await draw();
    const seen = { hint: hint(), ghost: $('.dragmag.fixed'), ghostFace: faceText($('.dragmag.fixed')), lifting: t.classList.contains('lifting') };
    if (!hold) { fireC('pointerup', b[0], b[1]); await wait(90); await draw(); }
    return seen;
  };
  const evs = (type, f = () => true) => window.__llm.session.events.filter(x => x.type === type && f(x));
  const pick = () => $('.mpick');
  const pickBtns = () => $$('.mpick button');
  const pickBtn = re => pickBtns().find(b => re.test(faceText(b)));
  const choose = async b => { if (b) b.click(); await wait(70); await draw(); };
  // (Stage E) "ask Sam" is no longer a starter: its tile is the one made or accepted (the starter with ?starters=3). When the
  // tray does not have it, it is made the shortest way (decision 3): tap "me" on "ask me first" in the tray, pick "Sam"
  const samTile = () => starter('ask Sam') || madeTile('ask Sam');
  const ensureSam = async () => { if (!samTile()) { await clickTile(starter('ask me first'), '.val'); await choose(pickBtn(/^Sam$/)); } return samTile(); };
  const typeWords = async w => { const inp = $('.writebox input'); if (!inp) return false; inp.value = w; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(140); await draw(); return true; };
  // the state the robot works from, without what is worked out again on each frame (no preview may change it)
  const hash = () => { const s = S(); return JSON.stringify([s.mem.entries, s.w, s.stickies, s.asksOther, (s.undo || []).length, s.counts, s.acts || null,
    Object.fromEntries(Object.entries(s.agent || {}).filter(([k]) => !/cache|fc|plan|memo/i.test(k)).map(([k, v]) => [k, v instanceof Set ? [...v] : v]))]); };
  const box = el => el.getBoundingClientRect();
  const overlap = (a, b, m = 0) => a.left < b.right - m && b.left < a.right - m && a.top < b.bottom - m && b.top < a.bottom - m;
  return { A, mb, find, loc, ord, draw, runTo, hint, key, ctrlZ, $, $$, org, mid, ctr, onTop, tapAt, tap, linePt, tapLine, pointAt, away, dragEl, ld, units, unit, pvUnit, faceText, eng, words,
           tiles, tile, madeTile, starter, clickTile, dragTile, evs, pick, pickBtns, pickBtn, choose, typeWords, hash, box, overlap, samTile, ensureSam };
}

// ================================================================== the magnets of Part B (12/06), checked the 12/07 way
export async function featuresInstruments(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const K = kit(S), { A, mb, loc, ord, draw, runTo, hint, key, ctrlZ, $, $$, org, mid, onTop, tap, tapLine, dragEl, ld, unit, units, faceText, eng, words, tiles, madeTile, starter, clickTile, pick, pickBtns, pickBtn, choose, typeWords, evs, ensureSam } = K;
  const M = await import('./memory.js'), L = await import('./llm.js'), Wd = await import('./world.js');
  const cond = S().cond, T = Wd.fmt, H = (h, m) => h * 60 + m;
  const fresh = async m => { mb.fresh(cond, m); L.session.id = ''; await wait(80); await draw(); };
  // the tool lit in the tray (12/07: the magnets are tiles, not tool buttons: "magnets" when the magnet slot is lit)
  const on = () => $$('#tray .tool.on').map(b => b.dataset.tool).join() || ($('#magslot').classList.contains('on') ? 'magnets' : '');
  const bk = o => $('#board .magnet[data-obj="' + o + '"]');
  const enterS = async () => { const si = $('.slip input'); if (si) si.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(120); await draw(); };      // Enter on the paper slip (stage 3)
  window.__llm = L;
  L.session.id = '';
  try {
    // ---------------------------------------------------------------- 1. B3: the tray holds four tools; the magnets are sentences
    const four = $$('#tray > .tool, #tray > .slot');
    ok('the tray holds four tools: hand, one marker, eraser, magnets', four.length === 4 && four[0].dataset.tool === 'hand' && four[1].id === 'markerslot' && four[2].dataset.tool === 'eraser' && four[3].id === 'magslot', four.map(x => x.dataset.tool || x.id).join(' '));
    // (12/07, changed on purpose: the slot held a blank round magnet and a blank label; it holds sentence magnets and the label)
    // (Stage E, changed on purpose: two starters, "keep" and "ask me first"; "ask Sam" joins the tray by use)
    ok('one marker with two ends; the magnets: "keep", "ask me first" and the "write a rule…" label', $$('#markerslot .tool.end').map(b => b.dataset.tool).join() === 'blue,red' &&
       JSON.stringify(trayFaces()) === JSON.stringify(['keep', 'ask me first', 'write a rule…']) && tiles().map(faceText).join('|') === 'keep|ask me first|write a rule…', tiles().map(faceText).join('|'));
    await key('b'); const kb = on() + '|' + $('#markerslot').classList.contains('on') + '|' + B().dataset.tool;
    await key('r'); const kr = on() + '|' + $('#markerslot').classList.contains('on') + '|' + /urgent/.test(hint());
    await key('m'); const km = JSON.stringify(magnetInHand()) + '|' + $('#magslot').classList.contains('on') + '|' + !!$('#magtiles .mtile.starter.on[data-i="0"]');
    await key('w'); const kw = JSON.stringify(magnetInHand()) + '|' + $('#magslot').classList.contains('on') + '|' + !!$('#magtiles .mtile.label.on');
    ok('keys B and R: the marker’s blue and red ends; M takes "keep", W the "write a rule…" label (each lit in the tray)', kb === 'blue|true|blue' && kr === 'red|true|true' && km === '{"verb":"keep","value":null}|true|true' && kw === '{"kind":"label"}|true|true', [kb, kr, km, kw].join('  '));
    const hs = [];
    for (const k of ['m', 'w']) { await key(k); hs.push(hint()); }
    ok('the hints say what to do in plain words (no "card", no long dash): "keep" previews on a line; the label can take a name, a room or a time', /Point at a line to see what the robot would do/.test(hs[0]) && /dotted line/.test(hs[1]) && hs.every(h => !/card|—/i.test(h)), hs.join(' | '));
    const help = document.getElementById('helpcard').textContent;
    ok('the help sheet follows: one marker with two ends; each magnet is a short sentence', /one marker with two ends, blue and red/.test(help) && /short sentence/.test(help) && /dotted word/.test(help) && !/word magnets/.test(help));

    // ---------------------------------------------------------------- 2. B4: what a magnet can take has a dotted line under it
    await key('h');
    ok('with the hand, nothing is marked as something to pick up', $$('#board .loadable').length === 0);
    await key('w');
    const mugT = ord(e => e.obj === 'mug'), lapT = ord(e => e.obj === 'laptop'), dryT = ord(e => e.obj === 'laundry');
    let lds = $$('#board .loadable'), kinds = k => lds.filter(x => x.dataset.kind === k);
    const dotted = lds.every(x => { const cs = getComputedStyle(x); return cs.borderBottomStyle === 'dotted' && parseFloat(cs.borderBottomWidth) >= 1.5 && !/, 0\)$/.test(cs.borderBottomColor); });
    ok('with the label in hand, the name in a line, the rooms on the sketch and the times ahead on the ruler have the same dotted line', kinds('person').length === 1 && kinds('person')[0].dataset.from === mugT.id && kinds('room').length >= 5 && kinds('time').length >= 3 && kinds('time').every(x => +x.dataset.value > S().w.t) && dotted, lds.map(x => x.dataset.key).join(' '));
    const nameL = ld('name:' + mugT.id), nr = nameL.getBoundingClientRect(), lr = $('.line[data-id="' + mugT.id + '"]').getBoundingClientRect();
    ok('the dotted line sits under the name where it is written in the to-do, and it takes the touch', onTop(nameL) && nr.width > 14 && nr.width < 64 && nr.left > lr.left + 80 && nr.right <= lr.right + 2 && nr.top >= lr.top - 8 && nr.bottom <= lr.bottom + 4, [nr.left, nr.top, nr.right, nr.bottom].map(Math.round).join(',') + ' in ' + [lr.left, lr.top, lr.right, lr.bottom].map(Math.round).join(','));
    await key('m'); lds = $$('#board .loadable');
    // (12/07, new: a sentence takes only a value of its own kind; "keep" takes a time: "keep until 10:30")
    ok('with "keep" in hand only the times ahead are offered (it can become "keep until …")', kinds('time').length >= 3 && !kinds('person').length && !kinds('room').length, lds.map(x => x.dataset.kind).join(' '));

    // ---------------------------------------------------------------- 3. B4: the label takes a name: "ask Sam" (grounding)
    // (12/07 stage 3, changed on purpose (decision 2): with the label taken, the paper slip is open, and a touch on the name
    // writes "ask Sam" onto it; Enter makes the magnet, in hand, as the touch did before)
    await key('w'); await tap(ld('name:' + mugT.id));
    const slip1 = $('.slip input') ? $('.slip input').value : null;
    await enterS();
    const h1 = magnetInHand(), inh = $('#board .wordmag.inhand');
    ok('touch the name: the slip says "ask Sam"; Enter: the magnet in hand says "ask Sam" (Sam, from that line)', slip1 === 'ask Sam' && !!h1 && h1.verb === 'ask' && h1.value === 'Sam' && h1.from === mugT.id && on() === 'magnets', slip1 + ' ' + JSON.stringify(h1) + ' ' + on());
    // (Stage E, changed on purpose: "ask Sam" was a starter, lit where it was; now it is a new magnet at the end of the tray, lit there)
    ok('the magnet shows what it says: in hand (the name dotted), in the hint, and lit in the tray, where it joined at the end', !!inh && faceText(inh) === 'ask Sam' && $('.val', inh).textContent === 'Sam' && /^"ask Sam" is in your hand/.test(hint()) &&
       !!madeTile('ask Sam') && madeTile('ask Sam').classList.contains('on') && wordChipTexts()[wordChipTexts().length - 1] === 'ask Sam' && wordChipTexts().filter(x => x === 'ask Sam').length === 1, hint().slice(0, 80) + ' | tray ' + trayFaces().join(', '));
    ok('D1c: the name it was picked up from is lit while the magnet is in hand', ld('name:' + mugT.id).classList.contains('lit'));

    // ---------------------------------------------------------------- 4. on a where line: the magnet keeps its sentence; the hint says what the robot will do
    const d0 = M.doubtAt(loc('keys')), y0mug = where('loc:mug').y;
    const want = A.previewSentence('loc:keys', { verb: 'ask', value: 'Sam' });
    await tapLine('loc:keys');
    const w1 = words(loc('keys'))[0], e1 = eng('loc:keys');
    ok('click the keys line: "ask Sam" is on it (the engine’s reading: ask Sam), and the name it came from is kept', words(loc('keys')).length === 1 && w1.effect === 'ask_other' && want.ok && want.key === 'ask_other' && w1.verb === 'ask' && w1.value === 'Sam' && w1.content.from === mugT.id, w1 && w1.effect);
    const u1 = unit('loc:keys');
    // (12/07, changed on purpose: the robot's short reading beside the magnet is gone; the magnet is its sentence, and the reading is in the hint and the list under its verb)
    ok('on the line the magnet is its sentence, with its sign; the name has a dotted line and the verb a ▾', !!u1 && faceText(u1) === 'ask Sam' && !!$('.wordmag[data-effect="ask_other"] .wsign svg', u1) && $('.val', u1).tabIndex === 0 && !!$('.caret', u1), faceText(u1));
    // (12/07 stage 3, changed on purpose (U3): the line after sticking says only where it went; what the robot will do was in the
    // preview beside the line, and is in the hint when you point at the magnet, in one plain sentence)
    const say1 = A.magnetSay('loc:keys', 0).say;
    ok('the hint says where it went, in plain words; the robot’s one sentence for it is short and in its own voice', hint() === '"ask Sam" is on the keys\' line. Ctrl+Z takes it back.' && !!e1.text &&
       /^If the keys are not where this line says, I ask Sam, not you\.$/.test(say1), hint() + ' | ' + say1);
    ok('the row under the keys line pushes the next where line down, and does not touch it', where('loc:mug').y > y0mug + 8 && u1.getBoundingClientRect().bottom <= $('.line[data-id="loc:mug"]').getBoundingClientRect().top + 3, Math.round(y0mug) + ' -> ' + Math.round(where('loc:mug').y));
    ok('D2b: the keys magnet on the sketch carries a small label magnet with the same sign', bk('keys').classList.contains('badged') && !!$('.mbadges .mb.lab[data-effect="ask_other"] svg', bk('keys')));
    ok('the magnet is still in hand after sticking: a thing you keep and use again', magnetInHand().value === 'Sam' && !!$('#board .wordmag.inhand'));

    // ---------------------------------------------------------------- 5. the ▾: the other sentences, each with what the robot would then do (M2)
    // (12/07, changed on purpose: the paper note with tick boxes is replaced by the list under the verb)
    await tap($('.caret', unit('loc:keys')));
    const os = A.otherSentences('loc:keys', 0), bs = pickBtns();
    ok('a tap on the ▾ opens the list of other sentences for this line, the one it says now first', !!pick() && bs.length === os.list.length && bs.length >= 4 && bs[0].classList.contains('on') && faceText($('.mpface', bs[0])) === 'ask Sam' &&
       os.list.map(x => x.face).includes('Sam moves it often') && os.list.map(x => x.face).includes('keep'), os.list.map(x => x.face).join(' | '));
    ok('each sentence has the engine’s consequence line', bs.every((b, k) => $('.mpcons', b).textContent.endsWith(os.list[k].consequence || os.list[k].text) && (os.list[k].consequence || os.list[k].text).length > 10), bs.map(b => $('.mpcons', b).textContent).slice(0, 3).join(' | '));
    const pr = pick().getBoundingClientRect(), cr = $('.wordmag', unit('loc:keys')).getBoundingClientRect();
    ok('the list sits under the magnet, from its left end, inside the window', pr.left >= 0 && pr.right <= innerWidth && pr.top >= 0 && pr.bottom <= innerHeight && Math.min(Math.abs(pr.top - cr.bottom - 6), Math.abs(pr.bottom - cr.top + 6)) < 3 && Math.abs(pr.left - cr.left + 6) < 3, [pr.left, pr.top, pr.right, pr.bottom].map(Math.round).join(',') + ' magnet ' + [cr.left, cr.top, cr.right, cr.bottom].map(Math.round).join(','));
    const mid0 = words(loc('keys'))[0].mid;
    await choose(pickBtn(/^Sam moves it often/));
    const half = M.doubtAt(loc('keys'));
    ok('choose "Sam moves it often": the magnet says it, and the robot doubts the line sooner', words(loc('keys'))[0].effect === 'moves_often' && words(loc('keys'))[0].mid === mid0 && faceText(unit('loc:keys')) === 'Sam moves it often' && half < d0 - 1 && !pick(), T(d0) + ' -> ' + T(half));
    // (stage 3, changed on purpose: the hint names the new sentence only; what it does was written beside it in the list)
    ok('the hint says the new sentence; it is logged (magnet_changed, via the list)', hint() === 'The magnet now says "Sam moves it often". Ctrl+Z takes it back.' && evs('magnet_changed', x => x.face === 'Sam moves it often' && x.via === 'verb').length === 1, hint());
    ok('the small magnet on the sketch follows', !!$('.mbadges .mb.lab[data-effect="moves_often"]', bk('keys')));
    await ctrlZ();
    ok('one undo step: "ask Sam" again, on the line and in what the robot does', words(loc('keys'))[0].effect === 'ask_other' && Math.abs(M.doubtAt(loc('keys')) - d0) < 0.01 && faceText(unit('loc:keys')) === 'ask Sam');
    await tap($('.val', unit('loc:keys')));
    const pp = pickBtns().map(b => b.textContent);
    ok('a tap on the dotted name: who? me or Sam (Sam marked)', !!pick() && pp.join() === 'me,Sam' && pickBtn(/^Sam$/).classList.contains('on'), pp.join());
    await choose(pickBtn(/^me$/));
    ok('choose me: the magnet says "ask me first"; one undo step takes it back', words(loc('keys'))[0].effect === 'ask' && faceText(unit('loc:keys')) === 'ask me first');
    await ctrlZ();
    ok('undo: "ask Sam"', words(loc('keys'))[0].effect === 'ask_other');
    await ctrlZ();
    ok('undo again: the magnet is off the line; its row and the small magnet on the sketch go too', !words(loc('keys')).length && !unit('loc:keys') && !bk('keys').classList.contains('badged') && Math.abs(where('loc:mug').y - y0mug) < 1);

    // ---------------------------------------------------------------- 6. the same magnet twice; on a to-do it keeps its verb
    await tapLine('loc:keys');
    await tapLine('loc:keys');
    ok('the same magnet twice on one line: it does not stick, and the hint says why', words(loc('keys')).length === 1 && /This line already has "ask Sam"/.test(hint()), hint());
    await tapLine(dryT.id);
    const wdry = words(dryT)[0];
    // (12/07, changed on purpose (decision 6): on a to-do "ask Sam" stays "ask Sam"; it was read as "Sam does this one")
    ok('on a to-do the same magnet still says "ask Sam": the robot asks Sam before doing it; the plan keeps the to-do', !!wdry && wdry.effect === 'ask_other' && faceText(unit(dryT.id)) === 'ask Sam' && !!A.forecast(null, 75).tasks[dryT.id], wdry && wdry.effect);
    const sr = $('#board .strip[data-id="' + dryT.id + '"]').getBoundingClientRect(), ur = unit(dryT.id).getBoundingClientRect();
    ok('the to-do’s strip grows to hold the magnet', sr.bottom >= ur.bottom - 1 && sr.right >= ur.right - 1 && sr.left <= ur.left, Math.round(sr.height) + ' px high');
    await tap($('.caret', unit(dryT.id)));
    const r2 = A.otherSentences(dryT.id, 0), bDoes = pickBtn(/^Sam does it/);
    ok('its list has "Sam does it", with the engine’s consequence', !!bDoes && $('.mpcons', bDoes).textContent === r2.list.find(x => x.face === 'Sam does it').consequence, r2.list.map(x => x.face).join(' | '));
    await choose(bDoes);
    ok('choose "Sam does it": the robot leaves that to-do (its plan has it no longer)', words(dryT)[0].effect === 'other_does' && !A.forecast(null, 75).tasks[dryT.id] && faceText(unit(dryT.id)) === 'Sam does it');
    await ctrlZ();
    ok('undo: "ask Sam" again, and the plan has the to-do again', words(dryT)[0].effect === 'ask_other' && !!A.forecast(null, 75).tasks[dryT.id]);
    await ctrlZ();

    // ---------------------------------------------------------------- 7. the label takes a room; D2b: stuck on the thing's magnet on the sketch; the room picker
    await key('w');
    ok('the label taken from the tray holds no sentence yet', magnetInHand().kind === 'label' && !$('#board .wordmag.inhand'));
    const made0 = wordChipTexts().length;
    await tap(ld('room:bedroom'));
    const slip2 = $('.slip input') ? $('.slip input').value : null;
    await enterS();                              // (stage 3, changed on purpose: the touch writes onto the slip; Enter makes the magnet)
    const h2 = magnetInHand();
    ok('touch a room’s name on the sketch: the slip says "look in the bedroom first"; Enter: the magnet says it, and it joins the tray at the end', slip2 === 'look in the bedroom first' && h2.verb === 'look' && h2.value === 'bedroom' && h2.from === 'sketch' && faceText($('#board .wordmag.inhand')) === 'look in the bedroom first' &&
       wordChipTexts().length === made0 + 1 && wordChipTexts()[made0] === 'look in the bedroom first', JSON.stringify(h2) + ' ' + wordChipTexts().join());
    ok('D1c: the room it came from is lit on the sketch', ld('room:bedroom').classList.contains('lit') && !!$('#board .roomlit') && $('#board .roomlit').style.display !== 'none');
    await tap(bk('remote'));
    const wr = words(loc('remote'))[0];
    ok('D2b: stuck on the remote’s magnet on the sketch, it is on the remote’s where line', !!wr && wr.effect === 'look_first' && M.magValue(loc('remote'), 'look_first') === 'bedroom' && faceText(unit('loc:remote')) === 'look in the bedroom first', wr && wr.effect);
    ok('D2b: and the small magnet shows on the remote’s magnet on the sketch', !!$('.mbadges .mb.lab[data-effect="look_first"]', bk('remote')));
    await tap($('.val', unit('loc:remote')));
    ok('a tap on the dotted room: which room? the five rooms, and the sketch takes a tap', !!pick() && pickBtns().map(b => b.textContent).join() === 'kitchen,living room,bedroom,laundry,entrance' && B().classList.contains('pick-room'), pickBtns().map(b => b.textContent).join());
    const P = (await import('./board.js')).planRect(), Wm = await import('./world.js'), KR = Wm.ROOMS.kitchen;
    const kx = P[0] + (KR.x + KR.w / 2) / 100 * P[2], ky = P[1] + (KR.y + KR.h / 2) / 70 * P[3];
    await K.tapAt(kx, ky);
    ok('tap the kitchen on the sketch: the magnet says "look in the kitchen first" (logged, via the sketch)', M.magValue(loc('remote'), 'look_first') === 'kitchen' && faceText(unit('loc:remote')) === 'look in the kitchen first' && !pick() && evs('magnet_changed', x => x.via === 'sketch').length === 1, faceText(unit('loc:remote')));
    await ctrlZ();
    ok('one undo step: the bedroom again', M.magValue(loc('remote'), 'look_first') === 'bedroom');

    // ---------------------------------------------------------------- 8. "keep" takes a time on the ruler; the time picker
    await key('m');
    await tap(ld('time:' + H(10, 30)));
    const h3 = magnetInHand();
    ok('touch a time on the ruler with "keep" in hand: "keep until 10:30", at the end of the tray', h3.verb === 'keep' && h3.value === H(10, 30) && h3.from === 'ruler' && faceText($('#board .wordmag.inhand')) === 'keep until 10:30' && wordChipTexts()[wordChipTexts().length - 1] === 'keep until 10:30', JSON.stringify(h3) + ' ' + wordChipTexts().join());
    await tapLine('loc:mug');
    ok('on a where line it says: I trust this line until 10:30', words(loc('mug')).length === 1 && words(loc('mug'))[0].effect === 'hold_until' && /until 10:30/.test(eng('loc:mug').text) && /^"keep until 10:30" is on the mug's line\./.test(hint()) &&
       /^I trust this line (again )?until 10:30\./.test(A.magnetSay('loc:mug', 0).say), eng('loc:mug').text + ' | ' + A.magnetSay('loc:mug', 0).say);
    await tapLine(lapT.id);
    ok('on a to-do it does not stick: the hint says where it works', !words(lapT).length && hint() === '"keep until 10:30" works only on a where line: it trusts where a thing is until then.', hint());
    await tap($('.val', unit('loc:mug')));
    const stp = () => pick() && $('.mptime', pick()).textContent;
    ok('a tap on the dotted time: a stepper at 10:30, with what the robot would then do', !!pick() && stp() === '10:30' && $('.mpcons', pick()).textContent.length > 10 && B().classList.contains('pick-time'), stp());
    await choose(pickBtns().find(b => b.textContent === '+'));
    const pc = A.previewChange('loc:mug', 0, { verb: 'keep', value: H(10, 35) });
    ok('+ moves it 5 minutes; the line under it says what the robot would then do (nothing changes yet)', stp() === '10:35' && $('.mpcons', pick()).textContent === (pc.consequence || pc.text) && M.magValue(loc('mug'), 'hold_until') === H(10, 30), $('.mpcons', pick()).textContent);
    await choose(pickBtns().find(b => b.textContent === 'OK'));
    ok('OK: the magnet says "keep until 10:35" (logged, via the stepper)', M.magValue(loc('mug'), 'hold_until') === H(10, 35) && faceText(unit('loc:mug')) === 'keep until 10:35' && evs('magnet_changed', x => x.via === 'stepper').length === 1);
    await ctrlZ();
    await tap($('.val', unit('loc:mug')));
    const ry = (await import('./board.js')).boardTimeY(H(10, 45));
    await K.tapAt(B().clientWidth * 0.03, ry);
    ok('or tap a time on the ruler while the picker is open: "keep until 10:45" (logged, via the ruler); one undo step', M.magValue(loc('mug'), 'hold_until') === H(10, 45) && !pick() && evs('magnet_changed', x => x.via === 'ruler').length === 1, faceText(unit('loc:mug')));
    await ctrlZ();
    ok('undo: 10:30 again', M.magValue(loc('mug'), 'hold_until') === H(10, 30));

    // ---------------------------------------------------------------- 9. write a rule…: words become a sentence magnet; words the robot cannot read
    await key('w'); await tapLine('loc:trash');
    await typeWords('ask me first');
    ok('the label: click a line, write a few words: the sentence sticks, and it is in hand', words(loc('trash')).length === 1 && words(loc('trash'))[0].effect === 'ask' && faceText(unit('loc:trash')) === 'ask me first' && magnetInHand().verb === 'ask' && magnetInHand().value === 'me');
    const madeN = wordChipTexts().length;
    await key('w'); await tapLine('loc:glasses');
    await typeWords('xyz');
    // (12/07, changed on purpose: words the robot cannot read made a grey magnet in the tray; now they make none, and the hint lists what a magnet can say)
    // (12/07 stage 3, changed on purpose (T1): the list of what a magnet can say is on the paper slip, which stays open; the hint points to it)
    ok('words the robot cannot read do not stick and make no magnet: the slip lists what a magnet can say', !words(loc('glasses')).length && /I could not read "xyz"/.test(hint()) && /The slip lists what a magnet can say/.test(hint()) &&
       $$('.slip .slipcan button').length >= 10 && /^I cannot do "xyz"\. A magnet can say:/.test(($('.slip .slipsay.no') || {}).textContent || '') && wordChipTexts().length === madeN, hint().slice(0, 90));
    await key('w'); await tapLine('loc:glasses');
    const cs0 = wordChipTexts();
    await typeWords('check at 10:40');
    const cs = wordChipTexts(), full = cs.length === cs0.length;      // a narrow tray (1280) is full: the new one takes the slot used longest ago
    ok('"check at 10:40": it sticks, and it joins the tray at the end (when the tray is full: in the slot used longest ago, and no other magnet moves)', words(loc('glasses'))[0].effect === 'check_at' &&
       (full ? cs.filter((x, i) => x !== cs0[i]).length === 1 && cs.includes('check at 10:40') : cs[cs.length - 1] === 'check at 10:40'), cs0.join(' | ') + ' -> ' + cs.join(' | '));
    ok('the tray keeps the magnets you made, each after the last one, no two alike', new Set(cs).size === cs.length && (full || (cs.indexOf('look in the bedroom first') < cs.indexOf('keep until 10:30') && cs.indexOf('keep until 10:30') < cs.indexOf('check at 10:40'))), cs.join(' | '));
    if (!madeTile('look in the bedroom first')) { await clickTile(starter('ask me first'), '.caret'); await choose(pickBtn(/^look in the bedroom first/)); }      // made again if its slot was taken (Stage E: from "ask me first")
    await clickTile(madeTile('look in the bedroom first'));
    ok('a click on a magnet in the tray picks that one up again', magnetInHand().verb === 'look' && magnetInHand().value === 'bedroom' && madeTile('look in the bedroom first').classList.contains('on') && on() === 'magnets' && faceText($('#board .wordmag.inhand')) === 'look in the bedroom first');
    const tr = document.getElementById('tray').getBoundingClientRect();
    ok('with the magnets made, the tray still holds everything on one row', tiles().every(c => { const q = c.getBoundingClientRect(); return q.left >= tr.left && q.right <= tr.right && q.top >= tr.top - 12 && q.bottom <= tr.bottom; }) && document.getElementById('help').getBoundingClientRect().right <= tr.right, Math.round(tr.width) + ' px');

    // ---------------------------------------------------------------- 10. D1c and M5: point at a stuck magnet: what it came from and what it affects light up
    await key('h'); await wait(4200);            // what was just said stays in the hint for four seconds
    const [ux, uy] = mid(unit('loc:keys')); firePT('pointermove', ux, uy); await draw();
    ok('D1c: point at the stuck "ask Sam": the name in the to-do it came from lights up, and the hint gives the robot’s plain sentence for it', ld('name:' + mugT.id) && ld('name:' + mugT.id).classList.contains('lit') && /^"ask Sam": /.test(hint()) && hint().includes(A.magnetSay('loc:keys', 0).say), hint());
    ok('M5: its line and the keys’ magnet on the sketch are lit too', $('.line[data-id="loc:keys"]').classList.contains('hl') && bk('keys').classList.contains('hl'));
    firePT('pointermove', 6, 6); await draw();
    ok('point away: the lights go out', !$('#board .loadable.lit') && !$('.line[data-id="loc:keys"]').classList.contains('hl'));
    const [mx, my] = mid(unit('loc:mug')); firePT('pointermove', mx, my); await draw();
    // (stage 3, changed on purpose: the ruler mark is the time first, then a few words)
    ok('M5: point at "keep until 10:30": the mug’s to-do lights up, and the ruler has a mark at 10:30', $('.line[data-id="' + mugT.id + '"]').classList.contains('hl') && $$('#board .rmark:not(.pv)').some(x => x.textContent === '10:30 · the mug line fades from here'), $$('#board .rmark').map(x => x.textContent).join(' | '));
    firePT('pointermove', 6, 6); await draw();
    ok('point away: the mark goes', !$('#board .rmark'));

    // ---------------------------------------------------------------- 11. the hand takes a stuck magnet off its line, or to another line
    const free = [B().clientWidth * 0.8, B().clientHeight * 0.085];
    const hOff = await dragEl(unit('loc:keys'), free);
    ok('drag a stuck magnet off its line with the hand: it comes off, and its effect is taken back', !words(loc('keys')).length && /comes off its line/.test(hOff) && !unit('loc:keys') && !bk('keys').classList.contains('badged'), hOff);
    await ctrlZ();
    ok('undo puts it back', words(loc('keys')).length === 1 && words(loc('keys'))[0].effect === 'ask_other');
    const g = where('loc:laptop');
    const hMove = await dragEl(unit('loc:keys'), [g.x + 60, g.y + 11]);
    await wait(80); await draw();
    ok('drag it to another line: it leaves the first and says the same there (it keeps its verb)', !words(loc('keys')).length && words(loc('laptop')).length === 1 && words(loc('laptop'))[0].effect === 'ask_other' && faceText(unit('loc:laptop')) === 'ask Sam' && /goes on this line/.test(hMove), hMove);
    await ctrlZ();
    ok('undo: it is back on the first line', words(loc('keys')).length === 1 && !words(loc('laptop')).length);

    // ---------------------------------------------------------------- 12. "keep", on a line and on the sketch
    await key('m'); await tapLine('loc:laptop');
    // (12/07, changed on purpose: the blank round magnet is now the "keep" sentence magnet in the row; the old look keeps the round one)
    ok('"keep" on a where line holds it: a "keep" magnet in its row, and a small round magnet on the sketch (D2b)', !!loc('laptop').pinned && faceText(unit('loc:laptop', 'pin')) === 'keep' && !!$('#board .magnet[data-obj="laptop"] .mbadges .mb.round') && /^"keep" is on the laptop's line\./.test(hint()), hint());
    await tapLine('loc:laptop');
    ok('a second "keep" on that line does not stick; the hint says how to take the first away', !!loc('laptop').pinned && /already has "keep"/.test(hint()) && /Drag it off with the hand/.test(hint()), hint());
    await tap(bk('glasses'));
    ok('D2b: "keep" stuck on the glasses’ magnet on the sketch holds the glasses line', !!loc('glasses').pinned && !!$('#board .magnet[data-obj="glasses"] .mbadges .mb.round'));
    await ctrlZ();
    ok('undo takes it off', !loc('glasses').pinned);
    await key('h');
    const rp = A.magnetSay('loc:laptop', 'pin');
    await tap(unit('loc:laptop', 'pin'));
    ok('a tap on "keep": the hint says what it means, and its list offers the other sentences ("keep until …" among them)', rp.ok && hint().startsWith('"keep": ' + rp.say) && /^I trust this line/.test(rp.say) && !!pick() && pickBtns().some(b => /^keep until/.test(faceText(b))), hint());
    await key('Escape');
    ok('Esc closes the list', !pick());
    await dragEl(unit('loc:laptop', 'pin'), free);
    ok('drag it off with the hand: the line is no longer held', !loc('laptop').pinned && !unit('loc:laptop', 'pin'));
    await ctrlZ();
    ok('undo: it holds the line again', !!loc('laptop').pinned);
    const types = ['magnet_load', 'magnet_picker', 'magnet_changed', 'magnet_dragged', 'magnet', 'magnet_refused'];
    ok('what you do with the magnets is logged: ' + types.join(', '), types.every(t => evs(t).length), types.map(t => t + ' ' + evs(t).length).join(', '));

    // ---------------------------------------------------------------- 13. a time that has passed
    await key('m'); await tap(ld('time:' + H(10, 0)));
    const h4 = magnetInHand();
    runTo(H(10, 2)); await draw();
    await tapLine('loc:laundry');
    ok('a magnet that holds a time that has passed does not stick, and the hint says why', h4.verb === 'keep' && h4.value === H(10, 0) && !words(loc('laundry')).length && hint() === '10:00 has already passed.', hint());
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

    // ---------------------------------------------------------------- 14. the robot's note to Sam, from the question to the answer (the scripted morning); M5: the magnet is named
    await fresh(1);
    await key('w');
    const water = ord(e => e.verb === 'water');
    await tap(ld('name:' + water.id)); await enterS();      // (stage 3: onto the slip, then Enter)
    await tapLine('loc:keys');
    ok('(scripted morning) "Sam" from "water the plants (Sam)" makes "ask Sam"; stuck on the keys line', magnetInHand().from === water.id && words(loc('keys')).length === 1 && words(loc('keys'))[0].effect === 'ask_other', JSON.stringify(magnetInHand()));
    await key('h');
    runTo(H(10, 3.6));
    await A.write('keys to the front door by 10:20', false);
    const asked = runTo(H(10, 12), () => S().asksOther.some(x => x.anchor === 'loc:keys'));
    await draw();
    const q = S().asksOther.find(x => x.anchor === 'loc:keys'), sn = $('#board .sticky.sam:not(.peel)');
    ok('when the robot doubts the keys line, a note to Sam goes up next to it, with the engine’s question', asked && !!q && !!sn && $('.q', sn).textContent === q.text && $('.from', sn).textContent === 'the robot to Sam, ' + T(q.t), sn ? $('.from', sn).textContent + ': ' + $('.q', sn).textContent : 'no note');
    ok('that note has no boxes for you, and there is no note to you about that line', !!sn && $$('.opts button', sn).length === 0 && !S().stickies.some(s => s.anchor === 'loc:keys'));
    const act = evs('magnet_acted', x => x.id === 'loc:keys' && x.face === 'ask Sam')[0];
    ok('M5: the robot says the magnet made it ask: "(your magnet)" in its bubble, the magnet pulses, and magnet_acted is logged', !!act && /^asking Sam/.test(act.what) && (cond === 'A' || /\(your magnet\)$/.test(S().w.robot.say || '')) && !!$('#board .wordmags[data-id="loc:keys"] .wordmag.acted'), (act && act.what) + ' | ' + S().w.robot.say);
    const rn = mb.robotNowOn() ? (mb.robotNow() || {}).text || '' : '(off)';
    ok('M5: the "Robot now" line names the magnet', !mb.robotNowOn() || /your magnet "ask Sam"/i.test(rn), rn);
    const answered = runTo(H(10, 16), () => q.status === 'answered');
    await draw(); await wait(60);
    const an = $('#board .sticky.sam:not(.peel) .ans');
    ok('about two minutes later Sam’s answer is written on the note, with its time', answered && !!an && an.textContent.startsWith('Sam: ' + q.answer) && an.textContent.includes('answered at ' + T(q.answeredAt)) && q.answeredAt - q.t > 1.5 && q.answeredAt - q.t < 2.5, an && an.textContent);
    ok('the answer is in the ink of what someone told the robot (teal), not in yours', !!an && getComputedStyle(an).color !== getComputedStyle($('#board .sticky.sam .q')).color);
    runTo(q.answeredAt + 3.1); await draw(); await wait(520); await draw();
    ok('a few minutes later the note comes off, and the magnet no longer pulses', !$('#board .sticky.sam') && !$('#board .wordmag.acted'));
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'instruments');
}

// ================================================================== the screenshots of Part M (deepen_1207/shots/s2_*.png)
// ?sentfig=tray|preview|refused|person|verb|room|time|stepper|point&cond=C&morning=0&offline=1&nobrief=1&noanim=1
// (the pulse when the robot asks Sam: viewsfig=demo3&act1=1&stopat=10:07&shot=1, in viewstest.js)
export async function figureSentences(S) {
  const shot = new URLSearchParams(location.search).get('sentfig') || 'tray';
  await wait(300);
  const K = kit(S), { draw, key, tap, tapLine, linePt, pointAt, mid, unit, ld, starter, madeTile, clickTile, dragTile, choose, pickBtn, ord, ensureSam } = K;
  window.__llm = await import('./llm.js');
  const addVia = async re => { await clickTile(await ensureSam(), '.caret'); await choose(pickBtn(re)); };      // (Stage E: "ask Sam" is made first)
  const slipEnterF = async () => { const si = K.$('.slip input'); if (si) si.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(120); await draw(); };      // (stage 3: a touch writes onto the paper slip; Enter makes the magnet)
  await draw();
  if (shot === 'tray') {                         // at rest, with two magnets made
    await addVia(/^Sam does it/); await key('w'); await tap(ld('room:bedroom')); await slipEnterF(); await key('h');
  } else if (shot === 'preview') {               // "ask Sam" dragged from the tray, held over the mug's where line
    await dragTile(await ensureSam(), linePt('loc:mug'), { hold: true });
  } else if (shot === 'refused') {               // "wait for me" in hand over the keys line
    await addVia(/^wait for me/); await clickTile(madeTile('wait for me')); await pointAt(...linePt('loc:keys'));
  } else if (shot === 'person' || shot === 'verb') {
    await clickTile(await ensureSam()); await tapLine('loc:keys'); await key('h');
    await tap(K.$(shot === 'person' ? '.val' : '.caret', unit('loc:keys')));
  } else if (shot === 'room') {                  // "look in the bedroom first" on the remote (stuck on its magnet on the sketch), its room picker
    await key('w'); await tap(ld('room:bedroom')); await slipEnterF(); await tap(K.$('#board .magnet[data-obj="remote"]')); await key('h');
    await tap(K.$('.val', unit('loc:remote')));
  } else if (shot === 'time') {                  // "check at 10:30" in hand over the keys line: its preview and its mark on the ruler
    await key('w'); await tap(ld('time:630')); await slipEnterF(); await pointAt(...linePt('loc:keys'));
  } else if (shot === 'stepper') {               // "keep until 10:30" on the mug, its time picker
    await key('m'); await tap(ld('time:630')); await tapLine('loc:mug'); await key('h');
    await tap(K.$('.val', unit('loc:mug')));
  } else if (shot === 'point') {                 // the hand points at "ask Sam" on the mug's where line: what it affects lights up
    await clickTile(await ensureSam()); await tapLine('loc:mug'); await key('h'); await wait(4200);
    await pointAt(...mid(unit('loc:mug')));
  }
  void starter;
  await draw(); await wait(120); await draw();
  if (new URLSearchParams(location.search).has('dbg')) {      // the boxes of the magnets and the picker, for checking a picture
    const bx = el => el ? [...Object.values(el.getBoundingClientRect().toJSON())].slice(0, 4).map(Math.round).join(',') : '-';
    result([...document.querySelectorAll('#board .munit')].map(u => 'unit ' + K.faceText(u) + ' ' + bx(u)).concat(['pick ' + bx(K.$('.mpick'))]), 'dbg');
  }
  document.title = 'figure ready';
  void ord;
}

// ================================================================== Part M: the new behaviour
export async function featuresSentences(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' (' + extra + ')' : ''));
  await wait(300);
  const K = kit(S), { A, mb, loc, ord, draw, runTo, hint, key, ctrlZ, $, $$, mid, ctr, tap, linePt, tapLine, pointAt, away, dragEl, ld, unit, units, pvUnit, faceText, words, tiles, madeTile, starter, clickTile, dragTile, evs, pick, pickBtns, pickBtn, choose, typeWords, hash, box, overlap, ensureSam } = K;
  const L = await import('./llm.js'), Wd = await import('./world.js');
  const QS = new URLSearchParams(location.search), CLASSIC = QS.get('look') === 'classic', STUDY = QS.has('study');
  const cond = S().cond, T = Wd.fmt, H = (h, m) => h * 60 + m;
  window.__llm = L; L.session.id = '';
  const pvGone = () => !$('#board .munit.pv') && !$('#board .rmark.pv') && !$('#board .pvplan') && !/with this magnet/.test(planText());
  try {
    const mugT = ord(e => e.obj === 'mug'), dryT = ord(e => e.obj === 'laundry'), lapT = ord(e => e.obj === 'laptop');
    // ---------------------------------------------------------------- 1. the tray at rest
    // (Stage E, changed on purpose: two starters, "keep" and "ask me first"; the empty second row says where new magnets go)
    ok('the tray: "keep", "ask me first", then "write a rule…" (the magnets you make or accept come after it)', JSON.stringify(trayFaces()) === JSON.stringify(['keep', 'ask me first', 'write a rule…']) && tiles().map(faceText).join('|') === 'keep|ask me first|write a rule…' &&
       (CLASSIC || (($('#magtiles .trayph') || {}).textContent === 'the magnets you make or accept go here')), tiles().map(faceText).join('|'));
    // (Stage E: "ask Sam" is made first, the shortest way: "me" on "ask me first" in the tray, then "Sam"; it joins at the end)
    const sam = await ensureSam();
    ok('each magnet is a sign and its whole sentence; ' + (CLASSIC ? 'in the old look its words are not widgets' : 'its value has a dotted line and its verb a ▾ (each reachable by Tab)'), !!sam && !!$('.wsign', sam) && $('.val', sam).textContent === 'Sam' && !!$('.caret', sam) &&
       (CLASSIC ? $('.val', sam).tabIndex < 0 : $('.val', sam).tabIndex === 0 && $('.caret', sam).tabIndex === 0 && getComputedStyle($('.val', sam)).textDecorationStyle === 'dotted'), faceText(sam));

    // ---------------------------------------------------------------- 2. one drag from the tray onto a line, in fresh free play (done item 1, M3, M4)
    const h0 = hash(), u0 = (S().undo || []).length;
    const pvWant = A.previewSentence('loc:keys', { verb: 'ask', value: 'Sam' });
    const seen = await dragTile(sam, linePt('loc:keys'), { hold: true });
    const pv = pvUnit('loc:keys');
    ok('while dragged, a copy of the magnet goes with the pointer (as it looks in the tray); over a line it gives way to the preview', !!seen.ghost && seen.ghostFace === 'ask Sam' && seen.lifting && seen.ghost.style.visibility === 'hidden', seen.ghostFace);
    ok('over the keys line, before letting go: the preview, dashed, with what the robot would then do', !!pv && faceText($('.pvtile', pv)) === 'ask Sam' && $('.pvsay', pv).textContent === (pvWant.consequence || pvWant.text) && (pvWant.consequence || '').length > 10, pv ? $('.pvsay', pv).textContent : 'no preview');
    // (stage 3, changed on purpose (U3): the hint says only what letting go does; the robot's sentence is beside the preview)
    ok('the hint says what letting go does: "ask Sam" goes on this line', seen.hint === 'Let go to stick "ask Sam" on this line.', seen.hint);
    ok('the preview changes nothing: the state is as it was before the drag (no undo step)', hash() === h0 && (S().undo || []).length === u0);
    const [ox, oy] = K.org(), [lx, ly] = linePt('loc:keys');
    fireC('pointerup', ox + lx, oy + ly); await wait(90); await draw();
    const wk = words(loc('keys'))[0];
    ok('let go: "ask Sam" is on the keys line (one undo step), and the preview and the dragged copy are gone', !!wk && wk.effect === 'ask_other' && wk.verb === 'ask' && wk.value === 'Sam' && faceText(unit('loc:keys')) === 'ask Sam' && !pvUnit('loc:keys') && !$('.dragmag.fixed') && (S().undo || []).length === u0 + 1);
    ok('it is logged: magnet (verb, value, face, via drag) and magnet_drop', evs('magnet', x => x.id === 'loc:keys' && x.verb === 'ask' && x.value === 'Sam' && x.face === 'ask Sam' && x.via === 'drag').length === 1 && evs('magnet_drop', x => x.ok).length === 1);
    ok('a drag leaves the hand in hand (the magnet is not picked up)', magnetInHand() === null);
    await ctrlZ();
    ok('one undo step takes it off', !words(loc('keys')).length && !unit('loc:keys'));
    // (Stage E: the starter dragged is "ask me first"; "ask Sam" is not a starter any more)
    const h1 = hash(), tf1 = trayFaces().join('|'), seenOff = await dragTile(starter('ask me first'), [B().clientWidth * 0.46, 4]);
    ok('a starter magnet let go away from any line: nothing happens, and it stays in the tray', !/taken off the tray/.test(seenOff.hint) && trayFaces().slice(0, 3).join('|') === 'keep|ask me first|write a rule…' && trayFaces().join('|') === tf1 && hash() === h1, seenOff.hint);

    // ---------------------------------------------------------------- 3. M3: click, then click; key M; the magnet keeps its verb
    await clickTile(starter('ask me first'));
    ok('a click on a tray magnet picks it up (lit in the tray), and the next click on a line sticks it', magnetInHand().verb === 'ask' && magnetInHand().value === 'me' && starter('ask me first').classList.contains('on'));
    await tapLine(dryT.id);
    ok('"ask me first" on a to-do: it says "ask me first" there too', words(dryT)[0].effect === 'ask' && faceText(unit(dryT.id)) === 'ask me first');
    await tapLine('loc:keys');
    ok('and on a where line the same magnet still says "ask me first" (the verb never changes by itself)', words(loc('keys'))[0].effect === 'ask' && faceText(unit('loc:keys')) === 'ask me first');
    await ctrlZ(); await ctrlZ();
    await clickTile(starter('ask me first'));
    ok('a second click on it puts it down', magnetInHand() === null);

    // ---------------------------------------------------------------- 4. M2 on the tray (decision 3): a change makes a new magnet at the end
    await clickTile(await ensureSam(), '.caret');      // (Stage E: the "ask Sam" made in section 1)
    const vc = pickBtns().map(b => faceText($('.mpface', b)));
    ok('the ▾ of "ask Sam" in the tray: the other sentences, each saying where it works', !!pick() && vc[0] === 'ask Sam' && vc.includes('Sam does it') && vc.includes('wait for me') && pickBtns().every(b => /^(now: )?works on (a where line|a to-do|a where line or a to-do)\.$/.test($('.mpcons', b).textContent)), vc.join(' | '));
    const nMade = wordChipTexts().length, iSam = wordChipTexts().indexOf('ask Sam');
    await choose(pickBtn(/^Sam does it/));
    ok('choose "Sam does it": a new magnet at the end of the tray; "ask Sam" stays as it was', wordChipTexts().length === nMade + 1 && wordChipTexts()[nMade] === 'Sam does it' && trayFaces().slice(0, 3).join('|') === 'keep|ask me first|write a rule…' && iSam >= 0 && wordChipTexts()[iSam] === 'ask Sam' &&
       hint() === 'A new magnet "Sam does it" is at the end of the tray. "ask Sam" stays as it was. Ctrl+Z takes it back.', hint());
    await clickTile(madeTile('Sam does it'), '.val');
    ok('a tap on its dotted name: who? me or Sam', !!pick() && pickBtns().map(b => b.textContent).join() === 'me,Sam');
    await choose(pickBtn(/^me$/));
    ok('choose me: "I do it" joins the end of the tray; "Sam does it" stays', JSON.stringify(wordChipTexts().slice(nMade)) === JSON.stringify(['Sam does it', 'I do it']));
    await ctrlZ();
    ok('one undo step takes "I do it" off the tray again', JSON.stringify(wordChipTexts().slice(nMade)) === JSON.stringify(['Sam does it']));
    // each new magnet goes after the last one; when the tray is full (fewer fit on a narrow screen), it takes the slot of the
    // one used longest ago, and no other magnet moves (decision 1)
    const steps1 = [];
    const addVia = async re => { await clickTile(await ensureSam(), '.caret'); await choose(pickBtn(re)); };
    const addChecked = async (how, face) => {
      const b = wordChipTexts(); await how(); const a = wordChipTexts(), f = face || a.find(x => !b.includes(x));
      const atEnd = JSON.stringify(a) === JSON.stringify(b.concat([f])), swapped = a.length === b.length && a.filter((x, i) => x !== b[i]).length === 1 && a.includes(f);
      steps1.push((atEnd ? 'end' : swapped ? 'slot ' + a.indexOf(f) : 'BAD') + ': ' + f);
      return f;
    };
    await addChecked(() => addVia(/^wait for me/), 'wait for me');
    const checkFace = await addChecked(() => addVia(/^check at/));
    // (stage 3, decision 2, changed on purpose: W opens the paper slip, a tap on a room writes "look in the bedroom first" onto
    // it, and Enter makes the magnet; before, the label itself took the room)
    if (!CLASSIC) await addChecked(async () => { await key('w'); await tap(ld('room:bedroom')); const si = $('.slip input'); if (si) si.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(120); await draw(); await key('h'); }, 'look in the bedroom first');
    ok('more magnets join at the end, in the order they were made; a full tray gives the new one the slot used longest ago (decision 1)', !steps1.some(x => /^BAD/.test(x)) && /^check at \d+:\d\d$/.test(checkFace) && wordChipTexts().length <= 6, steps1.join(', ') + ' / ' + wordChipTexts().join(' | '));
    // a magnet that was made again (a narrow tray may have given its slot to a newer one)
    const ensure = async (face, re) => { if (!madeTile(face)) await addVia(re); return madeTile(face); };
    await clickTile(await ensure('Sam does it', /^Sam does it/));
    const order = wordChipTexts();
    await tapLine(dryT.id);
    ok('using a magnet does not move it in the tray', JSON.stringify(wordChipTexts()) === JSON.stringify(order) && words(dryT)[0].effect === 'other_does');
    await ctrlZ(); await key('h');

    // ---------------------------------------------------------------- 5. M4: the preview of each kind, and nothing left behind (done item 3)
    if (!CLASSIC) {
      await clickTile(await ensure(checkFace, /^check at/));
      let hA = hash();
      const cT = magnetInHand().value;
      await pointAt(...linePt('loc:keys'));
      const pk = pvUnit('loc:keys'), pkw = A.previewSentence('loc:keys', { verb: 'check', value: cT });
      ok('"' + checkFace + '" over the keys line: the preview says when the robot goes to look, and the ruler has a mark at ' + T(cT), !!pk && $('.pvsay', pk).textContent === (pkw.consequence || pkw.text) &&
         $$('#board .rmark.pv').some(x => x.textContent === T(cT) + ' · check the keys'), $$('#board .rmark.pv').map(x => x.textContent).join(' | '));      // (stage 3: time first, then a few words)
      await pointAt(...linePt(dryT.id));
      const pn = pvUnit(dryT.id), pk2 = pvUnit('loc:keys');
      ok('over a to-do: the preview is grey and says why it does not stick, and where it works; the one on the keys line is gone', !!pn && pn.classList.contains('no') && $('.pvno', pn).textContent === '"' + checkFace + '" works only on a where line: it sends the robot to look at a thing.' &&
         getComputedStyle($('.pvno', pn)).color !== getComputedStyle($('.pvtile', pn)).color && !pk2 && !$('#board .rmark.pv'), pn ? $('.pvno', pn).textContent : 'no preview');
      await wait(4100); await pointAt(...linePt(dryT.id) .map((v, k) => v + (k ? 0 : 3)));
      ok('the hint says it too, as the pointer moves over the line', /^does not stick here: "check at/.test(hint()), hint().slice(0, 70));
      await away();
      ok('the pointer leaves the line: no trace of the preview, and the state is as it was', pvGone() && hash() === hA);
      await clickTile(await ensure('Sam does it', /^Sam does it/)); hA = hash();
      await pointAt(...linePt(dryT.id));
      const pl = $('.line[data-id="' + dryT.id + '"] .pvplan');
      ok('"Sam does it" over the laundry to-do: its planned time says the robot would not do it', !!pl && /^with it: not done by the robot/.test(pl.textContent), pl ? pl.textContent : 'no plan note');
      await away();
      ok('and away again: the note is gone, the planned time is back, the state is as it was', pvGone() && hash() === hA);
      await clickTile(await ensure('look in the bedroom first', /^look in the bedroom first/)); hA = hash();
      const lookIn = magnetInHand() || {}, plan0 = planText();
      await pointAt(...linePt(mugT.id));
      const pr = A.previewSentence(mugT.id, lookIn);
      ok('"look in the bedroom first" over the to-do that brings the mug: the robot’s way on the sketch changes, and says so', lookIn.verb === 'look' && !!pr.route && /with this magnet, first to the/.test(planText()), (pr.route ? JSON.stringify(pr.route) : 'no route') + ' | ' + planText().slice(0, 80));
      await away();
      ok('and away: the way on the sketch is as before', pvGone() && hash() === hA && planText() === plan0, planText().slice(0, 60));
      await key('h');
      ok('hovering left nothing in the undo list and changed nothing (state hash equal)', hash() === hA);
    }

    // ---------------------------------------------------------------- 6. refusals instead of swaps (done item 6)
    await clickTile(await ensure('wait for me', /^wait for me/));
    const uR = (S().undo || []).length;
    await tapLine('loc:keys');
    const refusal = '"wait for me" works only on a to-do: a where line has nothing to wait for.';
    ok('"wait for me" on a where line: it does not stick; one plain sentence says where it works', !words(loc('keys')).length && hint() === refusal && (S().undo || []).length === uR, hint());
    ok('the refusal is logged (magnet_refused, with the reason), and the magnet is still "wait for me"', evs('magnet_refused', x => x.id === 'loc:keys' && x.reason === refusal).length >= 1 && magnetInHand().verb === 'wait' && wordChipTexts().includes('wait for me'));
    await tapLine(dryT.id);
    ok('on a to-do it sticks', words(dryT)[0] && words(dryT)[0].effect === 'hold' && faceText(unit(dryT.id)) === 'wait for me');
    await tapLine(dryT.id);
    ok('again on the same to-do: refused, "This line already has …"', words(dryT).length === 1 && /^This line already has "wait for me"\./.test(hint()), hint());
    await key('h');
    const hMv = await dragEl(unit(dryT.id), linePt('loc:keys'));
    ok('dragged by the hand onto a where line: it stays on its to-do, and the hint says why', words(dryT).length === 1 && !words(loc('keys')).length && hint() === refusal + ' The magnet stays where it was.' && evs('magnet_move_refused').length >= 1, hint());
    await ctrlZ();

    // ---------------------------------------------------------------- 7. drag a magnet you made off the tray: it is gone (undo puts it back)
    const before7 = wordChipTexts(), iW = before7.indexOf('wait for me');
    const seen7 = await dragTile(madeTile('wait for me'), [B().clientWidth * 0.46, 4]);
    ok('drag "wait for me" off the tray: the hint says it will be taken off; let go: it is gone', seen7.hint === 'Let go here to take "wait for me" off the tray.' &&!wordChipTexts().includes('wait for me') && hint() === '"wait for me" is off the tray. Ctrl+Z puts it back.', seen7.hint + ' / ' + hint());
    await ctrlZ();
    ok('Ctrl+Z puts it back in its place', JSON.stringify(wordChipTexts()) === JSON.stringify(before7) && wordChipTexts()[iW] === 'wait for me');

    // ---------------------------------------------------------------- 8. M5: what a magnet affects, and the robot acting on it (done item 5)
    await clickTile(await ensureSam()); await tapLine('loc:mug'); await key('h');
    await pointAt(...mid(unit('loc:mug')));
    ok('point at "ask Sam" on the mug’s where line: the line, the to-do that needs the mug and the mug on the sketch light up', $('.line[data-id="loc:mug"]').classList.contains('hl') && $('.line[data-id="' + mugT.id + '"]').classList.contains('hl') && $('#board .magnet[data-obj="mug"]').classList.contains('hl'));
    await away();
    ok('point away: they go out', !$('.line[data-id="' + mugT.id + '"]').classList.contains('hl'));
    await ctrlZ();
    await clickTile(await ensure('Sam does it', /^Sam does it/)); await tapLine(dryT.id); await key('h');
    const a0 = evs('magnet_acted').length;
    const actedNow = runTo(H(11, 0), () => evs('magnet_acted').length > a0);
    await draw();
    const ma = evs('magnet_acted')[a0];
    ok('when the robot comes to the laundry it leaves it to Sam, because of the magnet: magnet_acted is logged', actedNow && !!ma && ma.face === 'Sam does it' && ma.id === dryT.id && /leaving/.test(ma.what), ma ? T(S().w.t) + ' ' + ma.what : 'not acted by 11:00');
    ok('the magnet pulses, and the robot’s bubble says "(your magnet)"', !!$('#board .wordmags[data-id="' + dryT.id + '"] .wordmag.acted') && (cond === 'A' || /\(your magnet\)$/.test(S().w.robot.say || '')), S().w.robot.say);
    const rnT = mb.robotNowOn() ? (mb.robotNow() || {}).text || '' : '(off)';
    ok(STUDY || CLASSIC ? 'under study=1 and in the old look the "Robot now" line stays off' : 'the "Robot now" line names it', STUDY || CLASSIC ? !mb.robotNowOn() : /your magnet "Sam does it"/i.test(rnT), rnT);
    runTo(S().w.t + 2.5); await draw();
    ok('two minutes later it no longer pulses', !$('#board .wordmag.acted'));

    // ---------------------------------------------------------------- 9. the keyboard (done item 7)
    mb.fresh(cond, 0); L.session.id = ''; await wait(80); await draw();
    const t1 = starter('ask me first'); t1.focus(); t1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await draw();
    ok('Tab to a tray magnet, Enter: it is in hand', magnetInHand() && magnetInHand().verb === 'ask' && magnetInHand().value === 'me');
    const le = $('.line[data-id="loc:keys"]'); le.focus(); await draw();
    const pvK = !!pvUnit('loc:keys');
    le.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await draw();
    ok('Tab to a line (its preview shows), Enter: the magnet goes on it (logged via the keyboard)', words(loc('keys'))[0] && words(loc('keys'))[0].effect === 'ask' && evs('magnet', x => x.via === 'key').length === 1 && (pvK || CLASSIC), 'preview on focus: ' + pvK);
    await key('Escape');
    ok('Esc puts the magnet in hand down', magnetInHand() === null);
    if (!CLASSIC) {
      const v = $('.caret', unit('loc:keys')); v.focus(); v.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await draw();
      ok('Tab to the ▾ of a stuck magnet, Enter: its list opens, and the focus is in it', !!pick() && pick().contains(document.activeElement));
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await draw();
      ok('Esc closes it, and the focus goes back to the ▾', !pick() && document.activeElement === $('.caret', unit('loc:keys')));
    }
    await ctrlZ();

    // ---------------------------------------------------------------- 10. the layout at this width (done item 2)
    await clickTile(await ensureSam()); await tapLine('loc:keys'); await tapLine(dryT.id);
    await clickTile(await ensure('look in the bedroom first', /^look in the bedroom first/)); await tapLine('loc:glasses');
    await clickTile(await ensure('Sam does it', /^Sam does it/)); await tapLine(lapT.id);
    await clickTile(await ensure(checkFace, /^check at/)); await tapLine('loc:remote');
    await key('m'); await tapLine('loc:laptop'); await key('h');
    const us = $$('#board .munit'), lines = $$('#board .line'), bb = box(B());
    const bad = [];
    for (const u of us) {
      const r = box(u), t = $('.wordmag', u);
      if (r.left < bb.left - 1 || r.right > bb.right + 1 || r.top < bb.top - 1 || r.bottom > bb.bottom + 1) bad.push('outside: ' + faceText(u));
      if (t.scrollWidth > t.clientWidth + 1) bad.push('cut: ' + faceText(u));
      for (const u2 of us) if (u2 !== u && overlap(r, box(u2), 1)) bad.push('over: ' + faceText(u) + ' / ' + faceText(u2));
      // (its own line: the row hangs just under the words, or in the old look just after them; a glyph box reaches a few px
      // past the ink)
      for (const l of lines) { const tx = $('.txt', l), own = l.dataset.id === u.dataset.id; if (tx && (own ? (CLASSIC ? r.left < box(tx).right - 2 : r.top < box(tx).bottom - 5) : overlap(r, box(tx), 1))) bad.push('on a line: ' + faceText(u) + ' / ' + tx.textContent); }
      if (parseFloat(getComputedStyle(t).fontSize) < 13) bad.push('small: ' + faceText(u));
    }
    const trb = box(document.getElementById('tray'));
    for (const t of tiles()) { const r = box(t); if (r.right > trb.right + 1 || r.left < trb.left - 1) bad.push('tray: ' + faceText(t)); }
    for (const [a, b] of tiles().slice(1).map((t, i) => [tiles()[i], t])) if (overlap(box(a), box(b), 1)) bad.push('tray over: ' + faceText(a) + ' / ' + faceText(b));
    ok('at ' + innerWidth + ' wide: every magnet on the board shows its whole sentence, in the board, over no other magnet and no line’s words; the tray tiles do not overlap', !bad.length && us.length >= 5, bad.slice(0, 4).join(' | ') + ' (' + us.length + ' magnets)');

    // ---------------------------------------------------------------- 11. the old look, and the study flag
    if (CLASSIC) ok('the old look: "keep" is the round magnet on its line, not a tile', !!$('#board .pin[data-id="loc:laptop"]') && !unit('loc:laptop', 'pin'));
    if (STUDY) ok('under study=1 the preview, the pickers and the drag work as in free play (checked above), and every change is logged with how it was made', evs('magnet').every(x => !!x.via) && evs('magnet_preview').length > 0);
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'sentences');
}
