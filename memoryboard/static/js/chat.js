// Condition A: the robot's memory as a chat log. The robot reports what it sees and what it does, and asks in text;
// you change its memory by typing.
import { fmt, OBJECTS, SPOTS, isAre } from './world.js';

let logEl, inputEl, api, lastWho = null, waitingEl = null, placeholder0 = null;
export function initChat(log, form, input, a) {
  logEl = log; inputEl = input; api = a;
  logEl.innerHTML = '';
  form.onsubmit = async ev => {
    ev.preventDefault();
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    await api.send(text);
  };
}
// ask: the robot's question, marked as one and shown as waiting until the person writes back;
// doubt: a remembered entry the robot no longer trusts (in "what do you remember?"), tagged "not sure"
export function msg(who, text, t, ask = false, opt = {}) {
  if (!logEl) return;
  const el = document.createElement('div');
  el.className = 'msg ' + who + (ask ? ' ask waiting' : '') + (who === lastWho ? ' cont' : '') + (opt.doubt ? ' doubt' : '');
  el.textContent = text;
  if (opt.doubt) { const d = document.createElement('span'); d.className = 'doubttag'; d.textContent = 'not sure'; el.appendChild(d); }
  const tm = document.createElement('span'); tm.className = 't'; tm.textContent = fmt(t); el.appendChild(tm);
  logEl.appendChild(el); lastWho = who;
  if (inputEl && placeholder0 == null) placeholder0 = inputEl.placeholder;
  if (ask) { if (waitingEl) waitingEl.classList.remove('waiting'); waitingEl = el; if (inputEl) inputEl.placeholder = 'Answer the robot\u2019s question'; }
  if (who === 'user' && waitingEl) { waitingEl.classList.remove('waiting'); waitingEl = null; if (inputEl) inputEl.placeholder = placeholder0; }
  logEl.scrollTop = logEl.scrollHeight;
}
export function clearChat() { if (logEl) logEl.innerHTML = ''; lastWho = null; waitingEl = null; if (inputEl && placeholder0 != null) inputEl.placeholder = placeholder0; }

// what the robot says about its own events (the same events that change the board in B and C)
export function narrate(ev, t) {
  const L = o => OBJECTS[o].label, S = s => SPOTS[s].label;
  switch (ev.type) {
    case 'saw':
      if (ev.what === 'moved') return `I saw the ${L(ev.obj)} on the ${S(ev.spot)}.`;
      if (ev.what === 'missing') return `The ${L(ev.obj)} ${isAre(ev.obj)} not where I thought.`;
      return null;
    case 'task_start': return `Starting: ${ev.text}.`;
    case 'reroute': return `Going to the ${S(ev.to)} instead for the ${L(ev.obj)}.`;
    case 'search': return `Looking for the ${L(ev.obj)} in the ${ev.room}.`;
    case 'picked': return `Got the ${L(ev.obj)}.`;
    case 'placed': return `Put the ${L(ev.obj)} on the ${S(ev.spot)}.`;
    case 'done': return `Done: ${ev.text}.`;
    case 'failed': return `I could not do "${ev.text}": ${ev.why}.`;
    case 'abandon': return `OK, I stopped "${ev.text}".`;
    case 'watered': return 'Watered the plants.';
    case 'wait': return `Waiting until ${fmt(ev.until)}.`;
    case 'postpone': return `OK, "${ev.text}" later, at ${fmt(ev.due)}.`;            // 12/07 (L1)
    case 'hold': return `I stopped "${ev.text}". I'll wait for you.`;
    default: return null;
  }
}
export function memoryDump(mem, t, lineText) {
  msg('robot', 'Good morning. Here is what I have:', t);
  for (const e of mem.entries) {
    if (e.erased) continue;
    const l = lineText(e);
    if (e.kind === 'order') msg('robot', `To do at ${l.when}: ${l.txt}.`, t);
  }
  for (const e of mem.entries) {
    if (e.erased || e.kind !== 'loc') continue;
    const l = lineText(e);
    msg('robot', `${l.txt.replace(' — ', ': ')}${l.meta ? ' (' + l.meta + ')' : ''}.`, t);
  }
}
