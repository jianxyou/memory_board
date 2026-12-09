// ?features=views (12/06, Part D, agent S3): several views of one memory. The views: L the where list, S the sketch, T the
// to-dos, H the house panel. The tests drive the page with synthetic pointer events, as selftest.js does, and check every
// direction in which the views are linked (deepen_1206/views_matrix.md names each test). Offline: no model call.
//   run lines (run_tests.sh): views, views-B, views-god, views-god0, views-study, views-sync
// ?viewsfig=...: sets the page up for one screenshot (deepen_1206/shots/D_*.png).
import { setTool, where, planPoint, planRect, planText, scrubTo } from './board.js';
import { SPOTS, OBJECTS, ROOMS, fmt, roomCenter } from './world.js';

const QS = new URLSearchParams(location.search);
const B = () => document.getElementById('board');
const wait = ms => new Promise(r => setTimeout(r, ms));
const line = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
const origin = () => { const r = B().getBoundingClientRect(); return [r.left + B().clientLeft, r.top + B().clientTop]; };
// a pointer event at board point (x, y); o.type: 'mouse' (default), 'touch', 'pen'
function fire(type, x, y, o = {}, target) {
  const [ox, oy] = origin();
  const ev = new PointerEvent(type, { bubbles: true, cancelable: true, clientX: ox + x, clientY: oy + y, pointerId: o.id || 5, isPrimary: true, button: 0, pointerType: o.type || '', pressure: 0.5 });
  (target || (type === 'pointerup' ? window : document.elementFromPoint(ox + x, oy + y)) || B()).dispatchEvent(ev);
}
async function stroke(pts, o = {}, target) {
  fire('pointerdown', ...pts[0], o, target);
  for (const p of pts.slice(1)) fire('pointermove', ...p, o);
  fire('pointerup', ...pts[pts.length - 1], o);
  await wait(40);
}
const waitUntil = async (f, ms = 8000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(50); return f(); };
const result = (out, name) => { const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n'); document.body.appendChild(res); document.title = name + ' ' + (out.every(x => x.startsWith('PASS')) ? 'ok' : 'FAILED'); };

// what every block needs: the memory, drawing, pointing at things in each view
function kit(S) {
  const mb = window.__mb, A = window.__actions;
  const find = f => S().mem.entries.find(f), loc = o => find(e => e.kind === 'loc' && e.obj === o), ord = f => find(e => e.kind === 'order' && f(e));
  const draw = async () => { mb.draw(); await wait(30); };
  const runTo = async (t, f) => { while (S().w.t < t) { mb.advance(0.05); if (f && f()) break; } await draw(); };
  const lineEl = id => document.querySelector('#board .line[data-id="' + id + '"]');
  const magEl = o => document.querySelector('#board .magnet[data-obj="' + o + '"]');
  const magAt = o => { const r = magEl(o).getBoundingClientRect(), [ox, oy] = origin(); return [r.left + r.width / 2 - ox, r.top + r.height / 2 - oy]; };
  const house = () => document.querySelector('#house svg');
  const thing = o => document.querySelector('#house [data-obj="' + o + '"]');
  // pointing: at a line of the board (its first words), at a thing's magnet on the sketch, at a thing in the house, at nothing
  const pointLine = async id => { const L = where(id); fire('pointermove', L.x + 16, L.y + L.h / 2); await draw(); };
  const pointMag = async o => { const [x, y] = magAt(o); fire('pointermove', x, y, {}, magEl(o)); await draw(); };
  const pointThing = async o => { thing(o).querySelector('circle').dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await wait(40); await draw(); };
  const pointAway = async () => { fire('pointermove', 4, 4, {}, B()); house().dispatchEvent(new PointerEvent('pointerleave')); await wait(30); await draw(); };
  const lit = { line: id => !!lineEl(id) && lineEl(id).classList.contains('hl'), mag: o => magEl(o).classList.contains('hl'),
                ring: () => !!document.querySelector('#house .hp-ring'), ringOn: o => { const rg = document.querySelector('#house .hp-ring'), c = thing(o) && thing(o).querySelectorAll('circle')[1]; return !!rg && !!c && Math.abs(rg.getAttribute('cx') - c.getAttribute('cx')) < 0.01 && Math.abs(rg.getAttribute('cy') - c.getAttribute('cy')) < 0.01; } };
  // as Sam: press a thing in the house, drag it to a place, let go
  const houseDrag = async (obj, spot) => {
    const hs = house(), g = thing(obj); if (!hs || !g) return false;
    const r = g.querySelectorAll('circle')[1].getBoundingClientRect(), p = new DOMPoint(SPOTS[spot].x, SPOTS[spot].y).matrixTransform(hs.getScreenCTM());
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
    g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x0, clientY: y0, pointerId: 3, button: 0 }));
    for (let k = 1; k <= 8; k++) window.dispatchEvent(new PointerEvent('pointermove', { clientX: x0 + (p.x - x0) * k / 8, clientY: y0 + (p.y - y0) * k / 8, pointerId: 3 }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: p.x, clientY: p.y, pointerId: 3 }));
    await wait(60); await draw(); return true;
  };
  // with the hand (or a marker): press a thing's magnet on the sketch and drag it to a place
  const magDrag = async (obj, spot) => { const from = magAt(obj), to = planPoint(spot); await stroke(line(from, to), {}, magEl(obj)); await draw(); };
  const ghosts = () => [...document.querySelectorAll('#house .hp-ghostdot')].map(c => c.dataset.ghost);
  // the plain line under the house: its sentences (without the two small marks in front of them), or null when it is not shown
  const truth = () => { const el = document.querySelector('#house .truthline'); return el && !el.hidden && getComputedStyle(el).display !== 'none' ? [...el.querySelectorAll('span')].map(sp => sp.lastChild.textContent).join(' ') : null; };
  // the errand drawn on the sketch: where its dotted line starts, where its ring is, how many points the line has
  const errand = () => {
    const tx = [...document.querySelectorAll('#board svg text')].find(x => /^(this to-do|next|if you)/.test(x.textContent)), g = tx ? tx.parentNode : null;
    const pl = g && g.querySelector('polyline'), ring = g && g.querySelector('circle');
    const pts = pl ? pl.getAttribute('points').trim().split(/\s+/).map(q => q.split(',').map(Number)) : [];
    return { from: pts[0] || null, to: ring ? [+ring.getAttribute('cx'), +ring.getAttribute('cy')] : null, n: pts.length };
  };
  const toBoard = (x, y) => { const [X0, Y0, PW, PH] = planRect(); return [X0 + x / 100 * PW, Y0 + y / 70 * PH]; };
  const robotAt = () => toBoard(S().w.robot.x, S().w.robot.y);
  const inRoom = (o, room) => { const R = ROOMS[room], a = toBoard(R.x, R.y), b = toBoard(R.x + R.w, R.y + R.h), [x, y] = magAt(o); return x >= a[0] && x <= b[0] && y >= a[1] && y <= b[1]; };
  const boardText = () => [...document.querySelectorAll('#board .line')].map(el => el.textContent).join(' | ');
  return { mb, A, find, loc, ord, draw, runTo, lineEl, magEl, magAt, house, thing, pointLine, pointMag, pointThing, pointAway, lit, houseDrag, magDrag, ghosts, truth, errand, robotAt, inRoom, boardText };
}

// ?viewsfig=sam|keys|todo|plants|several|scrub|clock|help (with cond, morning, noanim as wanted; todo takes thing=laptop|laundry|mug): one picture each
export async function figureViews(S) {
  const shot = QS.get('viewsfig') || 'sam', K = kit(S);
  await wait(300); await K.draw();
  if (shot === 'demo1207') return demo1207(S, K);   // 12/07 night, Stage D: the 12/09 class demo in the presenter's order (below)
  if (shot === 'sam' || shot === 'keys') {       // free play: Sam has moved the keys; then (keys) the keys line is pointed at
    await K.houseDrag('keys', 'bedroom.bed');
    if (shot === 'keys') await K.pointLine('loc:keys');
  } else if (shot === 'todo') {                  // pointing at a to-do: its own errand on the sketch
    await K.pointLine(K.ord(e => e.obj === (QS.get('thing') || 'laptop')).id);
  } else if (shot === 'plants') {                // pointing at a to-do with no thing: the way to its place
    await K.pointLine(K.ord(e => e.verb === 'water').id);
  } else if (shot === 'several') {               // three things in other places than the board says, one the board has no place for
    await K.houseDrag('keys', 'bedroom.bed'); await K.houseDrag('mug', 'kitchen.table'); await K.houseDrag('remote', 'living.sofa');
    K.A.strike('loc:glasses'); await K.draw();
  } else if (shot === 'scrub') {                 // the now magnet dragged ahead: the three regions at that time
    await K.runTo(9 * 60 + 50); scrubTo(+(QS.get('at') || 10 * 60 + 35));
  } else if (shot === 'help') {                  // the help sheet open (its now magnet row was changed for D4)
    document.getElementById('help').click();
  } else if (shot === 'clock') {                 // the board at a later time of the morning (until=minutes since midnight), nobody touching it
    await K.runTo(+(QS.get('until') || 10 * 60 + 10));
  } else if (shot === 'demo3') {                 // 12/06 demo check: a "Sam" magnet on the mug line, then Sam moves the mug, then
    // the clock runs; a trace of what the robot does is written into <pre id="selftest"> (nomag=1: the same without the magnet)
    const out = [], m = () => K.loc('mug'), mo = () => K.ord(e => e.obj === 'mug');
    const say = () => { const e = m(), o = mo(), a = K.A.asksOther ? K.A.asksOther() : [];
      return [Math.floor(S().w.t / 60) + ':' + String(Math.floor(S().w.t % 60)).padStart(2, '0'), 'line=' + (e.spot || '?') + '/' + e.source + ' conf=' + K.mb.conf(e).toFixed(2),
              'real=' + S().w.objects.mug, 'todo=' + (o ? (o.done ? 'done' : o.failed ? 'failed' : o.erased ? 'erased' : 'open') : '-'),
              'asks=' + a.map(q => q.status + (q.answer ? ':' + q.answer : '')).join(','), 'stickies=' + S().stickies.length,
                 'rob=' + Math.round(S().w.robot.x) + ',' + Math.round(S().w.robot.y) + (S().w.robot.say ? '(' + S().w.robot.say + ')' : '')].join(' '); };
    if (QS.get('act1')) { K.A.demonstrate('trash', 'entrance.door'); await K.runTo(H(9, +(QS.get('act1to') || 53))); out.push('after act 1: ' + say()); }
    if (QS.get('gesture') !== 'old') {
      // 12/07 (Part M, stage 2): the demo's third act the new way. Paused: as Sam, drag the mug in the house to the bed; then
      // drag "ask Sam" from the tray onto the mug's where line (one drag), and let the clock run. nomag=1: the same morning with
      // no magnet. pv=1: stop with the magnet held over the line (the preview, for a screenshot). stopat=H:MM: stop the clock
      // there (a screenshot of that moment). The trace adds the "Robot now" line, the robot's bubble, the magnet's pulse, the
      // house panel's line, and every magnet_acted.
      // 12/07 (stage 3, Job 3): run=A (the drag above), run=B (no magnet; the robot's offer is tapped when it appears; then, at
      // 10:20, Sam moves the laptop to the kitchen table; laptopmag=1: right after the offer is accepted, "ask Sam" is dragged
      // from the tray onto the laptop's line), run=C (no drag: "look in the bedroom first" typed on the paper slip, then stuck
      // on the mug's line by a click). nomag=1 is the old name of a run with no magnet and no offer taken.
      const run = QS.get('run') || (QS.get('nomag') ? 'none' : 'A');
      const L = await import('./llm.js'), ev0 = L.session.events.length;
      const evAll = [], BD = await import('./board.js');      // every event of the run, with its simulated time (llm.js empties its list every two seconds)
      L.session.events.push = function (...a) { for (const x of a) evAll.push(Object.assign({ _t: S().w.t }, x)); return Array.prototype.push.apply(this, a); };
      const hintT = () => document.getElementById('hint').textContent, T = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'), Tm = T;
      const [ox, oy] = origin();
      // (Stage E) "ask Sam" is no longer a starter: its tile is found by its words; when the tray does not have it, it is made
      // the shortest way first ("me" on "ask me first" in the tray, then "Sam")
      const trayTile = face => [...document.querySelectorAll('#magtiles .mtile:not(.label)')].find(t => t.textContent.replace(/▾/g, '').replace(/\s+/g, ' ').trim() === face);
      const makeSam = async () => {
        if (trayTile('ask Sam')) return;
        const v = trayTile('ask me first').querySelector('.val'), r = v.getBoundingClientRect(), c = [r.left + r.width / 2, r.top + r.height / 2];
        v.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: c[0], clientY: c[1], pointerId: 5, button: 0 }));
        window.dispatchEvent(new PointerEvent('pointerup', { clientX: c[0], clientY: c[1], pointerId: 5 })); await wait(60); await K.draw();
        const b = [...document.querySelectorAll('.mpick button')].find(x => x.textContent === 'Sam'); if (b) b.click(); await wait(70); await K.draw();
        out.push('"ask Sam" made first ("me" on "ask me first" in the tray, then "Sam"): tray ' + BD.trayFaces().join(', '));
      };
      const dragStarter = async (face, id) => {  // one drag of a tray magnet onto a line; returns what the board showed before letting go
        if (face === 'ask Sam') await makeSam();
        const tile = trayTile(face), tr = tile.getBoundingClientRect(), Lm = where(id);
        const a = [tr.left + tr.width / 2, tr.top + tr.height / 2], b = [ox + Lm.x + 30, oy + Lm.y + 11];
        tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: a[0], clientY: a[1], pointerId: 5, button: 0 }));
        for (let k = 1; k <= 12; k++) window.dispatchEvent(new PointerEvent('pointermove', { clientX: a[0] + (b[0] - a[0]) * k / 12, clientY: a[1] + (b[1] - a[1]) * k / 12, pointerId: 5 }));
        await K.draw();
        const pvEl = document.querySelector('#board .wordmags[data-id="' + id + '"] .munit.pv');
        const seen = { pv: pvEl ? pvEl.textContent : '(none)', marks: [...document.querySelectorAll('#board .rmark')].map(x => x.textContent).join('; '), hint: hintT() };
        return { seen, drop: async () => { window.dispatchEvent(new PointerEvent('pointerup', { clientX: b[0], clientY: b[1], pointerId: 5 })); await K.draw(); } };
      };
      await K.houseDrag('mug', QS.get('to') || 'bedroom.bed'); out.push('Sam moved the mug: ' + say());
      if (run === 'A') {
        const d = await dragStarter('ask Sam', 'loc:mug');
        out.push('preview before the drop: ' + d.seen.pv + ' | marks: ' + d.seen.marks + ' | hint: ' + d.seen.hint);
        if (QS.get('pv')) { document.title = 'demo3 shot'; return; }
        await d.drop();
        const w0 = (m().words || [])[0];
        out.push('dropped: ' + JSON.stringify(w0 ? { face: w0.text, key: w0.effect, via: (evAll.filter(x => x.type === 'magnet').pop() || {}).via } : null) + ' (one drag, nothing else)');
        out.push('hint after the drop: ' + hintT());
      } else if (run === 'C') {
        const lab = document.querySelector('#magtiles .mtile.label'), lr = lab.getBoundingClientRect();
        lab.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: lr.left + 9, clientY: lr.top + lr.height / 2, pointerId: 5, button: 0 }));
        window.dispatchEvent(new PointerEvent('pointerup', { clientX: lr.left + 9, clientY: lr.top + lr.height / 2, pointerId: 5 })); await K.draw();
        const inp = document.querySelector('.slip input'); inp.value = QS.get('words') || 'look in the bedroom first'; inp.dispatchEvent(new Event('input', { bubbles: true })); await K.draw();
        const sl = q => (document.querySelector('.slip ' + q) || {}).textContent || '';
        out.push('slip: "' + inp.value + '" reads as [' + sl('.slipface') + '] | ' + sl('.slipsay') + ' | ' + sl('.slipon') + ' | ' + sl('.sliptip'));
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(120); await K.draw();
        out.push('after Enter: in hand ' + JSON.stringify(BD.magnetInHand()) + ' | tray ' + BD.trayFaces().join(', ') + ' | hint: ' + hintT());
        const Lm = where('loc:mug'); fire('pointermove', Lm.x + 30, Lm.y + 11); await K.draw();
        const pvEl = document.querySelector('#board .wordmags[data-id="loc:mug"] .munit.pv');
        out.push('preview over the mug\'s line: ' + (pvEl ? pvEl.textContent : '(none)') + ' | marks: ' + [...document.querySelectorAll('#board .rmark')].map(x => x.textContent).join('; ') + ' | hint: ' + hintT());
        fire('pointerdown', Lm.x + 30, Lm.y + 11); fire('pointerup', Lm.x + 30, Lm.y + 11); await wait(60); await K.draw();
        const w0 = (m().words || [])[0];
        out.push('stuck: ' + JSON.stringify(w0 ? { face: w0.text, key: w0.effect } : null) + ' | hint: ' + hintT() + ' | its sentence: ' + (K.A.magnetSay ? K.A.magnetSay('loc:mug', 0).say : ''));
        setTool('hand'); await K.draw();
      }
      // what is followed through the run: each thing the robot misses (mug; laptop in run B), the notes to you, the bubbles
      const objs = run === 'B' ? ['mug', 'laptop'] : ['mug'];
      const fol = Object.fromEntries(objs.map(o => [o, { miss: null, asks: [], pick: null, done: null }]));
      const notes = new Map(), bubbles = [];
      let offerDone = false, laptopMoved = false, offerSeen = null, lastBub = '';
      let last = '', lastNow = '';
      const stop = QS.get('stopat') ? (([h, mm]) => H(+h, +mm))(QS.get('stopat').split(':')) : null;
      while (S().w.t < H(10, +(QS.get('until10') || 50))) {
        K.mb.advance(0.25);
        if (stop != null && S().w.t >= stop) { await K.draw(); document.title = 'demo3 shot'; return; }
        const s = say(), k = s.slice(s.indexOf(' ') + 1).replace(/ conf=[\d.]+/, '').replace(/rob=-?\d+,-?\d+/, '');      // a new row when something other than the robot's place or the line's fading changes
        const rn = window.__mb.robotNow ? window.__mb.robotNow() : null, nowT = rn ? rn.text : '';
        if (k !== last) { await K.draw(); out.push(s + ' house="' + (K.truth() || '') + '"' + (document.querySelector('#board .wordmag.acted') ? ' PULSE' : '')); last = k; }
        if (nowT !== lastNow) { out.push('   robot now: ' + nowT); lastNow = nowT; }
        const bub = S().w.robot.say || ''; if (bub && bub !== lastBub) bubbles.push(T(S().w.t) + ' "' + bub + '"'); lastBub = bub;
        for (const st of S().stickies) if (!notes.has(st.id)) notes.set(st.id, T(S().w.t) + ' ' + (st.question || st.text || '').replace(/\s+/g, ' '));
        for (const q of (S().asksOther || [])) { const f = fol[q.obj]; if (f && !f.asks.some(x => x.id === q.id)) f.asks.push(q); }
        for (const x of evAll) if (!x._seen) {
          x._seen = 1;
          if (x.type === 'magnet_acted') out.push('   magnet_acted ' + JSON.stringify({ id: x.id, key: x.key, face: x.face, what: x.what }));
          if (/^magnet_sugg/.test(x.type)) out.push('   ' + x.type + ' ' + JSON.stringify({ id: x.id, rule: x.rule, face: x.face, via: x.via, gone: x.gone }));
          if (x.type === 'robot_saw' && x.what === 'missing' && fol[x.obj] && !fol[x.obj].miss) fol[x.obj].miss = x._t;
          if (x.type === 'robot_picked' && fol[x.obj] && !fol[x.obj].pick && x._t > H(9, 53)) fol[x.obj].pick = x._t;
          if (x.type === 'robot_done') { const o = objs.find(z => K.ord(e => e.obj === z && e.id === x.id)); if (o && !fol[o].done) fol[o].done = x._t; }
        }
        // run B: the offer is tapped half a minute after it appears; at 10:20 Sam moves the laptop
        if (run === 'B' && !offerDone && K.A.offer && K.A.offer()) {
          const o = K.A.offer();
          if (!offerSeen) { await K.draw(); offerSeen = o.t; out.push('   OFFER at ' + Tm(o.t) + ': [' + o.face + '] "' + (document.querySelector('#board .offer .offerwhy') || {}).textContent + '" on ' + o.id + ' | robot now: ' + nowT); }
          if (S().w.t >= offerSeen + 0.5) {
            offerDone = true; await K.draw();
            const tl = document.querySelector('#board .offer .offertile'), q = tl.getBoundingClientRect(), x = q.left + q.width / 2 - ox, y = q.top + q.height / 2 - oy;
            fire('pointerdown', x, y, {}, tl); fire('pointerup', x, y); await wait(60); await K.draw();
            const st = trayTile('ask Sam');
            out.push('   TAPPED at ' + T(S().w.t) + ': mug line magnets ' + JSON.stringify((m().words || []).map(w => w.text)) + ' | hint: ' + hintT() + ' | tray: "ask Sam" tile ' + (!st ? 'missing' : (st.classList.contains('made') ? 'made, ' : 'starter, ') + (st.classList.contains('joined') ? 'lit (joined)' : 'not lit')) + ', tray ' + BD.trayFaces().join(', '));
            if (QS.get('laptopmag')) {
              const d = await dragStarter('ask Sam', 'loc:laptop'); await d.drop();
              out.push('   then "ask Sam" dragged from the tray onto the laptop\'s line: preview "' + d.seen.pv + '" | laptop line magnets ' + JSON.stringify((K.loc('laptop').words || []).map(w => w.text)) + ' | hint: ' + hintT());
            }
          }
        }
        if (run === 'B' && !laptopMoved && S().w.t >= H(10, 20)) {
          laptopMoved = true; const lto = QS.get('laptopto') || 'kitchen.table'; await K.houseDrag('laptop', lto);      // (laptopto: another place, where the robot is not)
          out.push('   SAM MOVED THE LAPTOP to ' + lto + ' at ' + T(S().w.t) + ' (the robot ' + (S().w.objects.laptop === 'robot' ? 'already had it' : 'was not told') + ', robot at ' + Math.round(S().w.robot.x) + ',' + Math.round(S().w.robot.y) + ')');
        }
      }
      // the run in one block
      out.push('', '-- summary (run ' + run + (QS.get('laptopmag') ? ', ask Sam also on the laptop' : '') + ')');
      for (const o of objs) {
        const f = fol[o];
        out.push(o + ': miss ' + (f.miss != null ? T(f.miss) : '-') + ' | questions ' + (f.asks.length ? f.asks.map(q => T(q.t) + ' to ' + q.to + ' "' + q.text + '" answer ' + (q.answer ? T(q.answeredAt) + ' "' + q.answer + '"' : '-')).join('; ') : 'none to Sam') +
                 ' | picked up ' + (f.pick != null ? T(f.pick) : '-') + ' | to-do done ' + (f.done != null ? T(f.done) : '-'));
      }
      out.push('notes to you: ' + notes.size + (notes.size ? ' (' + [...notes.values()].join('; ') + ')' : ''));
      out.push('bubbles: ' + bubbles.join(', '));
      if (QS.get('shot')) document.title = 'demo3 shot'; else result(out, 'demo3');
      K.mb.draw(); await wait(80); K.mb.draw(); document.title = 'figure ready';
      return;
    }
    if (!QS.get('nomag')) { const r = await K.A.stickMagnet('loc:mug', { kind: 'person', value: 'Sam' }); out.push('stick: ' + JSON.stringify({ ok: r.ok, reason: r.reason, key: r.readings && r.readings[0] && r.readings[0].key }));
      out.push('readings: ' + JSON.stringify((r.readings || []).map(x => [x.key, x.consequence])));
      const fc = K.A.forecast ? K.A.forecast(null, 30) : null; out.push('agent: task=' + S().agent.task + ' phase=' + S().agent.phase + ' idle=' + JSON.stringify(S().agent.idleSpot) + ' mugid=' + mo().id + ' tasks=' + JSON.stringify(fc && fc.tasks) + ' until=' + (fc && fc.until));
      if (QS.get('probe')) {          // the forecast, stepped by hand: what the copy of the robot does each minute
        const AG = await import('./agent.js');
        const m2 = { t: S().mem.t, entries: JSON.parse(JSON.stringify(S().mem.entries)) }, w2 = JSON.parse(JSON.stringify(S().w));
        w2.objects = {}; for (const e of m2.entries) if (e.kind === 'loc' && !e.erased && e.spot) w2.objects[e.obj] = e.spot;
        w2.sam = null;
        const a = S().agent, a2 = Object.assign({}, a, { asked: new Set(a.asked), searched: [...a.searched], events: [], waitFor: null, otherOpen: Object.assign({}, a.otherOpen || {}) });
        let lastK = '';
        for (let g = 0; g < 300; g++) { w2.t += 0.1; AG.tick(a2, w2, m2, 0.1);
          const evs = a2.events.splice(0).map(e => e.type + (e.id ? ':' + e.id : '') + (e.why ? '(' + e.why + ')' : '') + (e.what ? '(' + e.what + ')' : ''));
          const k = 'task=' + a2.task + ' phase=' + a2.phase + ' tgt=' + a2.target + ' mug@' + w2.objects.mug + ' rob=' + Math.round(w2.robot.x) + ',' + Math.round(w2.robot.y);
          if (evs.length || k.split(' rob')[0] !== lastK.split(' rob')[0]) out.push('  fc ' + Math.floor(w2.t / 60) + ':' + String(Math.floor(w2.t % 60)).padStart(2, '0') + ' ' + k + ' ' + evs.join(','));
          lastK = k; }
      }
      out.push('forecast mug to-do: ' + JSON.stringify(fc && fc.tasks[mo().id]) + ' asks=' + JSON.stringify(fc && fc.asks) + ' verb=' + mo().verb + ' due=' + mo().due); }
    await K.houseDrag('mug', QS.get('to') || 'bedroom.bed'); out.push('Sam moved the mug: ' + say());
    let last = '';
    while (S().w.t < H(10, +(QS.get('until10') || 50))) { K.mb.advance(0.25); const s = say(), k = s.slice(s.indexOf(' ') + 1); if (k !== last) { out.push(s); last = k; } }
    if (QS.get('shot')) document.title = 'demo3 shot'; else result(out, 'demo3');   // shot=1: no trace on the page (a clean screenshot)
  }
  K.mb.draw(); await wait(80); K.mb.draw();
  document.title = 'figure ready';
}

const near = (a, b, d = 3) => !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) < d;
const H = (h, m) => h * 60 + m;

export async function featuresViews(S) {
  const out = [], ok = (name, cond, extra = '') => out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== '' && extra != null ? ' (' + extra + ')' : ''));
  await wait(400);
  const K = kit(S);
  try {
    if (QS.get('view') === 'board') await viewsSync(S, K, ok);
    else if (QS.has('study') || QS.get('god') != null || S().morningId !== 0) await viewsFlags(S, K, ok);
    else await viewsMatrix(S, K, ok);
  } catch (err) { ok('no script error in the views tests', false, String((err && err.stack) || err).slice(0, 400)); }
  result(out, 'views');
}

// free play (morning 0), board conditions: every direction in which the four views are linked (views_matrix.md, section 2)
async function viewsMatrix(S, K, ok) {
  const { mb, A } = K;
  const restart = async () => { mb.fresh(S().cond, 0); await wait(150); setTool('hand'); await K.draw(); };
  const todo = o => K.ord(e => e.obj === o && !e.shown).id;
  const anyLit = () => !!document.querySelector('#board .line.hl, #board .magnet.hl') || K.lit.ring();
  await restart();

  // ---- 1. pointing (selecting items <=> selecting items): every direction between L, S, T and H
  await K.pointLine('loc:keys');
  ok('L>S pointing at a where line lights that thing’s magnet, and no other', K.lit.mag('keys') && !K.lit.mag('mug'));
  ok('L>H pointing at a where line rings the thing in the house', K.lit.ringOn('keys'));
  await K.pointLine('loc:laptop');
  ok('L>T pointing at a where line lights the to-do that needs that thing', K.lit.line(todo('laptop')) && !K.lit.line(todo('laundry')));
  await K.pointMag('keys');
  ok('S>L pointing at a magnet lights its where line, and no other', K.lit.line('loc:keys') && !K.lit.line('loc:mug'));
  ok('S>H pointing at a magnet rings the thing in the house', K.lit.ringOn('keys'));
  await K.pointMag('laptop');
  ok('S>T pointing at a magnet lights the to-do that needs that thing', K.lit.line(todo('laptop')));
  await K.pointLine(todo('laptop'));
  ok('T>L pointing at a to-do lights the where line of the thing it needs', K.lit.line('loc:laptop') && !K.lit.line('loc:keys'));
  ok('T>S pointing at a to-do lights the magnet of the thing it needs', K.lit.mag('laptop'));
  ok('T>H pointing at a to-do rings the thing it needs in the house', K.lit.ringOn('laptop'));
  await K.pointAway();
  ok('pointing at nothing: nothing stays lit in any view', !anyLit());
  await K.pointThing('keys');
  ok('H>L pointing at a thing in the house lights its where line', K.lit.line('loc:keys'));
  ok('H>S pointing at a thing in the house lights its magnet', K.lit.mag('keys'));
  await K.pointThing('laptop');
  ok('H>T pointing at a thing in the house lights the to-do that needs it', K.lit.line(todo('laptop')));
  await K.pointAway();
  await A.write('laptop to the kitchen table at 10:55', false); await K.draw();
  const two = S().mem.entries.filter(e => e.kind === 'order' && e.obj === 'laptop' && !e.erased);
  await K.pointLine('loc:laptop');
  ok('one-to-many: pointing at one where line lights every to-do that needs that thing (two here)', two.length === 2 && two.every(e => K.lit.line(e.id)) && !K.lit.line(todo('laundry')), two.map(e => e.text).join(' | '));
  await K.pointAway(); mb.undo(); await K.draw();
  const dotL = K.lineEl('loc:keys').style.getPropertyValue('--dot').trim(), dotS = K.magEl('keys').style.getPropertyValue('--dot').trim(), dotH = K.thing('keys').querySelectorAll('circle')[1].getAttribute('fill');
  ok('same colour: a thing has one colour on its where line, on its magnet and in the house', !!dotL && dotL === dotS && dotS === dotH && dotL === OBJECTS.keys.color, [dotL, dotS, dotH].join(' '));

  // ---- 2. D1a: a to-do pointed at shows its own errand on the sketch
  ok('T>S at 9:45 no to-do is near: no errand is drawn on the sketch', planText() === '', planText());
  await K.pointLine(todo('laptop'));
  let er = K.errand();
  ok('D1a pointing at a to-do draws its own errand on the sketch, named "this to-do"', planText() === 'this to-do: laptop to the bed', planText());
  ok('D1a the errand runs from where the board says the thing is to where it goes', near(er.from, planPoint('living.sofa')) && near(er.to, planPoint('bedroom.bed')) && er.n > 2, JSON.stringify(er));
  await K.pointAway();
  ok('D1a when the pointer leaves, the errand is gone again', planText() === '', planText());
  await K.runTo(H(10, 9));
  const nx = planText();
  ok('T>S the robot’s next errand is drawn on the sketch when its time is near', nx.startsWith('next: mug to the kitchen table'), nx);
  await K.pointLine(todo('laundry'));
  er = K.errand();
  ok('D1a pointing at another to-do puts its errand in place of the next one', planText() === 'this to-do: laundry into the dryer' && near(er.from, planPoint('laundry.washer')) && near(er.to, planPoint('laundry.dryer')), planText());
  await K.pointAway();
  ok('D1a when the pointer leaves, the next errand is back', planText() === nx && nx !== '', planText());
  await K.pointLine(todo('mug'));
  er = K.errand();
  ok('D1a pointing at the next to-do itself keeps its way from the robot', planText().startsWith('this to-do: mug to the kitchen table') && near(er.from, K.robotAt(), 4), planText() + ' ' + JSON.stringify(er.from));
  await K.pointAway();
  A.strike(todo('laundry'), true); await K.draw(); await K.pointLine(todo('laundry'));
  ok('D1a a crossed-out to-do shows no errand of its own', planText() === nx, planText());
  await K.pointAway(); K.ord(e => e.obj === 'laundry').cancelled = false; await K.draw();
  const ld = K.ord(e => e.obj === 'laundry'); ld.done = true; ld.doneAt = S().w.t; await K.draw(); await K.pointLine(ld.id);
  ok('D1a a to-do that is done shows no errand of its own', planText() === nx, planText());
  await K.pointAway(); ld.done = false; ld.doneAt = null; await K.draw();
  A.strike('loc:laptop'); await K.draw(); await K.pointLine(todo('laptop'));
  er = K.errand();
  ok('D1a a to-do whose thing has no place on the board: only a ring where it goes, and "(after looking)"', planText() === 'this to-do: laptop to the bed (after looking)' && er.n === 0 && near(er.to, planPoint('bedroom.bed')), planText() + ' ' + JSON.stringify(er));
  await K.pointAway(); mb.undo(); await K.draw();
  await A.write('water the plants', false, H(10, 50)); await K.draw();
  const wt = K.ord(e => e.verb === 'water');
  if (wt) { await K.pointLine(wt.id); er = K.errand(); }
  ok('D1a a to-do with no thing: the way from the robot to its place', !!wt && planText() === 'this to-do: water the plants' && near(er.from, K.robotAt(), 4) && near(er.to, planPoint('living.plants')), planText());
  await K.pointAway();

  // ---- 3. changes: L <=> S both ways with no inference; S => T inferred; neither reaches the house
  await restart();
  await A.write('keys are on the bed', false); await K.draw();
  const cs = getComputedStyle(K.magEl('keys'));
  ok('D2a when a where line changes place, its magnet glides there (about 0.7 s) instead of jumping', K.magEl('keys').classList.contains('glide') && /left/.test(cs.transitionProperty) && parseFloat(cs.transitionDuration) === 0.7, cs.transitionProperty + ' ' + cs.transitionDuration);
  await wait(900); await K.draw();
  ok('L>S change: a place written in the list moves that thing’s magnet', K.loc('keys').spot === 'bedroom.bed' && K.inRoom('keys', 'bedroom') && !K.magEl('keys').classList.contains('glide'), K.loc('keys').spot);
  ok('L>H none: writing on the board moves nothing in the house', S().w.objects.keys === 'entrance.hook', S().w.objects.keys);
  await K.magDrag('keys', 'kitchen.table');
  ok('S>L change: a magnet dragged with the hand rewrites its where line', K.loc('keys').spot === 'kitchen.table' && /kitchen table/.test(K.lineEl('loc:keys').textContent), K.lineEl('loc:keys').textContent);
  ok('S>H none: a magnet dragged with the hand moves nothing in the house', S().w.objects.keys === 'entrance.hook', S().w.objects.keys);
  ok('D2a a magnet the person has just put down by hand does not glide', !K.magEl('keys').classList.contains('glide') && K.inRoom('keys', 'kitchen'));
  document.body.classList.add('noanim'); await A.write('keys are on the sofa', false); await K.draw();
  ok('D2a under noanim nothing glides', K.loc('keys').spot === 'living.sofa' && !K.magEl('keys').classList.contains('glide') && K.inRoom('keys', 'living'));
  document.body.classList.remove('noanim');
  await restart();
  setTool('blue'); await K.magDrag('keys', 'entrance.rack'); setTool('hand'); await K.draw();
  const shown = K.ord(e => e.shown && e.obj === 'keys');
  ok('S>T change, inferred: a magnet dragged with a marker becomes a to-do, and the board prints its reading of it', !!shown && shown.to === 'entrance.rack' && /shown/.test(K.lineEl(shown.id).textContent) && K.loc('keys').spot === 'entrance.hook', shown ? K.lineEl(shown.id).textContent : 'no to-do');
  ok('T>S the shown to-do keeps its arrow on the sketch', !!shown && document.querySelector('#board g.shown').childElementCount > 0);
  if (shown) await K.runTo(S().w.t + 15, () => shown.done || shown.failed);
  ok('S>H through the robot, with a delay: it carries the shown errand out, and then the thing is there in the house', !!shown && shown.done && S().w.objects.keys === 'entrance.rack', shown && shown.done ? 'done at ' + fmt(shown.doneAt) : 'not done');
  ok('H>L,S through the robot: its line and magnet then give the new place, in the robot’s ink', K.loc('keys').spot === 'entrance.rack' && K.loc('keys').source === 'robot' && K.inRoom('keys', 'entrance'), K.loc('keys').spot + ' ' + K.loc('keys').source);

  // ---- 4. the now magnet (navigating in time): L, S and T are drawn as they will be then; a preview, nothing changes
  await restart();
  const op = o => +K.magEl(o).style.opacity, lop = id => +K.lineEl(id).style.opacity, dq = id => (K.lineEl(id).querySelector('.dq') || {}).textContent || '';
  const mem1 = JSON.stringify(S().mem.entries), s0 = op('laptop'), l0 = lop('loc:laptop'), q0 = dq('loc:laptop'), t0 = lop(todo('mug'));
  scrubTo(H(10, 40)); await K.draw();
  ok('now>L the now magnet dragged ahead: the list as it will be then (the laptop line faded, with its "?")', lop('loc:laptop') < l0 - 0.1 && q0 === '' && dq('loc:laptop') === '?', l0 + ' -> ' + lop('loc:laptop'));
  ok('now>S the now magnet dragged ahead: that thing’s magnet has faded with its line', op('laptop') < s0 - 0.1, s0 + ' -> ' + op('laptop'));
  ok('now>T the now magnet dragged ahead: the to-do Sam asked for is as faded as it will be then', lop(todo('mug')) < t0 - 0.05, t0 + ' -> ' + lop(todo('mug')));
  // D4: the to-dos as the robot plans them at that time (its plan from what it remembers, run ahead)
  const planOf = id => { const sp = K.lineEl(id).querySelector('.meta .plan'); return sp ? sp.textContent : ''; }, hint = () => document.getElementById('hint').textContent;
  const fc = A.forecast(null, 80), open = S().mem.entries.filter(e => e.kind === 'order' && !e.done && !e.cancelled && !e.erased);
  const byThen = open.filter(e => fc.tasks[e.id] && fc.tasks[e.id].done != null && fc.tasks[e.id].done <= H(10, 40)).map(e => e.id);
  const ticked = open.filter(e => planOf(e.id).startsWith('\u2713')).map(e => e.id);
  ok('D4 now>T dragged ahead: every open to-do carries the time the robot plans to finish it ("plan ~")', open.length === 3 && open.every(e => { const f = fc.tasks[e.id]; return f && f.done != null && planOf(e.id).includes('plan ~' + fmt(f.done)); }), open.map(e => planOf(e.id)).join(' | '));
  ok('D4 a pencil tick is on exactly the to-dos the plan has done by that time', byThen.length > 0 && byThen.length < open.length && byThen.join() === ticked.join(), byThen.length + ' of ' + open.length);
  ok('D4 the hint says how many, and says it is a plan', hint().includes('By then it plans to have done ' + byThen.length + ' of ' + open.length + ' to-dos.'), hint());
  scrubTo(null); await K.draw();
  ok('now: the preview springs back, and the memory is as it was', Math.abs(op('laptop') - s0) < 0.02 && Math.abs(lop('loc:laptop') - l0) < 0.02 && JSON.stringify(S().mem.entries) === mem1 && open.every(e => !planOf(e.id).includes('\u2713')));

  // ---- 5. D3 and D5: the house panel marks where the board is wrong; the board takes nothing from the house
  await restart();
  ok('D3 free play: the marks are on, and the line under the house says the board is right', mb.godView() && K.truth() === 'The board is right about where everything is.' && K.ghosts().length === 0, K.truth());
  const mem0 = JSON.stringify(S().mem.entries), board0 = K.boardText(), magK = K.magAt('keys');
  const moved = await K.houseDrag('keys', 'bedroom.bed');
  ok('D5 free play: a drag in the house moves the thing, as Sam would', moved && S().w.objects.keys === 'bedroom.bed', S().w.objects.keys);
  ok('D5 H>board none: when Sam moves a thing nothing changes on the board (memory, words, magnet)', JSON.stringify(S().mem.entries) === mem0 && K.boardText() === board0 && near(K.magAt('keys'), magK, 1));
  const gd = document.querySelector('#house .hp-ghostdot[data-ghost="keys"]'), lk = document.querySelector('#house .hp-link');
  ok('D3 a thing that is not where the board says: a dashed ring where the board puts it, joined to the thing', K.ghosts().join() === 'keys' && !!lk && !!gd && near([+gd.getAttribute('cx'), +gd.getAttribute('cy')], [SPOTS['entrance.hook'].x, SPOTS['entrance.hook'].y], 1), K.ghosts().join());
  ok('D3 the line under the house says it in plain words', K.truth() === 'The board is wrong about the keys.', K.truth());
  ok('D3 the board shows nothing from the house: no ring, no mark, no word about it', !document.querySelector('#board .hp-ghostdot, #board .hp-link, #board .truthline, #board .hp-q') && K.boardText() === board0);
  gd.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await wait(40); await K.draw();
  ok('H>L,S pointing at the dashed ring lights that thing’s line and magnet, and the ring is named', K.lit.line('loc:keys') && K.lit.mag('keys') && /the board says here/.test(K.house().textContent));
  await K.pointAway();
  A.strike('loc:glasses'); await K.draw();
  ok('D3 a thing the board has no place for: a "?" after its name in the house, and the line says so', !!document.querySelector('#house .hp-obj.unknown[data-obj="glasses"] .hp-q') && K.truth() === 'The board is wrong about the keys. It does not know where the glasses are.', K.truth());
  ok('D2a a where line crossed out: its magnet glides to "not sure where:"', K.magEl('glasses').classList.contains('glide'));
  await wait(900);
  mb.undo(); await K.draw();
  ok('D2a undo: the magnet glides back to its place', K.loc('glasses').spot === 'bedroom.nightstand' && K.magEl('glasses').classList.contains('glide'), K.loc('glasses').spot);
  await wait(900); await K.draw();
  await K.magDrag('keys', 'bedroom.bed');
  ok('D3 after the fix on the board the mark is gone, and the line says the board is right', K.loc('keys').spot === 'bedroom.bed' && K.ghosts().length === 0 && K.truth() === 'The board is right about where everything is.', K.truth());
  const lk2 = K.loc('keys'); lk2.spot = lk2.vague = 'bedroom.nightstand'; lk2.source = 'user'; await K.draw();      // the line now says only "somewhere in the bedroom"
  ok('D3 a line that gives only the room is right while the thing is in that room', mb.beliefs().keys === '@bedroom' && K.ghosts().length === 0 && /is right/.test(K.truth()), mb.beliefs().keys + ' | ' + K.truth());
  await K.houseDrag('keys', 'kitchen.table');
  const g2 = document.querySelector('#house .hp-ghostdot[data-ghost="keys"]');
  ok('D3 and wrong when it is in another room: the ring is then in the middle of the room the board gives', !!g2 && near([+g2.getAttribute('cx'), +g2.getAttribute('cy')], roomCenter('bedroom'), 1) && K.truth() === 'The board is wrong about the keys.', K.truth());

  // ---- 6. the house reaches the board only through the robot's eyes; one loop round a room stands for every thing in it
  await restart();
  await K.houseDrag('keys', 'entrance.rack'); await K.houseDrag('mug', 'entrance.door');
  ok('D3 two things moved by Sam: two rings, and both are named in the line', K.ghosts().sort().join() === 'keys,mug' && K.truth() === 'The board is wrong about the keys and the mug.', K.truth());
  A.circle('entrance'); await K.draw();
  const look = K.ord(e => e.verb === 'look');
  await K.runTo(S().w.t + 15, () => look.done || look.failed);
  ok('D2a a line the robot rewrote: that thing’s magnet glides to the new place', K.magEl('mug').classList.contains('glide'));
  await wait(900); await K.draw();
  ok('H>L,S through the robot’s eyes, one-to-class: one loop round a room, and the line of every thing the robot sees there is rewritten in its ink', !!look.done && K.loc('keys').spot === 'entrance.rack' && K.loc('mug').spot === 'entrance.door' && K.loc('keys').source === 'robot' && K.loc('mug').source === 'robot' && K.inRoom('mug', 'entrance'),
     'keys ' + K.loc('keys').spot + ' (' + K.loc('keys').clarity + '), mug ' + K.loc('mug').spot + ' (' + K.loc('mug').clarity + ')');
  ok('D3 once the robot has seen them their marks are gone', !K.ghosts().includes('keys') && !K.ghosts().includes('mug'), K.truth());

  // ---- 7. a touch screen has no hover: a finger held on a to-do shows its errand (last: the first touch turns touch mode on)
  await restart();
  const L = where(todo('laptop'));
  fire('pointerdown', L.x + 16, L.y + L.h / 2, { type: 'touch' }); await K.draw();
  ok('D1a on a touch screen: while a finger is on a to-do, its errand shows', planText() === 'this to-do: laptop to the bed', planText());
  fire('pointerup', L.x + 16, L.y + L.h / 2, { type: 'touch' }); await wait(60); await K.draw();
  ok('D1a on a touch screen: it goes when the finger lifts', planText() === '', planText());
}

// one page per set of flags (they are read once, when the page loads): scripted morning, god=1, god=0, study
async function viewsFlags(S, K, ok) {
  const { mb } = K, free = S().morningId === 0, study = QS.has('study'), god = QS.get('god');
  const want = !study && !QS.has('pid') && S().cond !== 'A' && (god === '1' || (god !== '0' && free));
  const tag = (free ? 'free play' : 'a scripted morning') + (study ? ', study' : '') + (god != null ? ', god=' + god : '');
  await K.draw();
  ok('D3 ' + tag + ': the marks are ' + (want ? 'on' : 'off'), mb.godView() === want && (K.truth() !== null) === want, 'line: ' + K.truth());
  S().w.objects.keys = 'bedroom.bed'; await K.draw();          // the board is now wrong about the keys
  if (want) ok('D3 ' + tag + ': a wrong line gets its dashed ring, and the plain line says so', K.ghosts().join() === 'keys' && K.truth() === 'The board is wrong about the keys.', K.truth());
  else ok('D3 ' + tag + ': the board is wrong about the keys, and the house panel shows no mark and no line', K.ghosts().length === 0 && K.truth() === null && !document.querySelector('#house .hp-q'));
  if (!want && !study) {
    await K.pointLine('loc:keys');
    ok('D3 ' + tag + ': pointing at the keys line still rings the keys and shows where the board puts them, while it is pointed at', K.lit.ringOn('keys') && K.ghosts().join() === 'keys');
    await K.pointAway();
    ok('D3 ' + tag + ': both go when the pointer leaves', !K.lit.ring() && K.ghosts().length === 0);
  }
  if (study) { await K.houseDrag('mug', 'bedroom.bed'); ok('D5 ' + tag + ': a drag in the house moves nothing', S().w.objects.mug === 'kitchen.counter', S().w.objects.mug); }
}

// two devices: this page is the board device (view=board); the world device is opened in an iframe, as features=sync does
async function viewsSync(S, K, ok) {
  const chan = QS.get('chan') || 'viewstest', { mb } = K;
  const st = mb.syncState(), vals = Object.values(st.beliefs || {});
  ok('D3 two devices: the board device sends the place it has for each thing, and nothing else of the memory',
     !!st.beliefs && Object.keys(st.beliefs).length === Object.keys(OBJECTS).length && vals.every(v => v === null || typeof v === 'string') && !('mem' in st) && !/seenAt|"entries"|"source"|"clarity"/.test(JSON.stringify(st)), JSON.stringify(st.beliefs));
  S().w.objects.keys = 'bedroom.bed'; mb.actions.strike('loc:glasses', true); mb.draw(); mb.publish(); await wait(300);
  const open = async q => {
    const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:800px;opacity:0.01;pointer-events:none';
    fr.src = '/?view=world&chan=' + chan + q; document.body.appendChild(fr);
    await waitUntil(() => fr.contentDocument && fr.contentDocument.querySelector('#house svg') && fr.contentWindow.__world && fr.contentWindow.__world.state, 6000); await wait(700);
    return fr.contentDocument;
  };
  const wd = await open(''), ln = wd.querySelector('#house .truthline');
  ok('D3 two devices: the world device draws the dashed ring, the "?" and the plain line from that', !!wd.querySelector('#house .hp-ghostdot[data-ghost="keys"]') && !!wd.querySelector('#house .hp-obj.unknown[data-obj="glasses"]') && !!ln && !ln.hidden && /wrong about the keys/.test(ln.textContent), ln ? ln.textContent : 'no line');
  ok('D3 two devices: the board device shows no house, so no mark', getComputedStyle(document.getElementById('housewrap')).display === 'none' && !document.querySelector('#board .hp-ghostdot'));
  const w0 = await open('&god=0'), l0 = w0.querySelector('#house .truthline');
  ok('D3 two devices: god=0 on the world device turns the marks off there', !w0.querySelector('#house .hp-ghostdot') && !!l0 && l0.hidden);
  const w1 = await open('&study=1'), l1 = w1.querySelector('#house .truthline');
  ok('D3 two devices: study on the world device turns the marks off there', !w1.querySelector('#house .hp-ghostdot') && !!l1 && l1.hidden);
}

// ================================================================== 12/07 night (Stage D): the class demo of 12/09, measured
// ?viewsfig=demo1207&cond=B&morning=0&offline=1&nobrief=1 (deepen_1207/demo_run_1207.md). The presenter's order: act 1 (the
// marker drag of the trash bag), act 2 (pointing in the four views and at the robot), act 3 (the robot's offer of "ask Sam" on
// the mug's line, tapped; then "ask Sam" dragged from the tray onto the laptop's line). Test-only code. Options:
//   via=pointer (default: pointer and key events on the page, as the presenter makes them) | actions (window.__actions and the
//       board's exported functions; Sam's moves in the house are pointer drags in both)
//   nomag=1: the laptop part without the magnet           speed=2: real seconds = simulated minutes x 3 / speed (main.js)
//   pausesec=15: real seconds counted for each step done while the clock stands (the presenter's talking time)
//   drag1=9:47: the act 1 drag, with the clock running (9:45: before Start)        act2=9:48: pause for act 2
//   mugdelay=0.5: minutes after the trash bag is at the door: pause, Sam moves the mug   (or mugat=H:MM)
//   offerwait=1: minutes after the offer appears: pause, tap it        lapat=10:15: pause, Sam moves the laptop, the magnet
//   extra=me|rule|none: the step if time is left       end=10:36: the clock runs to here
//   stop=N&shot=1: stop after step N (a screenshot of that moment; a moment with the clock running shows "Pause")
async function demo1207(S, K) {
  const ST = await import('./sentencetest.js'), SK = ST.kit(S), BD = await import('./board.js'), L = await import('./llm.js');
  const via = QS.get('via') || 'pointer', NOMAG = QS.has('nomag'), speed = +(QS.get('speed') || 2), spm = 3 / speed, PS = +(QS.get('pausesec') || 15);
  const tm = s => { const [h, m] = String(s).split(':'); return +h * 60 + +m; }, ex = t => fmt(t) + ' (' + (Math.floor(t / 60)) + ':' + (t % 60).toFixed(2).padStart(5, '0') + ')';
  // (a root may be given: the first pointer run tapped the mug's magnet when it meant the laptop's, because $ looked in the whole page)
  const A = K.A, mb = K.mb, $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const evAll = [];      // every event of the run with its simulated time (llm.js empties its own list every two seconds)
  L.session.events.push = function (...a) { for (const x of a) evAll.push(Object.assign({ _t: S().w.t }, x)); return Array.prototype.push.apply(this, a); };
  const firstEv = (type, f = () => true) => evAll.find(x => x.type === type && f(x));
  const key = async k => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await K.draw(); };
  const todo = o => K.ord(e => e.obj === o && !e.erased);
  const txt = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  const lineTxt = id => txt(K.lineEl(id));
  const hintT = () => { const h = $('#hint'); return (h.dataset.tool ? h.dataset.tool + ' · ' : '') + h.textContent; };
  const scr = () => {
    const rn = $('#house .robotnow'), of = $('#board .offer'), pv = $('#board .munit.pv'), pk = $('.mpick'), sl = $('.slip');
    const tl = o => todo(o) ? lineTxt(todo(o).id) : '-';
    return { clock: $('#clock').textContent, hint: hintT(), now: rn && !rn.hidden ? txt(rn).replace(/^Robot now\s*/, '') : '(no line)', bubble: S().w.robot.say || '',
      lines: 'trash to-do "' + tl('trash') + '" | mug to-do "' + tl('mug') + '" | laptop to-do "' + tl('laptop') + '" | mug "' + lineTxt('loc:mug') + '" | laptop "' + lineTxt('loc:laptop') + '"',
      house: K.truth() || '', notes: $$('#board .sticky').filter(n => n.offsetParent).map(txt), offer: of ? txt($('.offertile', of)) + ' | ' + txt($('.offerwhy', of)) : '',
      preview: pv ? txt(pv) : '', marks: $$('#board .rmark').map(txt).join('; '), pulse: $$('#board .wordmags').filter(w => w.querySelector('.wordmag.acted')).map(w => w.dataset.id),
      lit: $$('#board .line.hl').map(l => l.dataset.id), litMag: $$('#board .magnet.hl').map(m => m.dataset.obj || 'robot'), ring: !!$('#house .hp-ring') || !!$('#house .hp-robotring'),
      plan: planText(), picker: pk ? txt(pk) : '', slip: sl ? txt(sl) : '', tray: BD.trayFaces().join(', '),
      mags: $$('#board .wordmags[data-id]').map(w => w.dataset.id + ': ' + $$('.munit:not(.pv)', w).map(u => txt(u).replace(/▾/g, '').trim()).join(' + ')).filter(s => !/: $/.test(s)).join(' | '),
      pickFor: pk ? (pk.dataset.id || (pk.closest('[data-id]') || {}).dataset?.id || '?') : '' };
  };
  const rows = [], log = [];
  let real = 0, step = 0, running = false, clockOn = false;
  const STOP = { stop: true };
  const did = async (act, does, pause = false) => {
    if (/^(Start|Resume)/.test(does)) clockOn = true;
    if (/^Pause/.test(does)) clockOn = false;
    await K.draw(); step++;
    if (pause) real += PS;
    rows.push({ n: step, act, t: S().w.t, real, does, pause, clockOn, s: scr() });
    if (String(step) === QS.get('stop')) { if (clockOn) { S().speed = 0; S().running = true; } throw STOP; }      // (speed 0: the button reads "Pause", the clock stands)
  };
  // the clock, in the steps the app's own clock takes (one 40 ms tick at this speed); every change on screen is logged
  const tickMin = 0.04 * speed / 3;
  let last = {};
  const watch = async () => {
    const r = mb.robotNow(), f = { now: r ? r.text : '', bubble: S().w.robot.say || '', offer: S().offer ? S().offer.id + ' ' + S().offer.face : '',
      asks: (S().asksOther || []).map(q => q.obj + ':' + q.status + (q.answer ? ' ' + q.answer : '')).join(','), stickies: S().stickies.map(s => s.id).join(','),
      mug: [K.loc('mug').spot, K.loc('mug').source].join('/'), laptop: [K.loc('laptop').spot, K.loc('laptop').source].join('/'),
      done: ['trash', 'mug', 'laptop'].map(o => todo(o) && todo(o).done ? o : '').filter(Boolean).join(',') };
    const ch = Object.keys(f).filter(k => f[k] !== last[k]);
    if (!ch.length) return;
    await K.draw();
    const s = scr(), g = { house: s.house, pulse: s.pulse.join(','), notes: s.notes.join(' // ') };
    for (const k of Object.keys(g)) if (g[k] !== last['d_' + k]) { ch.push(k); f['d_' + k] = g[k]; } else f['d_' + k] = g[k];
    log.push(ex(S().w.t) + ' [' + real.toFixed(1) + ' s] ' + ch.filter(k => !k.startsWith('d_')).map(k => k + '=' + JSON.stringify(k in g ? g[k] : f[k])).join(' | '));
    last = f;
  };
  const run = async (until, cond) => {
    running = true;
    while (S().w.t < until - 1e-9) {
      const h = Math.min(tickMin, until - S().w.t);
      mb.advance(h); real += h * spm;
      await watch();
      if (cond && cond()) break;
    }
    await K.draw(); running = false;
  };
  const pointRobot = async () => { const r = $('#house .hp-robot'); if (r) r.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await wait(40); await K.draw(); };
  const [ox, oy] = origin();
  const dragTray = async (face, id) => {        // the presenter's drag of a tray magnet onto a line; returns {seen, drop}
    // (Stage E: after the tapped offer "ask Sam" is in the tray's made row; without the tap (notap=1) it is made first, the
    // shortest way: "me" on "ask me first", then "Sam")
    if (face === 'ask Sam' && !SK.samTile()) { await SK.ensureSam(); log.push(ex(S().w.t) + ' [' + real.toFixed(1) + ' s] "ask Sam" made first ("me" on "ask me first" in the tray, then "Sam"): tray ' + BD.trayFaces().join(', ')); }
    const tile = SK.starter(face) || SK.madeTile(face), tr = tile.getBoundingClientRect(), Lm = where(id);
    const a = [tr.left + 9, tr.top + tr.height / 2], b = [ox + Lm.x + 30, oy + Lm.y + 11];
    tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: a[0], clientY: a[1], pointerId: 5, button: 0, pointerType: 'mouse' }));
    for (let k = 1; k <= 14; k++) window.dispatchEvent(new PointerEvent('pointermove', { clientX: a[0] + (b[0] - a[0]) * k / 14, clientY: a[1] + (b[1] - a[1]) * k / 14, pointerId: 5, pointerType: 'mouse' }));
    await K.draw();
    return async () => { window.dispatchEvent(new PointerEvent('pointerup', { clientX: b[0], clientY: b[1], pointerId: 5, pointerType: 'mouse' })); await wait(90); await K.draw(); };
  };
  try {
    await key('h');
    // ---------------------------------------------------------------- opening, then act 1: the board drives the robot
    await did('0', 'Page open at 9:45, clock stopped. Opening words.', true);
    const d1 = tm(QS.get('drag1') || '9:47');
    const act1 = async () => {
      if (via === 'pointer') { await key('b'); await K.magDrag('trash', 'entrance.door'); }
      else { setTool('blue'); A.demonstrate('trash', 'entrance.door'); await K.draw(); }
    };
    if (d1 <= T0h() + 1e-6) { await act1(); await did('1', 'B, then drag the trash bag magnet on the sketch to the front door (clock still stopped)', true); await did('1', 'Start (Space)'); }
    else { await did('1', 'Start (Space)'); await run(d1); await act1(); await did('1', 'B, then drag the trash bag magnet on the sketch to the front door (clock running)'); }
    await key('h');
    const trashO = todo('trash');
    await run(d1 + 5, () => /Bringing the trash/.test((mb.robotNow() || {}).text || ''));
    await did('1', '(the robot reacts) point at the "Robot now" line under the house');
    // ---------------------------------------------------------------- act 2: one memory, four views (clock paused)
    await run(Math.max(S().w.t, tm(QS.get('act2') || '9:48')));
    await K.pointLine('loc:trash');
    await did('2', 'Pause. Point at the trash bag’s where line in the list', true);
    await K.pointAway(); await K.pointLine(trashO.id);
    await did('2', 'Point at the to-do "trash bag to the front door" on the ruler', true);
    await K.pointAway(); await K.pointThing('trash');
    await did('2', 'Point at the trash bag in the house (right)', false);
    await K.pointAway(); await pointRobot();
    await did('2', 'Point at the robot in the house', true);
    await K.pointAway();
    const MUGEARLY = QS.get('mugfix') === 'early';      // 12/08: the mug is moved and its line fixed by hand in this same pause (no second pause to time)
    if (MUGEARLY) {
      if (QS.get('mugorder') === 'first') {      // 12/09: the mug is moved first; then the presenter looks at the board (which line needs her?), then fixes that line
        await K.houseDrag('mug', 'bedroom.bed');
        await did('2', 'In the house, carry the mug from the kitchen counter to the bed (someone moved it)', true);
        await key('h'); await K.pointLine('loc:trash'); await did('2', 'Point at the trash bag line (right: nothing to do)', true); await K.pointAway();
        await K.pointLine('loc:mug'); await did('2', 'Point at the mug line (still says kitchen counter)', true); await K.pointAway();
      } else {
      await K.pointLine('loc:mug'); await did('2', 'Point at the mug line (faded, with a "?")', true); await K.pointAway();
      await K.houseDrag('mug', 'bedroom.bed');
      await did('2', 'In the house, carry the mug from the kitchen counter to the bed (you moved it yourself)', true);
      }
      await key('h'); await K.magDrag('mug', QS.get('mugto') || 'bedroom.bed');
      await did('2', 'On the board: drag the mug magnet on the sketch to the bed', true);
    }
    // ---------------------------------------------------------------- act 3: the magnet
    await did('3', 'Resume (Space)');
    await run(10 * 60 + 10, () => trashO.done);
    await did('3', '(the trash bag is at the front door)');
    const mugAt = QS.get('mugat') ? tm(QS.get('mugat')) : S().w.t + +(QS.get('mugdelay') || 0.5);
    await run(mugAt);
    if (!MUGEARLY) await K.houseDrag('mug', 'bedroom.bed');
    const MUGFIX = QS.has('mugfix'), LAPTAP = QS.has('laptap');      // 12/08: mugfix=1 the presenter moved the mug and fixes its line by hand (drags its magnet on the sketch); laptap=1 the laptop's offer is tapped after the miss
    if (MUGEARLY) { /* done in the act 2 pause */ } else if (MUGFIX) {
      await did('3', 'Pause. In the house, carry the mug from the kitchen counter to the bed (you moved it yourself)', true);
      await key('h'); await K.magDrag('mug', QS.get('mugto') || 'bedroom.bed');
      await did('3', 'On the board: drag the mug magnet on the sketch to the bed', true);
      await did('3', 'Resume (Space)');
    } else {
    await did('3', 'Pause. As Sam, drag the mug in the house from the kitchen counter to the bed', true);
    await did('3', 'Resume (Space)');
    await run(10 * 60 + 20, () => !!A.offer());
    const off = A.offer();
    await did('3', '(the robot misses the mug; the offer appears)');
    if (off) await run(QS.get('offerat') ? Math.max(off.t, tm(QS.get('offerat'))) : off.t + +(QS.get('offerwait') || 1));      // (offerat: the clock stops there by itself, main.js ?until=)
    const NOTAP = QS.has('notap');                 // notap=1: the offer is left alone (what the robot does by itself)
    if (NOTAP) await did('3', 'Pause. (the offer is not tapped)', true);
    else {
      if (via === 'pointer') { const tl = $('#board .offer .offertile'); if (tl) { const q = tl.getBoundingClientRect(), x = q.left + q.width / 2 - ox, y = q.top + q.height / 2 - oy; fire('pointerdown', x, y, {}, tl); fire('pointerup', x, y); await wait(60); } }
      else BD.tapOffer();
      await did('3', 'Pause. Tap the dashed "ask Sam" magnet on the mug’s line', true);
    }
    await did('3', 'Resume (Space)');
    if (!NOTAP) {
      await run(10 * 60 + 20, () => !!firstEv('magnet_acted', x => x.id === 'loc:mug'));
      await did('3', '(the robot asks Sam)');
      await run(10 * 60 + 20, () => !!firstEv('magnet_acted', x => x.id === 'loc:mug' && /answered/.test(x.what || '')));
      await did('3', '(Sam answers)');
    }
    }
    await run(10 * 60 + 20, () => !!firstEv('robot_picked', x => x.obj === 'mug'));
    await did('3', '(the robot has the mug)');
    await run(tm(QS.get('lapat') || '10:15'));
    await did('3', '(the robot waits at the kitchen table with the mug)');
    await K.houseDrag('laptop', QS.get('lapto') || 'bedroom.nightstand');
    await did('3', 'Pause. As Sam, drag the laptop in the house from the sofa to the nightstand', true);
    if (!NOMAG && !LAPTAP) {
      if (via === 'pointer') {
        const drop = await dragTray('ask Sam', 'loc:laptop');
        await did('3', 'Drag "ask Sam" from the tray onto the laptop’s where line; hold it there (the preview)', true);
        await drop();
      } else { A.previewSentence('loc:laptop', { verb: 'ask', value: 'Sam' }); A.stickSentence('loc:laptop', { verb: 'ask', value: 'Sam' }, 'drag'); await K.draw(); }
      await did('3', 'Let go');
    }
    await did('3', 'Resume (Space)');
    const lapO = todo('laptop');
    await run(10 * 60 + 50, () => /Going to the sofa/.test((mb.robotNow() || {}).text || ''));
    await did('3', '(the robot sets off for the laptop)');
    await run(10 * 60 + 50, () => !!firstEv('robot_saw', x => x.obj === 'laptop' && x.what === 'missing'));
    await run(S().w.t + 0.1);
    await did('3', '(the robot does not find the laptop on the sofa)');
    if (QS.get('noteans')) {      // 12/08: cond=C: the robot's "Where is the laptop now?" note is answered with a tap on a room (noteans=bedroom; notewait=1 minutes after the note)
      const lapNote = () => $$('.sticky').find(n => /Where is the laptop/.test(n.textContent) && !n.dataset.answered);
      await run(10 * 60 + 50, () => !!lapNote());
      await run(S().w.t + +(QS.get('notewait') || 1));
      await did('3', 'Pause. (the robot’s note asks where the laptop is)', true);
      const nb = lapNote() && $$('button', lapNote()).find(b => b.textContent.trim() === QS.get('noteans'));
      if (nb) { nb.click(); await wait(120); }
      await did('3', 'Tap "' + QS.get('noteans') + '" on the note' + (nb ? '' : ' (NOT FOUND)'), true);
      await did('3', 'Resume (Space)');
    }
    if (LAPTAP) {
      await run(10 * 60 + 50, () => !!A.offer());
      const off2 = A.offer();
      await did('3', '(the offer appears on the laptop line)');
      if (off2) await run(QS.get('offerat2') ? Math.max(off2.t, tm(QS.get('offerat2'))) : off2.t + +(QS.get('offerwait') || 1));
      const tl2 = $('#board .offer .offertile'); if (tl2) { const q = tl2.getBoundingClientRect(), x = q.left + q.width / 2 - ox, y = q.top + q.height / 2 - oy; fire('pointerdown', x, y, {}, tl2); fire('pointerup', x, y); await wait(60); }
      await did('3', 'Pause. Tap the dashed "ask Sam" magnet on the laptop line', true);
      await did('3', 'Resume (Space)');
    }
    if (!NOMAG) { await run(10 * 60 + 50, () => !!firstEv('magnet_acted', x => x.id === 'loc:laptop' && /answered/.test(x.what || ''))); await did('3', '(Sam answers)'); }
    await run(10 * 60 + 55, () => !!firstEv('robot_picked', x => x.obj === 'laptop' && x._t > 10 * 60 + 15));
    await did('3', '(the robot has the laptop)');
    await run(10 * 60 + 55, () => lapO.done || lapO.failed);
    await did('3', '(the laptop is on the bed)');
    // ---------------------------------------------------------------- if time is left
    const extra = QS.get('extra') || 'me';
    if (extra === 'me') {
      const id = NOMAG ? 'loc:mug' : 'loc:laptop';
      if (via === 'pointer') { const u = SK.unit(id); if (u) await SK.tap($('.val', u) || u); await did('x', 'Pause. Tap the word "Sam" on the stuck magnet (' + id + '): the picker opens', true); await SK.choose(SK.pickBtn(/^me$/)); }
      else { A.changeSentence(id, 0, { verb: 'ask', value: 'me' }, 'picker'); }
      await did('x', 'Tap "me"');
    } else if (extra === 'rule') {
      await SK.clickTile($('#magtiles .mtile.label'));
      const inp = $('.slip input'); if (inp) { inp.value = QS.get('words') || 'look in the bedroom first'; inp.dispatchEvent(new Event('input', { bubbles: true })); }
      await did('x', 'Pause. Click "write a rule…", type "' + (QS.get('words') || 'look in the bedroom first') + '"', true);
      if (inp) { inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(120); }
      await did('x', 'Enter');
      await key('h');
    }
    await did('end', 'Closing words', true);
    await run(tm(QS.get('end') || '10:36'));
  } catch (e) { if (e !== STOP) { log.push('SCRIPT ERROR ' + ((e && e.stack) || e)); } else { await K.draw(); await wait(60); await K.draw(); document.title = 'demo shot'; return; } }
  // ---------------------------------------------------------------- the trace
  const out = ['# demo1207 via=' + via + (NOMAG ? ' nomag' : '') + ' speed=' + speed + ' pausesec=' + PS + ' cond=' + S().cond + ' ' + innerWidth + 'x' + innerHeight, '', '## STEPS'];
  for (const r of rows) {
    const s = r.s;
    out.push('STEP ' + r.n + ' | act ' + r.act + ' | ' + ex(r.t) + ' | real ' + r.real.toFixed(1) + ' s' + (r.pause ? ' (pause step)' : '') + ' | ' + r.does);
    out.push('   hint: ' + s.hint);
    out.push('   robot now: ' + s.now + ' | bubble: ' + (s.bubble || '-') + ' | house line: ' + (s.house || '-'));
    if (s.notes.length) out.push('   notes on the board: ' + s.notes.join(' // '));
    if (s.offer) out.push('   offer: ' + s.offer);
    if (s.preview) out.push('   preview: ' + s.preview + (s.marks ? ' | ruler marks: ' + s.marks : ''));
    if (s.pulse.length) out.push('   pulse: ' + s.pulse.join(', '));
    if (s.lit.length || s.litMag.length || s.ring) out.push('   lit: lines ' + s.lit.join(', ') + ' | magnets ' + s.litMag.join(', ') + ' | ring in the house ' + s.ring + (s.plan ? ' | sketch: ' + s.plan : ''));
    if (s.picker) out.push('   picker: ' + s.picker + ' (for ' + s.pickFor + ')');
    if (s.mags) out.push('   magnets on lines: ' + s.mags);
    if (s.slip) out.push('   slip: ' + s.slip);
    out.push('   tray: ' + s.tray);
    out.push('   lines: ' + s.lines);
  }
  out.push('', '## EVENTS (every change on screen while the clock ran)', ...log);
  const T = x => x == null ? '-' : ex(x._t != null ? x._t : x);
  const sum = o => { const e = todo(o); return o + ': saw missing ' + T(firstEv('robot_saw', x => x.obj === o && x.what === 'missing')) + ' | offered ' + T(firstEv('magnet_suggested', x => x.id === 'loc:' + o)) +
    ' | accepted ' + T(firstEv('magnet_suggestion_accepted', x => x.id === 'loc:' + o)) + ' | magnet acted ' + T(firstEv('magnet_acted', x => x.id === 'loc:' + o)) + ' | answered ' + T(firstEv('magnet_acted', x => x.id === 'loc:' + o && /answered/.test(x.what || ''))) +
    ' | picked ' + T(firstEv('robot_picked', x => x.obj === o && x._t > 9 * 60 + 46)) + ' | done ' + (e && e.done ? ex(e.doneAt) : '-') + (e && e.due != null ? ' (due ' + fmt(e.due) + ')' : '') +
    (o === 'trash' ? '' : ' | answer ' + JSON.stringify(((S().asksOther || []).find(q => q.obj === o) || {}).answer || '-') + ' | robot saw it itself ' + (() => { const m = firstEv('robot_saw', x => x.obj === o && x.what === 'missing'), s = m && firstEv('robot_saw', x => x.obj === o && x.what !== 'missing' && x._t > m._t); return s ? T(s) + ' ' + s.what + ' ' + s.spot : '-'; })()); };
  out.push('', '## SUMMARY', sum('trash'), sum('mug'), sum('laptop'));
  out.push('notes to you (robot stickies) ever: ' + evAll.filter(x => x.type === 'ask').length + ' | questions to Sam: ' + (S().asksOther || []).length);
  out.push('to-do lines at the end: ' + ['trash', 'mug', 'laptop', 'laundry'].map(o => todo(o) ? '"' + lineTxt(todo(o).id) + '"' : '').join(' | '));
  const pauses = rows.filter(r => r.pause).length;
  out.push('real time: ' + real.toFixed(1) + ' s in all = ' + pauses + ' pause steps x ' + PS + ' s + ' + (real - pauses * PS).toFixed(1) + ' s of clock running (' + ((real - pauses * PS) / spm).toFixed(1) + ' simulated minutes x ' + spm + ' s)');
  const res = document.createElement('pre'); res.id = 'selftest'; res.textContent = out.join('\n');
  if (!QS.get('shot')) document.body.appendChild(res);
  K.draw(); document.title = 'figure ready';
}
const T0h = () => 9 * 60 + 45;
