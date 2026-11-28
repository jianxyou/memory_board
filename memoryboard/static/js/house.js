// The house as it really is (what you see when you look around your home). The room the robot stands in is lit:
// that is all the robot can see.
import { ROOMS, ROOM_IDS, SPOTS, OBJECTS, roomAt } from './world.js';

const NS = 'http://www.w3.org/2000/svg';
let svg, dyn, roomRects = {};

export function initHouse(el) {
  svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '-3 -4 106 78');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  let s = '<g font-family="Inter, system-ui, sans-serif">';
  for (const id of ['hall', ...ROOM_IDS]) {
    const r = ROOMS[id];
    s += `<rect data-room="${id}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${id === 'hall' ? '#ece8e1' : '#efebe4'}" stroke="#5b5148" stroke-width="0.7"/>`;
  }
  for (const id of ROOM_IDS) {                 // doors: a gap in the wall to the hall
    const [dx, dy] = ROOMS[id].door;
    s += `<line x1="${dx - 3}" y1="${dy}" x2="${dx + 3}" y2="${dy}" stroke="#ece8e1" stroke-width="1.2"/>`;
  }
  s += `<line x1="100" y1="54" x2="100" y2="62" stroke="#fff" stroke-width="1.4"/><text x="98.5" y="52.5" font-size="2.2" text-anchor="end" fill="#8a8178">front door</text>`;
  for (const id of ROOM_IDS) {
    const r = ROOMS[id];
    s += `<text x="${r.x + 1.6}" y="${r.y + 3.6}" font-size="2.9" font-weight="600" fill="#7a7068">${r.label}</text>`;
  }
  for (const [k, sp] of Object.entries(SPOTS)) {
    if (k === 'entrance.door') continue;
    s += `<rect x="${sp.x - 3.2}" y="${sp.y - 2}" width="6.4" height="4" rx="0.8" fill="#ddd5c8" stroke="#b9ae9f" stroke-width="0.3"/>`;
    s += `<text x="${sp.x}" y="${sp.y + 4.4}" font-size="1.9" text-anchor="middle" fill="#9a9086">${sp.label}</text>`;
  }
  s += '</g>';
  svg.innerHTML = s;
  for (const el2 of svg.querySelectorAll('rect[data-room]')) roomRects[el2.dataset.room] = el2;
  dyn = document.createElementNS(NS, 'g');
  dyn.setAttribute('font-family', 'Inter, system-ui, sans-serif');
  svg.appendChild(dyn);
  el.appendChild(svg);
}

export function drawHouse(w) {
  const here = roomAt(w.robot.x, w.robot.y);
  for (const [id, el] of Object.entries(roomRects)) el.setAttribute('fill', id === here ? '#fff7dc' : (id === 'hall' ? '#ece8e1' : '#efebe4'));
  let s = '';
  const bySpot = {};
  for (const [obj, spot] of Object.entries(w.objects)) if (spot !== 'robot') (bySpot[spot] = bySpot[spot] || []).push(obj);
  for (const [spot, objs] of Object.entries(bySpot)) {
    const sp = SPOTS[spot];
    objs.forEach((obj, k) => {
      const x = sp.x - (objs.length - 1) * 3.6 + k * 7.2, y = sp.y - 0.2;
      s += `<circle cx="${x}" cy="${y}" r="1.35" fill="${OBJECTS[obj].color}" stroke="#fff" stroke-width="0.35"/>`;
      s += `<text x="${x}" y="${y - 2}" font-size="2.1" font-weight="600" text-anchor="middle" fill="${OBJECTS[obj].color}">${OBJECTS[obj].label}</text>`;
    });
  }
  if (w.plants.wateredByRobot && w.plants.wateredBySam)
    s += `<text x="94" y="12.6" font-size="2" text-anchor="middle" fill="#c62828" font-weight="600">overwatered</text>`;
  if (w.sam && w.t <= w.sam.until) {
    s += `<circle cx="${w.sam.x}" cy="${w.sam.y}" r="1.9" fill="#ef6c00"/><text x="${w.sam.x}" y="${w.sam.y + 4.2}" font-size="2.2" text-anchor="middle" fill="#ef6c00" font-weight="600">Sam</text>`;
  }
  const r = w.robot;
  s += `<circle cx="${r.x}" cy="${r.y}" r="2.5" fill="#2b2f36"/><circle cx="${r.x - 0.8}" cy="${r.y - 0.5}" r="0.45" fill="#9fe3ff"/><circle cx="${r.x + 0.8}" cy="${r.y - 0.5}" r="0.45" fill="#9fe3ff"/>`;
  if (r.carrying) s += `<circle cx="${r.x + 2.4}" cy="${r.y - 2.2}" r="1.3" fill="${OBJECTS[r.carrying].color}" stroke="#fff" stroke-width="0.35"/>`;
  if (r.say) {
    const tw = Math.min(46, r.say.length * 1.05 + 3), bx = Math.max(0, Math.min(100 - tw, r.x - tw / 2)), by = r.y - 9.5;
    s += `<rect x="${bx}" y="${by}" width="${tw}" height="5" rx="1.6" fill="#fff" stroke="#2b2f36" stroke-width="0.3"/><text x="${bx + tw / 2}" y="${by + 3.3}" font-size="2.1" text-anchor="middle" fill="#2b2f36">${r.say}</text>`;
  }
  dyn.innerHTML = s;
}
