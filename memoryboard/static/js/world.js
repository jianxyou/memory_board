// The house: what is really true. Plan units: x 0..100, y 0..70. Time: minutes since midnight (sim time).
export const T0 = 9 * 60 + 45, T_END = 10 * 60 + 55;
export const fmt = t => { t = Math.round(t); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

export const ROOMS = {
  kitchen:  { x: 0,  y: 0,  w: 38, h: 30, door: [19, 30], label: 'Kitchen' },
  living:   { x: 38, y: 0,  w: 62, h: 30, door: [62, 30], label: 'Living room' },
  hall:     { x: 0,  y: 30, w: 100, h: 10, door: null,   label: 'Hall' },
  bedroom:  { x: 0,  y: 40, w: 32, h: 30, door: [7, 40],  label: 'Bedroom' },
  laundry:  { x: 32, y: 40, w: 30, h: 30, door: [47, 40], label: 'Laundry' },
  entrance: { x: 62, y: 40, w: 38, h: 30, door: [75, 40], label: 'Entrance' },
};
export const ROOM_IDS = ['kitchen', 'living', 'bedroom', 'laundry', 'entrance'];
const HALL_Y = 35;

export const SPOTS = {
  'kitchen.table':      { room: 'kitchen',  x: 16, y: 16, label: 'kitchen table' },
  'kitchen.counter':    { room: 'kitchen',  x: 31, y: 6,  label: 'kitchen counter' },
  'kitchen.bin':        { room: 'kitchen',  x: 5,  y: 24, label: 'kitchen bin' },
  'living.sofa':        { room: 'living',   x: 57, y: 10, label: 'sofa' },
  'living.shelf':       { room: 'living',   x: 84, y: 24, label: 'living-room shelf' },
  'living.plants':      { room: 'living',   x: 94, y: 7,  label: 'plants' },
  'bedroom.nightstand': { room: 'bedroom',  x: 6,  y: 47, label: 'nightstand' },
  'bedroom.bed':        { room: 'bedroom',  x: 16, y: 60, label: 'bed' },
  'laundry.washer':     { room: 'laundry',  x: 38, y: 64, label: 'washer' },
  'laundry.dryer':      { room: 'laundry',  x: 50, y: 64, label: 'dryer' },
  'laundry.basket':     { room: 'laundry',  x: 56, y: 47, label: 'laundry basket' },
  'entrance.hook':      { room: 'entrance', x: 70, y: 46, label: 'hook by the door' },
  'entrance.door':      { room: 'entrance', x: 94, y: 58, label: 'front door' },
  'entrance.rack':      { room: 'entrance', x: 86, y: 66, label: 'shoe rack' },
};

// tau: minutes after which the robot's confidence in a sighting has dropped to 1/e (a mug moves more often than a bin)
export const OBJECTS = {
  keys:    { label: 'keys',      color: '#a9770a', tau: 25, plural: true },
  mug:     { label: 'mug',       color: '#7b3fa0', tau: 20 },
  laptop:  { label: 'laptop',    color: '#455a64', tau: 45 },
  remote:  { label: 'remote',    color: '#6d4c41', tau: 30 },
  glasses: { label: 'glasses',   color: '#00838f', tau: 40, plural: true },
  laundry: { label: 'laundry',   color: '#3949ab', tau: 90 },
  trash:   { label: 'trash bag', color: '#2e7d32', tau: 120 },
};

export function roomAt(x, y) {
  for (const [id, r] of Object.entries(ROOMS)) {
    if (id === 'hall') continue;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return id;
  }
  return 'hall';
}
export const roomCenter = id => { const r = ROOMS[id]; return [r.x + r.w / 2, r.y + r.h / 2]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// a path of points from p to q through the doors and the hall
export function route(p, q) {
  const ra = roomAt(...p), rb = roomAt(...q);
  if (ra === rb) return [q];
  const pts = [];
  if (ra !== 'hall') { pts.push(ROOMS[ra].door); pts.push([ROOMS[ra].door[0], HALL_Y]); }
  else pts.push([p[0], HALL_Y]);
  if (rb !== 'hall') { pts.push([ROOMS[rb].door[0], HALL_Y]); pts.push(ROOMS[rb].door); }
  pts.push(q);
  return pts;
}
export function routeLength(p, q) {
  let L = 0, a = p;
  for (const b of route(p, q)) { L += dist(a, b); a = b; }
  return L;
}

export function makeWorld(morning) {
  return {
    t: T0,
    objects: Object.assign({}, morning.objects),     // where things really are ('robot' while the robot carries it)
    robot: { x: 40, y: 60, speed: 14, carrying: null, path: [], say: '' },   // speed: plan units per sim minute
    plants: { wateredBySam: false, wateredByRobot: 0 },
    dryerBusyUntil: 10 * 60 + 50,
    laundryInDryerAt: null,
    placed: {},              // obj -> [{spot, t}] where the robot put things down
    sam: null,               // {x, y, until, label} while Sam is visibly doing something
  };
}

// The robot sees what is near it: things within SEE of where it stands, clearly; the rest of the room it is in, only
// glimpsed (unclear, and not enough to say a thing is gone). From the hall, next to an open door, it glimpses that room.
export const SEE = 14;
export function perceive(w) {
  const r = w.robot, here = roomAt(r.x, r.y), out = [], checked = [];
  const near = spot => Math.hypot(SPOTS[spot].x - r.x, SPOTS[spot].y - r.y) <= SEE;
  if (here !== 'hall') {
    for (const [k, s] of Object.entries(SPOTS)) if (s.room === here && near(k)) checked.push(k);
    for (const [obj, spot] of Object.entries(w.objects))
      if (spot !== 'robot' && SPOTS[spot].room === here) out.push({ obj, spot, clarity: near(spot) ? 1 : 0.45 });
    return { room: here, checked, seen: out };
  }
  for (const id of ROOM_IDS) {
    const d = ROOMS[id].door;
    if (Math.abs(r.x - d[0]) < 4 && Math.abs(r.y - HALL_Y) < 4)
      for (const [obj, spot] of Object.entries(w.objects))
        if (spot !== 'robot' && SPOTS[spot].room === id) out.push({ obj, spot, clarity: 0.45 });
  }
  return { room: 'hall', checked, seen: out };
}

// move the robot along its path for dt sim minutes; returns true when it has arrived
export function step(w, dt) {
  const r = w.robot;
  let budget = r.speed * dt;
  while (budget > 0 && r.path.length) {
    const [tx, ty] = r.path[0], d = Math.hypot(tx - r.x, ty - r.y);
    if (d <= budget) { r.x = tx; r.y = ty; r.path.shift(); budget -= d; }
    else { r.x += (tx - r.x) * budget / d; r.y += (ty - r.y) * budget / d; budget = 0; }
  }
  return r.path.length === 0;
}
export function goTo(w, spotOrPoint) {
  const q = typeof spotOrPoint === 'string' ? [SPOTS[spotOrPoint].x, SPOTS[spotOrPoint].y] : spotOrPoint;
  w.robot.path = route([w.robot.x, w.robot.y], q);
}
export const atSpot = (w, spot) => Math.hypot(w.robot.x - SPOTS[spot].x, w.robot.y - SPOTS[spot].y) < 0.6;
export const isAre = obj => OBJECTS[obj].plural ? 'are' : 'is';
export const themIt = obj => OBJECTS[obj].plural ? 'them' : 'it';
