// 12/07 (deepen_1207/SPEC.md, stage 3): the tests of Part T (a tray that changes with use) and of U3 (plain words, a readable
// tray), in headless Chrome. Each check writes one PASS or FAIL line into <pre id="selftest">, as in selftest.js.
//   ?features=malleable&cond=B|C&morning=0&offline=1&nobrief=1&noanim=1    T1 (the paper slip), T2 (the robot's offers S1
//        and S2), T3 (nothing moves by itself; the tray grows at its end; an offer sits at the end of its line), U3 (sizes,
//        the sentences of each magnet on each kind of line)
//   the same with &study=1, &look=classic, &suggest=0 or cond=A: the offers are off (and the slip still works, except in A)
//   ?s3fig=tray|preview|verbs|slip|slipno|made|full|s1|s2|accepted|pulse&cond=C&morning=0&offline=1&nobrief=1&noanim=1: the
//        stage 3 screenshots (deepen_1207/shots/s3_*.png)
import { where, magnetInHand, wordChipTexts, trayFaces, setTool, slipOpen, offerBox, tapOffer, planRect } from './board.js';
import { kit, firePT, fireC, wait, result } from './sentencetest.js';
import { sentenceFromWords, faceOf, validSentence, EXAMPLE_SENTENCES, sayGeneric } from './magnets.js';
import { SPOTS } from './world.js';

const H = (h, m) => h * 60 + m;
const T = t => Math.floor(t / 60) + ':' + String(Math.round(t % 60)).padStart(2, '0');
const B = () => document.getElementById('board');
const QS = new URLSearchParams(location.search);

// as Sam: press a thing in the house, drag it to a place, let go (as viewstest.js does)
async function houseDrag(obj, spot) {
  const hs = document.querySelector('#house svg'), g = document.querySelector('#house [data-obj="' + obj + '"]'); if (!hs || !g) return false;
  const cs = g.querySelectorAll('circle'), r = (cs[1] || cs[0] || g).getBoundingClientRect(), p = new DOMPoint(SPOTS[spot].x, SPOTS[spot].y).matrixTransform(hs.getScreenCTM());
  const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
  g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x0, clientY: y0, pointerId: 3, button: 0 }));
  for (let k = 1; k <= 8; k++) window.dispatchEvent(new PointerEvent('pointermove', { clientX: x0 + (p.x - x0) * k / 8, clientY: y0 + (p.y - y0) * k / 8, pointerId: 3 }));
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: p.x, clientY: p.y, pointerId: 3 }));
  await wait(60); return true;
}

// the extra tools of this file
function kit3(S) {
  const K = kit(S), { $, $$, draw, A } = K;
  const slipInp = () => $('.slip input');
  const typeSlip = async w => { const i = slipInp(); if (!i) return false; i.value = w; i.dispatchEvent(new Event('input', { bubbles: true })); await draw(); return true; };
  const enterSlip = async () => { const i = slipInp(); if (!i) return; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(120); await draw(); };
  const escSlip = async () => { const i = slipInp(); if (!i) return; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await draw(); };
  const label = () => $('#magtiles .mtile.label');
  const openLabel = async () => { await K.clickTile(label()); };
  const make = async w => { if (!slipOpen()) await openLabel(); await typeSlip(w); await enterSlip(); };
  const rect = el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 10) / 10).join(','); };
  const lineBoxes = () => $$('#board .line').map(l => l.dataset.id + ':' + rect(l)).join('|') + '#' + $$('#board .wordmags').map(w => w.dataset.id + ':' + rect(w)).join('|') + '#' + $$('#board .magnet').map(m => (m.dataset.obj || 'robot') + ':' + rect(m)).join('|');
  const memJ = () => JSON.stringify(S().mem.entries);
  return Object.assign({}, K, { slipInp, typeSlip, enterSlip, escSlip, label, openLabel, make, rect, lineBoxes, memJ });
}

// the line about the thing the robot misses: free play, Sam moves the mug to the bed while the clock is stopped, the clock runs
// until the robot has looked at the kitchen counter (it wipes the kitchen at 10:00)
async function missMug(S, K, to = 'bedroom.bed', until = H(10, 12)) {
  await houseDrag('mug', to);
  K.runTo(until, () => !!(S().offer) || (S().w.t > H(9, 59) && K.loc('mug') && K.loc('mug').spot !== 'kitchen.counter'));
  await K.draw();
}

export async function featuresMalleable(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== '' && extra != null ? ' (' + extra + ')' : ''));
  await wait(300);
  window.__llm = await import('./llm.js');
  // every event of this page, kept here (llm.js sends the log to the server every two seconds and empties its list)
  const all = [], L = window.__llm; L.session.events.push = function (...a) { all.push(...a); return Array.prototype.push.apply(this, a); };
  const evs = (type, f = () => true) => all.filter(x => x.type === type && f(x));
  const K = kit3(S), { A, mb, $, $$, draw, loc, ord, hint, key, ctrlZ, tiles, faceText, madeTile, starter, clickTile, tap, ld, typeSlip, enterSlip, escSlip, label, openLabel, make, rect, lineBoxes, memJ, box, overlap } = K;
  const CL = document.documentElement.dataset.look === 'classic', STUDY = QS.has('study'), CA = S().cond === 'A', SUG0 = QS.get('suggest') === '0';
  const offerEl = () => $('#board .offer');
  // (Stage E) the tiles that never move: the starters and the label (there are two starters now, so the first four tiles
  // include a made one, which a full tray may replace)
  const fixedTiles = () => tiles().filter(t => !t.classList.contains('made'));
  try {
    // ================================================================ the offers are off: study=1, look=classic, suggest=0, condition A
    if (CA || STUDY || CL || SUG0) {
      const why = CA ? 'condition A' : STUDY ? 'study=1' : CL ? 'look=classic' : 'suggest=0';
      await missMug(S, K);
      K.runTo(H(10, 16)); await draw();
      ok('T2 off under ' + why + ': the robot misses the mug, and no offer is made (none drawn, none logged)', !A.offer() && !offerEl() && !evs('magnet_suggested').length && (CA || !K.loc('mug').spot || K.loc('mug').spot !== 'kitchen.counter'), 'mug line: ' + (K.loc('mug').spot || '?'));
      if (!CA) {
        for (let k = 0; k < 2; k++) { A.moveObject('keys', k ? 'entrance.hook' : 'bedroom.bed'); await draw(); }
        ok('T2 off under ' + why + ': two fixes of the keys line make no offer either', !A.offer() && !offerEl() && !evs('magnet_suggested').length);
        if (STUDY) {                             // a participant still has the label and its paper slip (T1 is the person's own input)
          await openLabel(); await typeSlip('ask Sam');
          ok('under study=1 the "write a rule…" label still opens the paper slip, and the slip reads the words', !!slipOpen() && slipOpen().reading && slipOpen().reading.verb === 'ask', JSON.stringify(slipOpen()));
          await escSlip();
        }
        if (CL) {                                // the old look: the label opens the paper slip too (no dotted values to touch)
          await openLabel(); await typeSlip('check at 10:40');
          ok('look=classic: the label opens the paper slip, which reads the words (no values on the board to touch)', !!slipOpen() && slipOpen().reading && slipOpen().reading.verb === 'check' && /Type a few words|Enter makes/.test($('.slip').textContent));
          await escSlip();
        }
      }
      result(out, 'malleable'); return;
    }

    // ================================================================ U3: a readable tray, at this window size
    const wide = innerWidth >= 1400, fsz = el => parseFloat(getComputedStyle(el).fontSize);
    const t0 = tiles(), tr = box(document.getElementById('tray')), und = box(document.getElementById('undo')), hlp = box(document.getElementById('help'));
    const sizes = t0.map(t => fsz($('.wordmag', t)));
    // (Stage E, changed on purpose: "ask Sam" is no longer a starter; it joins the tray by use)
    ok('U3: the tray reads keep, ask me first, write a rule… (in that order)', JSON.stringify(trayFaces()) === JSON.stringify(['keep', 'ask me first', 'write a rule…']), trayFaces().join(' | '));
    ok('U3: the tray’s words are at least ' + (wide ? 15 : 14) + ' px at ' + innerWidth + ' px wide', sizes.every(s => s >= (wide ? 15 : 14)), sizes.join(', ') + ' px');
    const row1 = $('.trow.r1'), r1 = box(row1), last1 = box(row1.lastElementChild);
    ok('U3: nothing in the tray overlaps or is cut: the first row ends before undo, undo before ?, all inside the tray', last1.right <= und.left - 2 && und.right <= hlp.left && t0.every(t => { const q = box(t); return q.left >= tr.left && q.right <= tr.right && q.top >= tr.top && q.bottom <= tr.bottom; }) && hlp.right <= tr.right,
       'tiles ' + t0.length + ', row 1 ' + Math.round(r1.left) + '-' + Math.round(last1.right) + ' px, undo ' + Math.round(und.left) + '-' + Math.round(und.right) + ' (gap ' + Math.round(und.left - last1.right) + ' px), ? ' + Math.round(hlp.left) + '-' + Math.round(hlp.right) + ', tray ' + Math.round(tr.left) + '-' + Math.round(tr.right) + ' x ' + Math.round(tr.height) + ' px, tile height ' + Math.round(box(t0[0]).height) + ' px');

    // U3: what each magnet says, on a where line and on a to-do (the preview's sentence): one short sentence in the robot's voice
    const lapO = ord(e => e.obj === 'laptop'), says = [];
    for (const m of EXAMPLE_SENTENCES) for (const id of ['loc:mug', lapO.id]) { const pv = A.previewSentence(id, m); if (pv && pv.ok) says.push(pv.say || pv.text || ''); }
    const badSay = says.filter(s => !s || s.split(/\s+/).length > 16 || !/[.?]$/.test(s) || /\.\s+[A-Z]/.test(s) || /—/.test(s));
    ok('U3: each magnet’s sentence on a where line and on a to-do is one sentence of at most 16 words, with no long dash', says.length >= 16 && !badSay.length, badSay.join(' | ') || says.length + ' sentences');

    // ================================================================ T1: the paper slip
    const mem0 = memJ(), made0 = wordChipTexts().length;
    await openLabel();
    const sl = () => $('.slip'), inp = () => $('.slip input');
    ok('T1: a click on "write a rule…" opens a paper slip to type on, with pale examples; the label is lit (logged slip_open)', !!sl() && !!slipOpen() && slipOpen().id === null && document.activeElement === inp() &&
       /ask Sam/.test(inp().placeholder) && /look in the bedroom first/.test(inp().placeholder) && /check at 10:30/.test(inp().placeholder) && label().classList.contains('on') && evs('slip_open').length === 1, inp() && inp().placeholder);
    const sb = box(sl()), bb = box(B());
    const [px0] = planRect(), ticks = $$('#board text.tick').map(box).filter(q => q.width), tickR = Math.max(...ticks.map(q => q.right));
    ok('T1: the slip sits at the foot of the board on the to-do side: the sketch’s rooms and the ruler’s times stay free to tap', sb.bottom <= bb.bottom && sb.bottom > bb.bottom - 40 && sb.top >= bb.top && sb.left > tickR && sb.right <= bb.left + B().clientLeft + px0 - 4,
       [sb.left, sb.top, sb.right, sb.bottom].map(Math.round).join(',') + ' sketch from ' + Math.round(bb.left + B().clientLeft + px0) + ', ruler times end at ' + Math.round(tickR));
    await typeSlip('ask Sam');
    const val = $('.slip .slipface .val'), g = sayGeneric({ verb: 'ask', value: 'Sam' });
    ok('T1: as you type, the slip shows the magnet the words make, with its value underlined, and what it does (nothing changes yet)', faceText($('.slip .slipface')) === 'ask Sam' && !!val && val.textContent === 'Sam' && /underline/.test(getComputedStyle(val).textDecorationLine) && getComputedStyle(val).textDecorationStyle === 'dotted' &&
       $('.slip .slipsay').textContent === g.say && $('.slip .slipon').textContent === g.on && memJ() === mem0, faceText($('.slip .slipface')) + ' | ' + ($('.slip .slipsay') || {}).textContent);
    // decision 2: a tap on a value of the board writes its default sentence onto the slip
    const mugT = ord(e => e.obj === 'mug');
    ok('T1: with the slip open the board shows what it can take: names, rooms and ruler times, dotted', !!ld('room:bedroom') && !!ld('name:' + mugT.id) && $$('#board .loadable[data-kind="time"]').length > 3);
    await tap(ld('room:bedroom'));
    const t1 = slipOpen().text;
    await tap(ld('time:630'));
    const t2 = slipOpen().text;
    await tap(ld('name:' + mugT.id));
    const t3 = slipOpen().text;
    ok('T1: a tap on a room, a ruler time or a name writes "look in the bedroom first", "check at 10:30", "ask Sam" onto the slip (logged slip_load; the board is unchanged)', t1 === 'look in the bedroom first' && t2 === 'check at 10:30' && t3 === 'ask Sam' && evs('slip_load').length === 3 && memJ() === mem0 && !!slipOpen(), [t1, t2, t3].join(' | '));
    // words it cannot do: the slip stays and lists what a magnet can say
    const calls0 = window.__llm.stats.calls;
    await typeSlip('make coffee');
    const can = $$('.slip .slipcan button').map(b => b.dataset.face);
    ok('T1: words it cannot do: the slip says so and lists, as buttons, every sentence a magnet can say', slipOpen().unread && JSON.stringify(can) === JSON.stringify(EXAMPLE_SENTENCES.map(faceOf)) && /I cannot do "make coffee"/.test($('.slip .slipsay.no').textContent), can.join(' | '));
    await enterSlip();
    ok('T1: Enter on them makes no magnet; the slip stays open and the hint says why (offline: no model call; logged magnet_unread)', !!slipOpen() && wordChipTexts().length === made0 && /I could not read "make coffee"/.test(hint()) && evs('magnet_unread').length === 1 && window.__llm.stats.calls === calls0 && memJ() === mem0, hint());
    $$('.slip .slipcan button').find(b => b.dataset.face === 'Sam moves it often').click(); await draw();
    ok('T1: a tap on one of the listed sentences writes it onto the slip', slipOpen().text === 'Sam moves it often' && slipOpen().reading.verb === 'moves', slipOpen().text);
    // Enter makes the magnet: in hand, and at the end of the tray
    await typeSlip('look in bedroom first'); await enterSlip();
    const mh = magnetInHand(), cs1 = wordChipTexts();
    ok('T1: Enter makes the magnet: the slip closes, the magnet is in hand and joins the tray at its end (logged magnet_written, by the rules)', !slipOpen() && mh.verb === 'look' && mh.value === 'bedroom' && cs1[cs1.length - 1] === 'look in the bedroom first' && cs1.length === made0 + 1 &&
       evs('magnet_written', x => x.face === 'look in the bedroom first' && x.by === 'rules').length === 1 && memJ() === mem0, cs1.join(' | '));
    ok('T1: the new magnet is lit in the tray for a moment (where it lives)', !!madeTile('look in the bedroom first') && madeTile('look in the bedroom first').classList.contains('joined'));
    await openLabel(); await typeSlip('ask me first'); const tr0 = wordChipTexts().join('|'); await escSlip();
    ok('T1: Esc puts the slip away and changes nothing (no magnet made, the board as it was)', !slipOpen() && !$('.slip') && wordChipTexts().join('|') === tr0 && memJ() === mem0 && evs('slip_closed').length >= 1);
    // a slip for one line: the label, then a tap on the mug's where line
    await openLabel(); await K.tapLine('loc:mug');
    const sm = box(sl()), lm = box($('#board .line[data-id="loc:mug"]'));
    // (beside the line on the right, else on the to-do side, else under or over it; where there is a free place, it covers no other line or value to touch)
    const slipHits = $$('#board .line, #board .strip, #board .loadable, #board .sticky').filter(n => n.dataset.id !== 'loc:mug' && n.offsetParent && overlap(box(n), sm, 1));
    ok('T1: with the slip open, a tap on a line makes it that line’s slip: it moves next to the line (without covering it) and says so', slipOpen().id === 'loc:mug' && /for the mug's line/.test($('.slip .sliphead').textContent) && !overlap(sm, lm, 1) &&
       (Math.abs(sm.top - lm.bottom) < 12 || Math.abs(sm.bottom - lm.top) < 12 || ((sm.left >= lm.right || sm.right <= lm.left) && Math.abs(sm.top - lm.top) < 12)),
       $('.slip .sliphead').textContent + ' | slip ' + [sm.left, sm.top, sm.right, sm.bottom].map(Math.round).join(',') + ' line ' + [lm.left, lm.top, lm.right, lm.bottom].map(Math.round).join(',') + ' | covers ' + slipHits.length);
    if (innerWidth >= 1400) ok('T1: at this width the mug’s slip covers no other line, to-do, note or value to touch', !slipHits.length, slipHits.map(n => n.className + ' ' + (n.dataset.id || n.dataset.key || '')).join('; '));
    await typeSlip('look in the bedroom first');
    const pv = A.previewSentence('loc:mug', { verb: 'look', value: 'bedroom' });
    ok('T1: on a line’s slip the reading is what the robot would do on that line', $('.slip .slipsay').textContent === pv.say && pv.say === 'If the mug is missing, I look in the bedroom first.', $('.slip .slipsay').textContent);
    await enterSlip();
    const mw = (loc('mug').words || []).map(w => w.text);
    ok('T1: Enter on a line’s slip sticks the magnet there; it stays in hand (and the tray had it already: nothing added)', mw.includes('look in the bedroom first') && magnetInHand().verb === 'look' && wordChipTexts().join('|') === tr0, mw.join(' | '));
    await ctrlZ();
    ok('T1: one Ctrl+Z takes it off the line again', !(loc('mug').words || []).length && memJ() === mem0);
    // the keyboard: Enter on the label (reached with Tab), and key W
    await key('h'); label().focus(); label().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await draw();
    const kbd1 = !!slipOpen(); await escSlip(); await key('w'); const kbd2 = !!slipOpen() && document.activeElement === K.slipInp(); await escSlip();
    ok('T1: from the keyboard: Enter on the label, or key W, opens the slip with the cursor in it', kbd1 && kbd2);
    // the rules read every sentence of the SPEC and the variants
    const now = S().w.t, want = [['keep', 'keep', null], ['keep until 10:30', 'keep', 630], ['ask me first', 'ask', 'me'], ['ask Sam', 'ask', 'Sam'], ['Sam does it', 'does', 'Sam'], ['I do it', 'does', 'me'],
      ['wait for me', 'wait', null], ['look in the bedroom first', 'look', 'bedroom'], ['in the bedroom now', 'room_now', 'bedroom'], ['check at 10:30', 'check', 630], ['by 10:30', 'by', 630], ['at 10:30', 'at', 630],
      ['Sam moves it often', 'moves', 'Sam'], ['I move it often', 'moves', 'me'],
      ['ask sam', 'ask', 'Sam'], ['Ask Sam first', 'ask', 'Sam'], ['sam does this', 'does', 'Sam'], ['look in bedroom first', 'look', 'bedroom'], ['check 10:30', 'check', 630]];
    const bad = want.filter(([w, v, x]) => { const m = sentenceFromWords(w, loc('glasses'), now); return !m || m.verb !== v || String(m.value) !== String(x); });
    ok('T1: the rules read every sentence of the SPEC and the variants "ask sam", "Ask Sam first", "sam does this", "look in bedroom first", "check 10:30" (offline)', !bad.length, bad.length ? bad.map(b => b[0] + ' -> ' + JSON.stringify(sentenceFromWords(b[0], loc('glasses'), now))).join('; ') : want.length + ' phrases');
    const vs = [validSentence({ verb: 'call', value: 'Sam' }, now), validSentence({ verb: 'ask', value: 'Bob' }, now), validSentence({ verb: 'look', value: 'garage' }, now), validSentence({ verb: 'check', value: null }, now), validSentence({ verb: 'ask', value: 'sam' }, now), validSentence({ verb: 'check', value: '10:30' }, now)];
    ok('T1: what the model answers is kept only if it is one of the fixed sentences (it never adds a verb)', vs[0] === null && vs[1] === null && vs[2] === null && vs[3] === null && vs[4] && vs[4].verb === 'ask' && vs[4].value === 'Sam' && vs[5] && vs[5].verb === 'check' && vs[5].value === 630, JSON.stringify(vs));

    // ================================================================ T3 in the tray: six magnets made; the tray grows only at its end
    await key('h');
    const xy = el => { const r = el.getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.right); };      // (the hint's height follows its words)
    const keep4 = fixedTiles().map(rect).join('|'), fixed0 = [document.getElementById('undo'), document.getElementById('help'), document.getElementById('hint')].map(xy).join('|');
    const faces = ['keep until 10:30', 'Sam does it', 'wait for me', 'check at 10:40', 'in the bedroom now', 'by 10:50'];
    let grewAtEnd = true, prevMoved = [];
    for (const f of faces) {
      const before = $$('#magtiles .mtile.made').map(t => faceText(t) + '@' + rect(t)), n0 = before.length;
      await make(f);
      const after = $$('#magtiles .mtile.made').map(t => faceText(t) + '@' + rect(t));
      if (after.length === n0 + 1) { if (after.slice(0, n0).join('|') !== before.join('|') || faceText($$('#magtiles .mtile.made').pop()) !== f) { grewAtEnd = false; prevMoved.push(f); } }
    }
    const cs6 = wordChipTexts(), tr6 = box(document.getElementById('tray'));
    ok('T3: each new magnet goes after the last one; the magnets already there do not move', grewAtEnd, prevMoved.join(', ') + ' | ' + cs6.join(' | '));
    const fixed6 = [document.getElementById('undo'), document.getElementById('help'), document.getElementById('hint')].map(xy).join('|');
    ok('T3: the starters, the label, undo, ? and the hint did not move while the tray filled up', fixedTiles().map(rect).join('|') === keep4 && fixed6 === fixed0, fixed0 + ' -> ' + fixed6);
    const nophone = document.body.classList.contains('nophone');
    ok('T3: six made magnets fit: ' + (nophone ? 'the tray grew at its end over the empty page, and stays in the window' : 'the tray holds as many as fit'), nophone ? cs6.length === 6 && tr6.right <= innerWidth && tr6.right > box(B()).right : cs6.length >= 3,
       cs6.length + ' made; tray ' + Math.round(tr6.left) + '-' + Math.round(tr6.right) + ' px (board ends at ' + Math.round(box(B()).right) + ', window ' + innerWidth + ')');
    const made6 = $$('#magtiles .mtile.made').map(t => faceText(t) + '@' + rect(t));
    await make('at 10:50');
    const made7 = $$('#magtiles .mtile.made').map(t => faceText(t) + '@' + rect(t)), cs7 = wordChipTexts();
    const slot = cs7.indexOf('at 10:50'), lruOk = slot >= 0 && cs7.length === made6.length && made7.filter((x, i) => x !== made6[i]).length >= 1 && made7.slice(0, slot).join('|') === made6.slice(0, slot).join('|');
    ok('T3: a magnet past the sixth takes the slot of the one used longest ago; the magnets before that slot do not move', lruOk, cs7.join(' | '));
    ok('T3: the tray still fits: nothing in it overlaps or runs out of it', $$('#magtiles .mtile').every(t => { const q = box(t), tb = box(document.getElementById('tray')); return q.right <= tb.right && q.left >= tb.left; }) && !$$('#magtiles .mtile.made').some(t => overlap(box(t), box(document.getElementById('undo')))));
    for (let k = 0; k < 8; k++) await ctrlZ();        // the tray as it was (each new magnet was one undo step)
    await key('h');

    // ================================================================ T2: S1, the robot finds the thing elsewhere (context)
    const s1lines = lineBoxes();
    await missMug(S, K);
    const o1 = A.offer(), ob = offerBox();
    ok('T2 S1: the robot did not find the mug where its line said, and the line has no magnet: it offers "ask Sam" (logged magnet_suggested, rule S1)', !!o1 && o1.rule === 'S1' && o1.id === 'loc:mug' && o1.face === 'ask Sam' && evs('magnet_suggested', x => x.rule === 'S1' && x.id === 'loc:mug' && x.trigger === 'context' && !!x.why).length === 1,
       o1 ? T(o1.t) + ' ' + o1.why : 'none; mug line ' + (loc('mug').spot || '?') + ' at ' + T(S().w.t));
    ok('T2 S1: a dashed, pale magnet with one short line of reason in the robot’s hand', !!offerEl() && faceText($('.offertile', offerEl())) === 'ask Sam' && getComputedStyle($('.offertile', offerEl())).borderTopStyle === 'dashed' &&
       $('.offerwhy', offerEl()).textContent === 'It was moved since I looked. Ask Sam next time?' && /Kalam|Patrick|Caveat/.test(getComputedStyle($('.offerwhy', offerEl())).fontFamily), ob && ob.place);
    // at the end of its line: just after its last word, on its row; or, when the line is too long for the magnet to fit there,
    // just under (over) the line's end with a dashed lead from the end to it
    const atEnd = b => !!b && ((b.tile.left >= b.line.right + 2 && b.tile.left <= b.line.right + 16 && b.tile.top < b.line.bottom && b.tile.bottom > b.line.top) ||
      (offerEl().classList.contains('lead') && !!$('.offerlead', offerEl()) && b.tile.left <= b.line.right + 96 && b.tile.right >= b.line.right - 24 &&
       ((b.tile.top >= b.line.bottom - 1 && b.tile.top <= b.line.bottom + 8) || (b.tile.bottom <= b.line.top + 1 && b.tile.bottom >= b.line.top - 8))));
    ok('T3: the offer sits at the end of its line (just after its last word, on its row; or, for a long line, just under its end with a dashed lead)', atEnd(ob),
       ob && ('line ends ' + Math.round(ob.line.right) + ', magnet ' + Math.round(ob.tile.left) + '-' + Math.round(ob.tile.right) + ', reason ' + ob.place + (offerEl().classList.contains('lead') ? ', lead' : '')));
    // it moves nothing: the boxes of every other line, row of magnets and thing's magnet are the ones the board has without it
    const withOffer = lineBoxes(), keepO = S().offer; S().offer = null; mb.draw(); await wait(30); const without = lineBoxes(); S().offer = keepO; mb.draw(); await wait(30);
    ok('T3: the offer moves nothing: every line, magnet row and magnet on the sketch is where it is without the offer', withOffer === without && !!offerEl());
    const othEls = $$('#board .line').filter(l => l.dataset.id !== 'loc:mug' || offerEl().classList.contains('lead')).concat($$('#board .wordmags, #board .magnet, #board .heading, #board .sticky'));
    const touch = othEls.filter(n => overlap(box(n), box($('.offertile', offerEl())), 1) || overlap(box(n), box($('.offerwhy', offerEl())), 1));
    ok('T3: the offer and its reason touch no other line, magnet or note', !!ob && !touch.length, ob && ob.place + (touch.length ? ': ' + touch.map(n => n.className + ' ' + (n.dataset.id || n.dataset.obj || n.textContent.slice(0, 20))).join('; ') : ''));
    ok('T2: the "Robot now" line says it once: "I can ask Sam next time: tap the dashed magnet on the mug’s line."', /I can ask Sam next time: tap the dashed magnet on the mug's line\.$/.test(mb.robotNow().text), mb.robotNow().text);
    ok('T2: the offer changes nothing until it is accepted (no magnet on the mug’s line)', !(loc('mug').words || []).length);
    // one at a time: two fixes of another line meanwhile make no second offer
    A.moveObject('keys', 'bedroom.bed'); A.moveObject('keys', 'entrance.hook'); await draw();
    ok('T2: one offer at a time: two fixes of the keys line while the mug’s offer is up make no second offer', A.offer().id === 'loc:mug' && $$('#board .offer').length === 1 && evs('magnet_suggested').length === 1);
    const t2min = S().w.t; K.runTo(o1.t + 2.3); await draw();
    ok('T2: the "Robot now" line says it only once (gone two minutes later)', !/dashed magnet/.test(mb.robotNow().text) && !!A.offer(), T(t2min) + ' -> ' + T(S().w.t));
    // a tap accepts it
    const st0 = fixedTiles().map(rect).join('|'), cs0 = wordChipTexts();
    const tb = $('.offertile', offerEl()), tq = box(tb), [ox, oy] = [box(B()).left + B().clientLeft, box(B()).top + B().clientTop];
    firePT('pointerdown', tq.left + tq.width / 2 - ox, tq.top + tq.height / 2 - oy); firePT('pointerup', tq.left + tq.width / 2 - ox, tq.top + tq.height / 2 - oy); await wait(60); await draw();
    const mw2 = (loc('mug').words || []).map(w => w.text);
    ok('T2: a tap accepts it: "ask Sam" sticks on the mug’s line (logged magnet_suggestion_accepted), and the offer is gone', mw2.join() === 'ask Sam' && !A.offer() && !offerEl() && evs('magnet_suggestion_accepted', x => x.id === 'loc:mug' && x.rule === 'S1' && x.via === 'tap').length === 1,
       mw2.join(' | ') + ' ' + JSON.stringify(evs('magnet_suggestion_accepted').map(x => [x.id, x.rule, x.via])) + ' offer ' + !!A.offer() + '/' + !!offerEl());
    // (Stage E, changed on purpose: "ask Sam" was a starter, so the tray only lit it for a moment; now it is a new tile at the
    // end of the tray, lit there, and it stays)
    ok('T2: after accepting, "ask Sam" joins the tray at its end (lit there), the hint says it can go on other lines, and nothing else in the tray moved', JSON.stringify(wordChipTexts()) === JSON.stringify(cs0.concat(['ask Sam'])) && !!madeTile('ask Sam') && madeTile('ask Sam').classList.contains('joined') &&
       /It is in the tray too: drag it onto another line\./.test(hint()) && fixedTiles().map(rect).join('|') === st0, hint() + ' | made: ' + wordChipTexts().join(', '));
    await ctrlZ();
    // (Stage E: the same undo step takes the new tile off the tray again)
    ok('T2: one Ctrl+Z takes the accepted magnet off again (off its line and off the tray), and the offer does not come back', !(loc('mug').words || []).length && !A.offer() && JSON.stringify(wordChipTexts()) === JSON.stringify(cs0), wordChipTexts().join(', '));

    // ================================================================ T2: S2, the person fixed the same line twice (usage)
    const nS = evs('magnet_suggested').length;
    A.moveObject('glasses', 'bedroom.bed'); await draw();
    const one = !A.offer();
    A.moveObject('glasses', 'bedroom.nightstand'); await draw();
    const o2 = A.offer();
    ok('T2 S2: after the second fix of the glasses line (its magnet moved twice) the robot offers "ask me first" (logged, rule S2)', one && !!o2 && o2.rule === 'S2' && o2.id === 'loc:glasses' && o2.face === 'ask me first' && evs('magnet_suggested').length === nS + 1 && evs('magnet_suggested', x => x.rule === 'S2' && x.trigger === 'usage' && /fixed twice/.test(x.why)).length === 1,
       o2 ? o2.why : 'none');
    ok('T2 S2: its reason: "You fixed this line twice. Ask you before I act on it?"', !!offerEl() && $('.offerwhy', offerEl()).textContent === 'You fixed this line twice. Ask you before I act on it?' && /I can ask you before I act on the glasses' line: tap the dashed magnet\./.test(mb.robotNow().text), mb.robotNow().text);
    const ob2 = offerBox();
    const lead2 = offerEl().classList.contains('lead');
    const touch2 = $$('#board .line').filter(l => lead2 || l.dataset.id !== 'loc:glasses').concat($$('#board .wordmags, #board .magnet, #board .heading')).filter(n => overlap(box(n), box($('.offertile', offerEl())), 1) || overlap(box(n), box($('.offerwhy', offerEl())), 1));
    // (on a narrow, crowded board there may be no free place for the reason: then it goes on a paper ground over the ends of
    // other lines, never over their names nor over the offer's own line; the magnet itself still touches nothing)
    const cover2 = offerEl().classList.contains('cover'), wq = box($('.offerwhy', offerEl())), tq2 = box($('.offertile', offerEl()));
    const fine2 = !touch2.length || (cover2 && innerWidth < 1400 && touch2.every(n => n.classList.contains('line') && !overlap(box(n), tq2, 1) && wq.left > box(n).left + box(n).width / 2));
    ok('T3: this offer too sits at the end of its line and touches nothing (at 1280 on a crowded board: its reason, on paper, covers only the ends of other lines)', atEnd(ob2) && fine2,
       ob2 && ('line ends ' + Math.round(ob2.line.right) + ', magnet ' + Math.round(ob2.tile.left) + '-' + Math.round(ob2.tile.right) + ', reason ' + ob2.place + (lead2 ? ', lead' : '') + (offerEl().classList.contains('cover') ? ', cover' : '') +
       (touch2.length ? ': ' + touch2.map(n => n.className + ' ' + (n.dataset.id || n.dataset.obj || n.textContent.slice(0, 20))).join('; ') : '')));
    // the eraser takes it away, for good this morning
    setTool('eraser'); await draw();
    const eq = box($('.offertile', offerEl()));
    firePT('pointerdown', eq.left + eq.width / 2 - ox, eq.top + eq.height / 2 - oy); firePT('pointerup', eq.left + eq.width / 2 - ox, eq.top + eq.height / 2 - oy); await wait(60); await draw();
    ok('T2: the eraser takes the offer away (logged magnet_suggestion_gone, erased) and nothing else changes', !A.offer() && !offerEl() && evs('magnet_suggestion_gone', x => x.id === 'loc:glasses' && x.gone === 'erased' && x.rule === 'S2').length === 1 && !(loc('glasses').words || []).length && !loc('glasses').erased);
    await key('h');
    A.moveObject('glasses', 'bedroom.bed'); await draw();
    ok('T2: a third fix of the glasses line does not offer it again this morning', !A.offer());
    // ten simulated minutes take an offer away; Enter accepts one
    A.moveObject('remote', 'living.sofa'); A.moveObject('remote', 'living.shelf'); await draw();
    const o3 = A.offer();
    K.runTo(o3.t + 10.1); await draw();
    ok('T2: ten simulated minutes take an offer away (logged magnet_suggestion_gone, ten minutes)', !!o3 && !A.offer() && !offerEl() && evs('magnet_suggestion_gone', x => x.id === 'loc:remote' && x.gone === 'ten minutes').length === 1, o3 && T(o3.t) + ' -> ' + T(S().w.t));
    A.moveObject('trash', 'kitchen.table'); A.moveObject('trash', 'kitchen.bin'); await draw();
    const o4 = A.offer(), cs4 = wordChipTexts(); if (offerEl()) { offerEl().focus(); offerEl().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await draw(); }
    ok('T2: the offer can be reached from the keyboard: Enter accepts it', !!o4 && (loc('trash').words || []).some(w => w.text === 'ask me first') && evs('magnet_suggestion_accepted', x => x.via === 'key').length === 1);
    // (Stage E, new) "ask me first" is a starter: accepting it adds no second tile; the starter is lit where it is
    ok('T2: an accepted offer the tray has already ("ask me first", a starter) adds no tile; the starter is lit where it is', JSON.stringify(wordChipTexts()) === JSON.stringify(cs4) && trayFaces().filter(f => f === 'ask me first').length === 1 && starter('ask me first').classList.contains('joined'), trayFaces().join(', '));
    ok('T2: every offer event says which rule, which line and why', evs('magnet_suggested').concat(evs('magnet_suggestion_accepted'), evs('magnet_suggestion_gone')).every(x => x.rule && x.id && x.why), evs('magnet_suggested').length + ' offered');
    ok('T3: the starters never moved (offers accepted, magnets made and taken back)', fixedTiles().map(rect).join('|') === keep4);
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'malleable');
}

// ================================================================== Stage E: the tray changes with use
// ?features=tray&cond=B|C&morning=0&offline=1&nobrief=1&noanim=1 (also &study=1, &look=classic, &starters=3, cond=A)
// A fresh tray holds two starters ("keep", "ask me first"), the "write a rule…" label and, in the new look, the words "the
// magnets you make or accept go here". "ask Sam" joins it at the end in three ways, each from a fresh tray (the way before is
// undone, then a fresh morning): (1) the robot's offer, tapped; (2) "me" on "ask me first" in the tray, then "Sam"; (3) the
// paper slip: "ask Sam", Enter. The starters and the label do not move. A magnet the tray has already is not added again: the
// tile that is there is lit. ?starters=3 gives the old tray, where "ask Sam" is a starter.
export async function featuresTray(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== '' && extra != null ? ' (' + extra + ')' : ''));
  await wait(300);
  window.__llm = await import('./llm.js');
  const all = [], L = window.__llm, hook = () => { L.session.events.push = function (...a) { all.push(...a); return Array.prototype.push.apply(this, a); }; };
  hook();                                        // (again after each fresh morning, which starts a new list)
  const evs = (type, f = () => true) => all.filter(x => x.type === type && f(x));
  const K = kit3(S), { A, mb, $, $$, draw, loc, hint, key, ctrlZ, tiles, faceText, madeTile, starter, clickTile, choose, pickBtn, pickBtns, typeSlip, enterSlip, openLabel, rect, memJ, box, overlap } = K;
  const CL = document.documentElement.dataset.look === 'classic', STUDY = QS.has('study'), CA = S().cond === 'A', S3 = QS.get('starters') === '3';
  const OFFERS = !CA && !STUDY && !CL && QS.get('suggest') !== '0';
  const fixed = () => tiles().filter(t => !t.classList.contains('made')).map(rect).join('|');      // the starters and the label
  const ph = () => $('#magtiles .trayph');
  const made = () => JSON.stringify(wordChipTexts());
  const lit = t => !!t && t.classList.contains('joined');
  const fresh = async () => { mb.fresh(S().cond, 0); L.session.id = ''; hook(); await wait(80); await draw(); };
  const tapOfferEl = async () => {               // a real tap on the dashed magnet (pointer events on the board)
    const tl = $('#board .offer .offertile'); if (!tl) return false;
    const q = box(tl), bb = box(B()), x = q.left + q.width / 2 - bb.left - B().clientLeft, y = q.top + q.height / 2 - bb.top - B().clientTop;
    firePT('pointerdown', x, y); firePT('pointerup', x, y); await wait(60); await draw(); return true;
  };
  const where2 = t => CL || (!!t && !!t.closest('.trow.r2'));      // the new look: in the second row, the row of the magnets you made or accepted
  try {
    if (CA) {
      ok('condition A: no board and no tray on the screen (the chat only); the tray behind it has the two starters', getComputedStyle(document.getElementById('tray')).display === 'none' && getComputedStyle(B()).display === 'none' &&
         JSON.stringify(trayFaces()) === JSON.stringify(['keep', 'ask me first', 'write a rule…']), trayFaces().join(' | '));
      result(out, 'tray'); return;
    }
    // ---------------------------------------------------------------- a fresh tray
    const want0 = S3 ? ['keep', 'ask me first', 'ask Sam', 'write a rule…'] : ['keep', 'ask me first', 'write a rule…'];
    ok('a fresh tray: ' + want0.join(', ') + (CL ? ' (the old look has no words for the empty row)' : ', and "the magnets you make or accept go here"'), JSON.stringify(trayFaces()) === JSON.stringify(want0) && tiles().map(faceText).join('|') === want0.join('|') && !wordChipTexts().length &&
       (CL ? !ph() : !!ph() && ph().textContent === 'the magnets you make or accept go here' && ph().offsetParent !== null), tiles().map(faceText).join(' | '));
    const f0 = fixed();
    if (!CL) ok('the starters and the label are on the first row, the words for the empty row on the second', tiles().every(t => !!t.closest('.trow.r1')) && !!ph().closest('.trow.r2'));

    if (S3) {                                      // ?starters=3: the old tray of stages 2 to D, kept for a comparison
      await clickTile(starter('ask me first'), '.val'); await choose(pickBtn(/^Sam$/));
      ok('?starters=3: "Sam" on "ask me first" gives "ask Sam", which the tray has already (a starter): no tile added, the starter is lit', made() === '[]' && lit(starter('ask Sam')) && hint() === '"ask Sam" is already in the tray. It is lit there.' && fixed() === f0, hint());
      if (OFFERS) {
        await wait(2700);
        await missMug(S, K);
        const o = A.offer();
        await tapOfferEl();
        ok('?starters=3: accepting the robot\'s "ask Sam" sticks it and adds no tile (it is a starter); the starter is lit; the empty row keeps its words', !!o && o.face === 'ask Sam' && (loc('mug').words || []).some(w => w.text === 'ask Sam') && made() === '[]' && lit(starter('ask Sam')) && !!ph() && fixed() === f0, made());
      }
      result(out, 'tray'); return;
    }

    // ---------------------------------------------------------------- way 1: the robot's offer, tapped (not in a study, in A, in the old look)
    if (OFFERS) {
      await missMug(S, K);
      const o1 = A.offer(), u0 = (S().undo || []).length;
      await tapOfferEl();
      const t1 = madeTile('ask Sam');
      ok('way 1, the offer: a tap sticks "ask Sam" on the mug\'s line, and a tile "ask Sam" is now at the end of the tray, lit, where the words of the empty row were', !!o1 && o1.face === 'ask Sam' && (loc('mug').words || []).map(w => w.text).join() === 'ask Sam' &&
         made() === '["ask Sam"]' && lit(t1) && tiles()[tiles().length - 1] === t1 && where2(t1) && !ph(), (o1 ? o1.face : 'no offer') + ' | tray ' + trayFaces().join(', '));
      ok('way 1: the hint says it is in the tray too; the starters and the label did not move; logged tray_add (offer)', hint() === '"ask Sam" is on the mug\'s line. It is in the tray too: drag it onto another line. Ctrl+Z takes it back.' && fixed() === f0 &&
         evs('tray_add', x => x.face === 'ask Sam' && x.how === 'offer').length === 1, hint());
      const tb = box(t1), trb = box(document.getElementById('tray')), fs = parseFloat(getComputedStyle($('.wordmag', t1)).fontSize);
      ok('way 1: the new tile is whole, inside the tray, over nothing, and as big as the starters (' + fs + ' px)', tb.left >= trb.left && tb.right <= trb.right && tb.top >= trb.top && tb.bottom <= trb.bottom && $('.wordmag', t1).scrollWidth <= $('.wordmag', t1).clientWidth + 1 &&
         !['undo', 'help', 'hint'].some(id => overlap(tb, box(document.getElementById(id)), 1)) && fs === parseFloat(getComputedStyle($('.wordmag', starter('keep'))).fontSize), [tb.left, tb.top, tb.right, tb.bottom].map(Math.round).join(','));
      ok('way 1: stuck and added in one undo step', (S().undo || []).length === u0 + 1);
      await wait(2700); await draw();
      ok('way 1: the tile stays after the flash', !!madeTile('ask Sam') && !lit(madeTile('ask Sam')) && made() === '["ask Sam"]');
      // the keyboard: M takes "keep"; every tile has its place in the Tab order (the new one last); Enter on it picks it up
      const foc = $$('#magtiles .mtile').filter(t => t.tabIndex === 0);
      await key('m'); const km = JSON.stringify(magnetInHand()) + '|' + starter('keep').classList.contains('on'); await key('Escape');
      const t1b = madeTile('ask Sam'); t1b.focus(); t1b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await draw();
      const ke = magnetInHand();
      ok('keyboard: key M takes "keep"; Tab reaches every tile, in order, the new one last; Enter on it picks "ask Sam" up', km === '{"verb":"keep","value":null}|true' && foc.length === tiles().length && foc.map(faceText).join('|') === 'keep|ask me first|write a rule…|ask Sam' &&
         !!ke && ke.verb === 'ask' && ke.value === 'Sam' && madeTile('ask Sam').classList.contains('on'), km + ' | ' + foc.map(faceText).join('|') + ' | ' + JSON.stringify(ke));
      await key('Escape'); await key('h');
      await ctrlZ();
      ok('way 1: one Ctrl+Z takes the magnet off the line and the tile off the tray: the tray is fresh again', !(loc('mug').words || []).length && made() === '[]' && !!ph() && fixed() === f0, made());
      await fresh();
    }

    // ---------------------------------------------------------------- way 2: "me" on "ask me first" in the tray, then "Sam" (decision 3)
    ok('a fresh morning' + (OFFERS ? ' after way 1' : '') + ': the tray is as it was', JSON.stringify(trayFaces()) === JSON.stringify(want0) && (CL || !!ph()) && fixed() === f0, trayFaces().join(' | '));
    const memW = memJ();
    await clickTile(starter('ask me first'), '.val');
    const who = pickBtns().map(b => b.textContent).join();
    await choose(pickBtn(/^Sam$/));
    const t2 = madeTile('ask Sam');
    ok('way 2, the picker: "me" on "ask me first" in the tray asks who? (me, Sam); "Sam" makes a new tile "ask Sam" at the end of the tray, lit; "ask me first" stays as it was', who === 'me,Sam' && made() === '["ask Sam"]' && lit(t2) && tiles()[tiles().length - 1] === t2 && where2(t2) && (CL || !ph()) &&
       JSON.stringify(trayFaces().slice(0, 3)) === JSON.stringify(['keep', 'ask me first', 'write a rule…']) && hint() === 'A new magnet "ask Sam" is at the end of the tray. "ask me first" stays as it was. Ctrl+Z takes it back.', who + ' | ' + hint());
    ok('way 2: the starters and the label did not move; nothing changed on the board' + (CL ? '' : '; the focus is back on "me" of "ask me first"'), fixed() === f0 && memJ() === memW && (CL || document.activeElement === $('.val', starter('ask me first'))), CL ? '' : document.activeElement && (document.activeElement.className + ' ' + document.activeElement.textContent.slice(0, 30)));
    await wait(2700); await draw();
    await clickTile(starter('ask me first'), '.val'); await choose(pickBtn(/^Sam$/));
    ok('way 2 again: the tray has "ask Sam" already: no second tile; the one there is lit, and the hint says so', made() === '["ask Sam"]' && lit(madeTile('ask Sam')) && hint() === '"ask Sam" is already in the tray. It is lit there.', made() + ' | ' + hint());
    await ctrlZ();
    ok('way 2: one Ctrl+Z takes the tile off again: the tray is fresh', made() === '[]' && (CL || !!ph()) && fixed() === f0, made());
    await fresh();

    // ---------------------------------------------------------------- way 3: the paper slip
    await openLabel(); await typeSlip('ask Sam'); await enterSlip();
    const t3 = madeTile('ask Sam'), h3 = magnetInHand();
    ok('way 3, the paper slip: "ask Sam", Enter: the magnet is in hand, and a tile "ask Sam" is at the end of the tray, lit', !!h3 && h3.verb === 'ask' && h3.value === 'Sam' && made() === '["ask Sam"]' && lit(t3) && tiles()[tiles().length - 1] === t3 && where2(t3) && (CL || !ph()) &&
       /^"ask Sam" is in your hand and in the tray\./.test(hint()) && evs('tray_add', x => x.face === 'ask Sam' && x.how === 'typed').length === 1,
       made() + ' | ' + hint() + ' | in hand ' + JSON.stringify(h3) + ' lit ' + lit(t3) + ' last ' + (tiles()[tiles().length - 1] === t3) + ' row ' + where2(t3) + ' words ' + !!ph() + ' logged ' + evs('tray_add', x => x.face === 'ask Sam').map(x => x.how).join());
    ok('way 3: the starters and the label did not move', fixed() === f0);
    await key('h');

    // ---------------------------------------------------------------- an accepted offer of a magnet the tray has already
    if (OFFERS) {
      await wait(2700); await draw();
      await missMug(S, K);
      const o = A.offer(), c0 = made();
      await tapOfferEl();
      ok('the robot\'s "ask Sam" accepted when the tray has it already (made on the slip): it sticks on the line; no second tile; the tile there is lit', !!o && o.face === 'ask Sam' && (loc('mug').words || []).some(w => w.text === 'ask Sam') && made() === c0 && c0 === '["ask Sam"]' && lit(madeTile('ask Sam')) && fixed() === f0, made());
      await wait(2700); await draw();
      A.moveObject('keys', 'bedroom.bed'); A.moveObject('keys', 'entrance.hook'); await draw();
      const o2 = A.offer(), c2 = made(), u2 = (S().undo || []).length;
      await tapOfferEl();
      ok('the robot\'s "ask me first" accepted (a starter): no tile added; the starter is lit where it is', !!o2 && o2.face === 'ask me first' && (loc('keys').words || []).some(w => w.text === 'ask me first') && made() === c2 && trayFaces().filter(f => f === 'ask me first').length === 1 && lit(starter('ask me first')) && fixed() === f0 && (S().undo || []).length === u2 + 1, (o2 ? o2.face : 'no offer') + ' | ' + trayFaces().join(', '));
      await ctrlZ();
      ok('Ctrl+Z after it: the magnet is off the keys line; the tray is unchanged', !(loc('keys').words || []).length && made() === c2);
      // (Stage E, Change 2) the demo's laptop: "ask Sam" dragged from the made row onto the laptop's line, Sam moves the laptop
      // at 10:15; after Sam's answer the "Robot now" line says the answer once, then the robot goes to the nightstand
      await fresh();
      await K.dragTile(madeTile('ask Sam'), K.linePt('loc:laptop')); await key('h');
      const onLap = (loc('laptop').words || []).map(w => w.text).join();
      K.runTo(H(10, 15)); await houseDrag('laptop', 'bedroom.nightstand'); await draw();
      const seen = [], lapT = K.ord(e => e.obj === 'laptop');
      K.runTo(H(10, 45), () => { const t = (mb.robotNow() || {}).text || ''; if (seen[seen.length - 1] !== t) seen.push(t); return !!lapT && !!lapT.done; });
      const once = 'Sam answered "It is on the nightstand" (your magnet "ask Sam").', iOnce = seen.indexOf(once), iGo = seen.findIndex((t, i) => i > iOnce && /Going to the nightstand/.test(t));
      ok('"Robot now" after Sam\'s answer: "' + once + '" alone (no second sentence saying it again), then the robot goes to the nightstand', onLap === 'ask Sam' && iOnce >= 0 && iGo > iOnce && !seen.some(t => / answered "/.test(t) && / said where /.test(t)) && !!lapT.done,
         onLap + ' | ' + seen.filter(t => /answered|nightstand/.test(t)).join(' // '));
    } else ok('no offers here (' + (STUDY ? 'study=1' : CL ? 'look=classic' : 'suggest=0') + '): "ask Sam" joins the tray by the picker and the paper slip only', !A.offer() && !$('#board .offer'));
  } catch (err) { ok('no script error', false, err && (err.stack || err.message)); }
  result(out, 'tray');
}

// ================================================================== the stage 3 screenshots
export async function figureMalleable(S) {
  const shot = QS.get('s3fig') || 'tray';
  await wait(300);
  window.__llm = await import('./llm.js');
  const K = kit3(S), { A, $, draw, ld, tap, key, starter, clickTile, dragTile, linePt, typeSlip, enterSlip, openLabel, make } = K;
  // (Stage E: "ask Sam" is made first, with "me" → "Sam" on "ask me first" in the tray)
  const tileOf = async face => face === 'ask Sam' ? K.ensureSam() : starter(face);
  const stickTo = async (face, id) => { await K.dragTile(await tileOf(face), linePt(id)); };
  if (shot === 'sentences') {                     // not a picture: what each magnet says on a where line, on a to-do and in the tray, stuck for real (then undone)
    const lap = K.ord(e => e.obj === 'laptop'), rows = [], said = async (id, m) => {
      const pv = A.previewSentence(id, m); if (!pv || !pv.ok) return 'does not stick: ' + (pv && pv.reason);
      const r = A.stickSentence(id, m, 'test'); await draw(); if (!r || !r.ok) return 'refused: ' + (r && r.reason);
      const s = A.magnetSay(id, m.verb === 'keep' && m.value == null ? 'pin' : 0).say; await K.ctrlZ(); return s + (s === (pv.say || pv.text) ? '' : ' [preview: ' + (pv.say || pv.text) + ']');
    };
    for (const m of EXAMPLE_SENTENCES) rows.push(faceOf(m) + '\n   where line (mug): ' + await said('loc:mug', m) + '\n   to-do (laptop to the bed): ' + await said(lap.id, m) + '\n   tray / slip: ' + sayGeneric(m).say + ' (' + sayGeneric(m).on + ')');
    result(rows, 'sentences'); document.title = 'figure ready'; return;
  }
  if (shot === 'tray') { /* the tray at rest */ }
  else if (shot === 'preview') { await dragTile(await tileOf('ask Sam'), linePt('loc:mug'), { hold: true }); }
  else if (shot === 'verbs') { await stickTo('ask Sam', 'loc:mug'); await key('h'); await K.wait?.(0); const u = K.unit('loc:mug'); if (u) await tap($('.caret', u)); }
  else if (shot === 'slip') { await openLabel(); await K.tapLine('loc:mug'); await typeSlip(QS.get('words') || 'look in bedroom first'); }
  else if (shot === 'slipfree') { await openLabel(); await tap(ld('time:630')); }
  else if (shot === 'slipno') { await openLabel(); await typeSlip(QS.get('words') || 'make coffee'); }
  else if (shot === 'made') { await make('look in the bedroom first'); await key('h'); await make('check at 10:40'); await key('h'); }
  else if (shot === 'full') { for (const f of ['look in the bedroom first', 'keep until 10:30', 'Sam does it', 'wait for me', 'check at 10:40', 'in the bedroom now']) { await make(f); await key('h'); if (QS.get('dbg')) console.log('after ' + f + ': ' + wordChipTexts().join('|') + ' tray ' + Math.round(document.getElementById('tray').getBoundingClientRect().right)); } }
  else if (shot === 's1' || shot === 'accepted') {
    await missMug(S, K);
    if (shot === 'accepted') { tapOffer(); }
  } else if (shot === 's2') { A.moveObject('keys', 'bedroom.bed'); A.moveObject('keys', 'entrance.hook'); }
  else if (shot === 's2late') {                   // the board of the test's second offer: the mug missed, the keys fixed twice, then the glasses
    await missMug(S, K); A.moveObject('keys', 'bedroom.bed'); A.moveObject('keys', 'entrance.hook'); await draw(); tapOffer(); await draw(); await K.ctrlZ();
    A.moveObject('glasses', 'bedroom.bed'); await draw(); A.moveObject('glasses', 'bedroom.nightstand');
  }
  else if (shot === 'pulse') {                    // the mug's offer accepted; the robot asks Sam and the magnet pulses
    await missMug(S, K); tapOffer();
    K.runTo(S().w.t + 3, () => !!document.querySelector('#board .wordmags[data-id="loc:mug"] .wordmag.acted') || (S().magActed && S().w.t - S().magActed.t < 1));
  }
  await draw(); await wait(120); await draw();
  if (QS.get('dbg')) {                            // the boxes of the tray and of what is beside it (for fixing the layout)
    const bx = el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(','); };
    result(['tray ' + bx(document.getElementById('tray')), ...[...document.querySelectorAll('#housewrap > *')].map(e => e.id + ' ' + (e.offsetParent ? bx(e) : 'hidden')), 'made ' + [...document.querySelectorAll('#magtiles .mtile.made')].map(bx).join(' | '), 'client ' + document.documentElement.clientWidth], 'dbg');
  }
  document.title = 'figure ready';
}
