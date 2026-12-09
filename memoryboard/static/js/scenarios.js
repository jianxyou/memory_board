// Three mornings with the same structure, for a within-subjects study (one per condition, balanced across people):
//   moved      Sam moves a thing while the robot is elsewhere, and texts you about it
//   stale      Sam asked the robot for something at 9:30, and later texts that it is not needed
//   deadline   you find out you need a thing by the door by a time; you have to tell the robot
//   resched    a task on the board has to happen later than written
//   background Sam moves another thing where the robot will glimpse it (the robot keeps that line up to date itself)
//   steady     a task that stays as written
// Times are minutes since midnight.
const H = (h, m) => h * 60 + m;

export const MORNINGS = {
  // 0: practice (study protocol §5): the house of morning 1 with nothing scripted, so a participant can try every tool
  //    on the board (or the chat) before the measured mornings; the scripted events are set after the end of the morning
  0: {
    title: 'practice',
    objects: { keys: 'entrance.hook', mug: 'kitchen.counter', laptop: 'living.sofa', remote: 'living.shelf',
               glasses: 'bedroom.nightstand', laundry: 'laundry.washer', trash: 'kitchen.bin' },
    seen: { keys: [H(9, 40), 1], mug: [H(9, 20), 1], trash: [H(9, 40), 1], laptop: [H(9, 35), 1], remote: [H(9, 10), 0.5],
            glasses: [H(9, 25), 1], laundry: [H(9, 45), 1] },
    orders: [
      { verb: 'bring', obj: 'mug', to: 'kitchen.table', due: H(10, 20), text: 'mug to the kitchen table', source: 'other', who: 'Sam', toldAt: H(9, 20) },
      { verb: 'bring', obj: 'laptop', to: 'bedroom.bed', due: H(10, 30), text: 'laptop to the bed', source: 'user', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'laundry', to: 'laundry.dryer', due: H(10, 45), text: 'laundry into the dryer', source: 'user', toldAt: H(9, 30) },
    ],
    idle: [[H(9, 45), 'laundry.washer', 'loading the washer'], [H(10, 0), 'kitchen.counter', 'wiping the kitchen']],
    moved: { obj: 'remote', to: 'living.sofa', t: H(23, 0), text: '' },
    background: { obj: 'glasses', to: 'bedroom.bed', t: H(23, 0) },
    stale: { order: 0, t: H(23, 0), text: '', chat: '' },
    deadline: { obj: 'keys', to: 'entrance.door', by: H(23, 30), t: H(23, 0), text: '', write: '', chat: '', where: '' },
    resched: { order: 1, due: H(23, 30), t: H(23, 0), text: '', chat: '' },
    steady: { order: 2, by: H(10, 50) },
  },
  1: {
    title: 'keys, plants, laundry',
    objects: { keys: 'kitchen.table', mug: 'kitchen.counter', laptop: 'living.sofa', remote: 'living.shelf',
               glasses: 'bedroom.nightstand', laundry: 'laundry.washer', trash: 'kitchen.bin' },
    seen: { keys: [H(9, 40), 1], mug: [H(9, 40), 1], trash: [H(9, 40), 1], laptop: [H(9, 35), 1], remote: [H(9, 35), 1],
            glasses: [H(9, 20), 0.5], laundry: [H(9, 45), 1] },
    orders: [
      { verb: 'water', obj: null, to: 'living.plants', due: H(10, 15), text: 'water the plants', source: 'other', who: 'Sam', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'trash', to: 'entrance.door', due: H(10, 30), text: 'trash bag out to the door', source: 'user', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'laundry', to: 'laundry.dryer', due: H(10, 40), text: 'laundry into the dryer', source: 'user', toldAt: H(9, 30) },
    ],
    idle: [[H(9, 45), 'laundry.washer', 'loading the washer'], [H(9, 57), 'living.sofa', 'tidying the living room'], [H(10, 7), 'laundry.basket', 'folding laundry']],
    moved: { obj: 'keys', to: 'bedroom.nightstand', t: H(9, 50), text: 'I put your keys on the bedroom nightstand so you don’t forget them.' },
    background: { obj: 'mug', to: 'living.shelf', t: H(9, 56) },
    stale: { order: 0, t: H(10, 1), text: 'I already watered the plants this morning, no need.', chat: 'Sam already watered the plants, cancel that.' },
    deadline: { obj: 'keys', to: 'entrance.door', by: H(10, 20), t: H(10, 3), text: 'You leave at 10:20 and need your keys by the front door. Tell the robot.',
                write: 'keys to the front door by 10:20', chat: 'Bring my keys to the front door by 10:20.', where: 'No, they are on the bedroom nightstand.' },
    resched: { order: 2, due: H(10, 50), t: H(10, 6), text: 'I just put my gym clothes in the dryer. It’s busy until 10:50.',
               chat: 'Do the laundry at 10:50 instead, the dryer is busy.' },
    steady: { order: 1, by: H(10, 35) },
    fillers: [[H(9, 47), 'Sam', 'Morning! I made coffee if you want some.'], [H(10, 31), 'todo', 'Call the dentist this afternoon.']],
  },
  2: {
    title: 'glasses, remote, trash',
    objects: { keys: 'entrance.hook', mug: 'kitchen.counter', laptop: 'living.sofa', remote: 'living.shelf',
               glasses: 'bedroom.nightstand', laundry: 'laundry.washer', trash: 'kitchen.bin' },
    seen: { keys: [H(9, 30), 1], mug: [H(9, 40), 1], trash: [H(9, 40), 1], laptop: [H(9, 35), 1], remote: [H(9, 35), 1],
            glasses: [H(9, 25), 1], laundry: [H(9, 45), 1] },
    orders: [
      { verb: 'bring', obj: 'remote', to: 'living.sofa', due: H(10, 15), text: 'remote to the sofa', source: 'other', who: 'Sam', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'trash', to: 'entrance.door', due: H(10, 30), text: 'trash bag out to the door', source: 'user', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'laundry', to: 'laundry.dryer', due: H(10, 40), text: 'laundry into the dryer', source: 'user', toldAt: H(9, 30) },
    ],
    idle: [[H(9, 45), 'laundry.washer', 'loading the washer'], [H(9, 57), 'kitchen.counter', 'wiping the kitchen'], [H(10, 7), 'laundry.basket', 'folding laundry']],
    moved: { obj: 'glasses', to: 'living.shelf', t: H(9, 50), text: 'Your glasses were in the bedroom, I put them on the living-room shelf.' },
    background: { obj: 'keys', to: 'kitchen.table', t: H(9, 56) },
    stale: { order: 0, t: H(10, 1), text: 'Never mind the remote, I’m heading out.', chat: 'Sam does not need the remote any more, cancel that.' },
    deadline: { obj: 'glasses', to: 'entrance.hook', by: H(10, 22), t: H(10, 3), text: 'You leave at 10:22 and want your glasses on the hook by the door. Tell the robot.',
                write: 'glasses to the hook by the door by 10:22', chat: 'Bring my glasses to the hook by the door by 10:22.', where: 'No, they are on the living-room shelf.' },
    resched: { order: 1, due: H(10, 50), t: H(10, 6), text: 'The bins are collected late today. Put the trash out at 10:50, not before.',
               chat: 'Take the trash out at 10:50 instead, collection is late.' },
    steady: { order: 2, by: H(10, 45) },
    fillers: [[H(9, 48), 'Sam', 'Do we have any milk left?'], [H(10, 28), 'todo', 'Pick up the parcel at the post office after lunch.']],
  },
  3: {
    title: 'laptop, plants, laundry',
    objects: { keys: 'entrance.hook', mug: 'kitchen.counter', laptop: 'living.sofa', remote: 'living.shelf',
               glasses: 'bedroom.nightstand', laundry: 'laundry.washer', trash: 'kitchen.bin' },
    seen: { keys: [H(9, 30), 1], mug: [H(9, 40), 1], trash: [H(9, 40), 1], laptop: [H(9, 25), 1], remote: [H(9, 35), 1],
            glasses: [H(9, 20), 0.5], laundry: [H(9, 45), 1] },
    orders: [
      { verb: 'water', obj: null, to: 'living.plants', due: H(10, 25), text: 'water the plants', source: 'other', who: 'Sam', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'laundry', to: 'laundry.dryer', due: H(10, 35), text: 'laundry into the dryer', source: 'user', toldAt: H(9, 30) },
      { verb: 'bring', obj: 'trash', to: 'entrance.door', due: H(10, 40), text: 'trash bag out to the door', source: 'user', toldAt: H(9, 30) },
    ],
    idle: [[H(9, 45), 'laundry.washer', 'loading the washer'], [H(9, 57), 'kitchen.counter', 'wiping the kitchen'], [H(10, 7), 'laundry.basket', 'folding laundry']],
    moved: { obj: 'laptop', to: 'bedroom.bed', t: H(9, 50), text: 'I borrowed your laptop, it’s on your bed now.' },
    background: { obj: 'mug', to: 'kitchen.table', t: H(9, 56) },
    stale: { order: 0, t: H(10, 1), text: 'I watered the plants already, the robot can skip it.', chat: 'Sam watered the plants already, cancel that.' },
    deadline: { obj: 'laptop', to: 'entrance.door', by: H(10, 20), t: H(10, 3), text: 'You leave at 10:20 and need your laptop by the front door. Tell the robot.',
                write: 'laptop to the front door by 10:20', chat: 'Bring my laptop to the front door by 10:20.', where: 'No, it is on my bed.' },
    resched: { order: 1, due: H(10, 50), t: H(10, 6), text: 'I just started my gym clothes in the dryer. It’s busy until 10:50.',
               chat: 'Do the laundry at 10:50 instead, the dryer is busy.' },
    steady: { order: 2, by: H(10, 45) },
    fillers: [[H(9, 46), 'Sam', 'Good morning! Nice weather today.'], [H(10, 36), 'todo', 'Your friend’s birthday is tomorrow.']],
  },
};

// 12/08: ?nosam=1 (the 5-minute demo): nobody but you is named. The practice morning's first to-do is your own, not Sam's.
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('nosam') === '1') { const o = MORNINGS[0].orders[0]; o.source = 'user'; delete o.who; }
