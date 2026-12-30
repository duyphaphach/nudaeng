// How he behaves: walking, falling, being petted, dragged and fed, holding an edge. It works for every model, because it only uses what `make` returns (see models/README.md).
import { at, clamp, cookie, heart, keys, line, show } from './draw.mjs';
import { GROUPS, STATES } from './states.mjs';

/** Brings the model to life in #stage. The desktop app passes `PET`, the page in the browser does not. Returns what the app can ask him to do. */
export function start(model, PET = {}) {
const AWAY = PET.away ?? 25, stage = document.querySelector('#stage'), hint = document.querySelector('#hint'), menu = document.querySelector('#states');
/** The measurements of the model. He is held by the neck, and facing left is the same drawing mirrored around the line x = MIRROR. */
const { neck: SCRUFF, feet: FEET, middle: MIRROR, tall: TALL, face: FACE, mouth: MOUTH, touch: TOUCH } = model.body, { speed: SPEED, edges: HOLDS } = model;
/** The floor, him, and what flies around him. Only a layer that changed is drawn again, so a picture that moves is loaded once. */
stage.innerHTML = '<g></g><g></g><g></g>';
const [ground, him, air] = stage.children, drawn = new Map(), layer = (node, picture) => { if (drawn.get(node) !== picture) { drawn.set(node, picture); node.innerHTML = picture; } };
const GRAVITY = 4200, FLOOR_ROOM = PET.floorRoom ?? 70;
const HINT = 'Pet his head, poke him, pick him up, shake him, give him a cookie, or click the floor to call him.', FLY_HINT = 'You are the fly now. Go near the bat.', PEEK_HINT = 'Drag him to any edge of the window and he holds on. Come close and he looks out. Click to bring him back.';

let width = 1000, floor = 700, clock = 0, state = 'idle', began = 0, ends = Infinity, next = 'idle', mode = 'ground', lastTouch = 0, dozing = false;
let press = null, carried = false, petted = 0, pokes = [], swing = -9, flatUntil = -9, landed = -9, ready = 0, attention = 0, headTurn = 0, startled = -9;
/** What he shows for his state, for walking and in your hand: the plain picture or one of the model's acts. `shown` is the one on the screen now, and at `change` he takes another. */
let act = 'idle', stride = 'walk', grip = 'held', shown = 'idle', change = Infinity, disguise = { stalk: 'stalk', pounce: 'pounce' };
/** Where he is walking to, how far his legs have got, how fast he goes, and which way he faces. */
let goal = null, steps = 0, pace = 1, face = 1, called = -9;
/** Holding an edge: which edge of the window, whether he is there yet, and how far he leans out. Shaking: the last turns of the hand, and when he got dizzy. */
let side = 'right', atEdge = false, out = 0, wear = null, shakes = [], woozy = -9;
/** Hidden: only a bit of him shows at the edge. `gone` is how far he went, from 0 to 1. */
let tucked = false, gone = 0;
const dog = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0, squash: 0, push: 0, belly: 0 }, look = [0, 0], bits = [];
const pointer = { x: 0, y: 0, vx: 0, vy: 0, here: false, moved: -9 };
/** A trip is one part of a hunt. He does only this until it ends, and `done` says if he got there. `pose` is the picture it wants: a state and a time in its loop. */
let trip = null, pose = null, loaded = false;
/** Also true for a moment between two parts of a hunt. */
const onHunt = () => !!(trip || pose || mode === 'leap' || mode === 'perch');

function resize() {
  const r = stage.getBoundingClientRect(), before = width;
  width = Math.max(640, (PET.room ?? 800) * r.width / r.height);
  const tall = width * r.height / r.width;
  floor = tall - FLOOR_ROOM;
  stage.setAttribute('viewBox', `0 0 ${width} ${tall}`);
  dog.x = dog.x ? dog.x * width / before : PET.desk ? width - 420 : width / 2 + 10;
  if (mode === 'ground') dog.y = floor;
  if (state === 'peek' && goal !== null) goal = beyond();
}
const plate = () => [Math.min(width - 95, width / 2 + 340), floor + 6];

/** Takes one of the names at random. He takes all of them before he starts again, and never one twice in a row. */
const taken = new Map();
function pick(from, name) {
  const all = Object.keys(from?.[name] ?? {}); if (all.length < 2) return all[0];
  const { last, left } = taken.get(from[name]) ?? { left: all }, rest = left.length ? left : all.filter((one) => one !== last), next = rest[Math.floor(Math.random() * rest.length)];
  taken.set(from[name], { last: next, left: (left.length ? left : all).filter((one) => one !== next) }); return next;
}
const pickAct = (name) => pick(model.acts, name) ?? name, linesOf = (name) => model.acts?.[name.split('.')[0]]?.[name] ?? [];
/** How long he does one act before he takes another, in seconds. */
const STAY = { sleep: 90 }, stay = (name) => clock + (STAY[name] ?? 30);
/** The line of an act waits until he has said the news. When he is doing something else by then, he does not say it. */
let joke = null, joked = -99;
function quip(name, lines, gap = 20) { joke = lines.length && clock - joked > gap && !onHunt() ? { name, text: one(...lines), from: clock + (must ? 4 : 0.8) } : null; }
function another(name) { act = name; began = clock; dog.push -= 1.1; change = stay(state); quip(act, linesOf(act), state === 'idle' ? 60 : 90); hint.textContent = advice(); }
const advice = () => (act === 'error' && model.swats ? FLY_HINT : state === 'peek' ? PEEK_HINT : HINT);

/** What he says. `must` is a line from Claude that stays until it is dealt with. Only the desktop app shows it. */
let words = { text: '', ends: 0, asks: false }, must = '', chuckled = -99;
/** `short` is how long he says it when a joke waits. `asks`: it is a question for you, so the app shows it in color. */
const talk = (text, seconds = 2.5, short = seconds, asks = false) => { words = { text, asks, ends: clock + (joke ? short : seconds) }; };
const one = (...lines) => lines[Math.floor(Math.random() * lines.length)];
/** How far he goes when he hides. A model that does not say it goes a bit more than half the way to where his bubble points. */
const deep = () => { const { line, mouth, hide } = HOLDS[side], [x, y] = mouth(0.1); return hide ?? 0.58 * Math.max(0, { left: x - line, right: line - x, top: y - line, bottom: line - y }[side]); };
/** Where the corner of the drawing goes while he holds an edge, so that its line for that edge lies on the edge. */
const corner = (far = gone && gone * deep()) => ({ left: [-HOLDS.left.line - far, dog.y - FEET], right: [width - HOLDS.right.line + far, dog.y - FEET], top: [dog.x - 200, -HOLDS.top.line - far], bottom: [dog.x - 200, floor + FLOOR_ROOM - HOLDS.bottom.line + far] })[side];
/** Where his bubble points, in units of the window, and on which side of him it goes. */
function mouth() {
  if (state === 'peek' && atEdge && mode === 'ground') { const [x, y] = HOLDS[side].mouth(out), [left, top] = corner(); return [left + x, top + y, { left: 'right', right: 'left', top: 'down', bottom: 'up' }[side]]; }
  const [across, up] = [model.above[shown] ?? 0].flat().length > 1 ? model.above[shown] : [0, model.above[shown] ?? 0], x = model.crown + across;
  return [dog.x + (face > 0 ? x : 2 * MIRROR - x) - SCRUFF[0], dog.y - TALL - up, 'up'];
}
/** What he goes back to. On the desktop Claude decides it, on the page it is always idle. */
let work = 'idle';
const swatting = () => model.swats && act === 'error' && !(PET.desk && ends === Infinity);
/** What he wears at an edge, where the rest of an act has no room. It goes with his work. When he wears the same as before, he says nothing about it. */
function dressUp(news = true) {
  const before = wear; wear = pick(model.looks, work) ?? null; if (side === 'top' && model.high?.includes(wear)) wear = null; change = clock + (work === 'idle' ? 240 : 45);
  if (news || wear !== before) quip(wear, wear ? model.looks[work][wear] : linesOf(work), news ? 20 : 90);
}
/** Changes what he does. `until` and `then` make it a visit that ends by itself. */
function play(name, { from = 0, until = Infinity, then = name, as = name === 'idle' ? name : pickAct(name) } = {}) {
  if (state === 'peek' && atEdge) leaveEdge();
  atEdge = false; out = gone = 0;
  state = name; act = as; change = stay(name); quip(act, linesOf(act)); began = clock - from; ends = clock + until - from; next = then; dog.push -= 1.1; dozing = false; goal = null;
  if (name === 'peek') { side = dog.x < width / 2 ? 'left' : 'right'; goal = beyond(); pace = 1.8; }
  else if (!['idle', 'walk', 'carry'].includes(name)) face = 1;
  hint.textContent = advice();
  for (const b of menu.children) b.setAttribute('aria-pressed', String(b.dataset.state === (ends === Infinity ? name : then)));
}
/** Where he walks to, to hold that side. */
const beyond = () => (side === 'left' ? -140 : width + 140);
/** The edge under the pointer, if any. */
const edgeAt = () => (pointer.x < (PET.reach ?? 70) ? 'left' : pointer.x > width - (PET.reach ?? 70) ? 'right' : pointer.y < (PET.reach ?? 60) ? 'top' : pointer.y > floor + FLOOR_ROOM - (PET.reach ?? 48) ? 'bottom' : null);
function hold(edge, y = pointer.y + 230) {
  play('peek'); goal = null; side = edge; atEdge = true; mode = 'ground'; dressUp(); dog.vx = dog.vy = dog.angle = dog.spin = 0; face = 1;
  dog.y = edge === 'left' || edge === 'right' ? Math.max(480, Math.min(floor, y)) : floor; dog.x = Math.max(190, Math.min(width - 190, dog.x));
}
/** Lets go of the edge, close to where he was. */
function leaveEdge() {
  if (side === 'left' || side === 'right') { dog.x = side === 'left' ? 165 : width - 165; face = side === 'left' ? 1 : -1; }
  if (side === 'top') dog.y = FEET - HOLDS.top.line;
  mode = dog.y < floor ? 'air' : 'ground'; dog.vx = dog.vy = 0;
  if (side === 'bottom') hop(700);
}
/** How far the pointer is from where he holds on. */
const edgeGap = () => (side === 'left' || side === 'right' ? Math.hypot(pointer.x - (side === 'left' ? 0 : width), 0.6 * (pointer.y - dog.y + 260)) : side === 'top' ? Math.hypot(0.9 * (pointer.x - dog.x), 0.6 * (pointer.y - 230)) : Math.hypot(0.9 * (pointer.x - dog.x), pointer.y - floor - FLOOR_ROOM));
/** He falls asleep in steps, and wakes with a jump. */
const sleep = () => { play('doze', { from: 0.1, until: 3.7, then: 'sleep' }); dozing = true; };
const wake = () => play('doze', { from: 3.8, until: 4.75, then: work === 'sleep' ? 'idle' : work });
const asleep = () => state === 'sleep' || (state === 'doze' && dozing);
const home = () => (ends === Infinity ? state : next);
const hop = (speed) => { if (mode === 'ground') { mode = 'air'; dog.vy = -speed; } };
const hearts = (count) => { for (let i = 0; i < count; i++) bits.push({ kind: 'heart', x: dog.x + (Math.random() - 0.5) * 190, y: dog.y - TALL + 40 + Math.random() * 40, vx: (Math.random() - 0.5) * 50, vy: -110 - Math.random() * 70, turn: (Math.random() - 0.5) * 40, age: 0, life: 1.3 }); };

// ---- The pointer ----
const own = () => { const x = pointer.x - dog.x + SCRUFF[0]; return [face > 0 ? x : 2 * MIRROR - x, pointer.y - dog.y + FEET]; };
const free = () => !onHunt() && mode === 'ground' && ends === Infinity && petted < 0.35;
function walkTo(x, speed = 1.25) { if (state === 'idle') act = 'idle'; if (goal === null && state !== 'carry') { stride = pickAct('walk'); quip(stride, linesOf(stride)); } goal = Math.max(150, Math.min(width - 150, x)); pace = speed; }
function touched() {
  if (state === 'peek' && atEdge) return null;
  const [x, y] = own(), within = (l, r, t, b) => x > l && x < r && y > t && y < b;
  const [head, body] = TOUCH[shown] ?? TOUCH.standing;
  return within(...head) ? 'head' : within(...body) ? 'body' : null;
}
const onPlate = () => !PET.desk && Math.hypot(pointer.x - plate()[0], pointer.y - plate()[1] + 30) < 80;
const mouthGap = () => { const [x, y] = own(); return Math.hypot(x - MOUTH[0], y - MOUTH[1]); };

function follow(e) {
  const r = stage.getBoundingClientRect(), x = (e.clientX - r.left) * width / r.width, y = (e.clientY - r.top) * width / r.width, dx = x - pointer.x;
  const gone = Math.max(0.008, clock - pointer.moved), blend = Math.min(1, gone * 30);
  pointer.vx += ((x - pointer.x) / gone - pointer.vx) * blend; pointer.vy += ((y - pointer.y) / gone - pointer.vy) * blend;
  Object.assign(pointer, { x, y, here: PET.desk || e.clientY < r.bottom, moved: clock }); lastTouch = clock;
  return dx;
}
function poke(where) {
  if (PET.poked?.()) return;
  if (where === 'edge' || state === 'peek') { play(work); return; }
  if (asleep()) { wake(); talk(one('I was not asleep.', 'Huh? What?')); return; }
  talk(where === 'head' ? one('Hey!', 'Boop.') : one('That tickles.', 'My belly!', 'Hey!'), 1.8);
  dog.push -= where === 'head' ? 2.4 : 1.8; headTurn += (own()[0] < MIRROR ? 1 : -1) * 9; startled = clock;
  pokes = [...pokes.filter((p) => clock - p < 2.5), clock];
  if (pokes.length >= 4) { pokes = []; talk(model.swats ? 'Where is that fly?' : 'Stop poking me!', 4); play('error', { until: 8, then: home(), as: model.swats ? 'error' : undefined }); }
}
function feed() {
  carried = false; const after = home();
  play('eat', { until: model.eating, then: ['hungry', 'sleep', 'error', 'doze', 'peek'].includes(after) ? (['hungry', 'sleep', 'error'].includes(work) ? 'idle' : work) : after });
  joke = null; talk(one(...(linesOf(act).length ? linesOf(act) : ['Yum!', 'A cookie!', 'More, please.'])), 3);
  dog.belly = Math.min(0.24, dog.belly + 0.04);
}
stage.addEventListener('pointerdown', (e) => {
  follow(e); e.preventDefault();
  if (state === 'peek' && atEdge && (tucked || edgeGap() < (side === 'top' ? 200 : 110 + 190 * out))) press = { x: pointer.x, y: pointer.y, where: 'edge', touch: e.pointerType === 'touch' };
  else if (onPlate() && !swatting()) carried = true;
  else if (swatting()) { if (clock - swing > 0.75) swing = clock; }
  else if (touched()) press = { x: pointer.x, y: pointer.y, where: touched(), touch: e.pointerType === 'touch' };
  else if (!PET.desk && pointer.y > floor - 60) { if (state !== 'idle') play('idle'); walkTo(pointer.x, 1.6); called = clock; }
});
addEventListener('pointermove', (e) => {
  const dx = follow(e);
  if (press && trip === null && mode === 'perch' && Math.hypot(pointer.x - press.x, pointer.y - press.y) > (PET.slack ?? 18)) PET.taken?.();
  if (press && mode !== 'held' && !(press.touch && press.where === 'head') && Math.hypot(pointer.x - press.x, pointer.y - press.y) > (PET.slack ?? 18)) { halt(); if (asleep() || ['peek', 'stalk', 'pounce', 'carry'].includes(state)) play(work === 'sleep' ? 'idle' : work); if (state === 'idle') act = 'idle'; mode = 'held'; joke = null; grip = pickAct('held'); talk(one(...(linesOf(grip).length ? linesOf(grip) : ['Whoa!', 'Where are we going?', 'I can walk, you know.']))); goal = null; face = 1; shakes = []; }
  if ((!press || press.touch) && !carried && mode === 'ground' && !swatting() && touched() === 'head') petted = Math.min(1.3, petted + Math.abs(dx) / 420);
  if (carried && asleep() && mouthGap() < 260) wake();
  if (mode === 'held' && Math.abs(pointer.vx) > 500 && Math.sign(pointer.vx) !== shakes.at(-1)?.way) {
    shakes = [...shakes.filter((s) => clock - s.at < 1.4), { way: Math.sign(pointer.vx), at: clock }];
    if (shakes.length >= 5) woozy = clock;
  }
});
function release() {
  if (carried) { if (mouthGap() < 150) feed(); else { carried = false; bits.push({ kind: 'cookie', x: pointer.x, y: pointer.y, vx: 0, vy: 0, turn: 0, age: 0, life: 1.6 }); } }
  if (mode === 'held' && edgeAt()) { mode = 'ground'; hold(edgeAt()); talk(one('Got it.', 'I live here now.', 'Holding on.')); }
  else if (mode === 'held') { const old = clock - pointer.moved > 0.08; mode = 'air'; dog.vx = old ? 0 : clamp(Math.abs(pointer.vx) / 1500) * 1500 * Math.sign(pointer.vx); dog.vy = old ? 0 : Math.max(-1500, Math.min(900, pointer.vy)); }
  else if (press && Math.hypot(pointer.x - press.x, pointer.y - press.y) <= (PET.slack ?? 18)) poke(press.where);
  press = null;
}
addEventListener('pointerup', (e) => { follow(e); release(); });
addEventListener('pointercancel', release);
if (!PET.desk) document.addEventListener('pointerleave', () => { pointer.here = false; });
addEventListener('keydown', (e) => { const name = Object.values(GROUPS).flat()[+e.key - 1]; if (name && !e.metaKey && !e.ctrlKey) play(name); });

// ---- Movement ----
const ease = (from, to, speed, dt) => from + (to - from) * (1 - Math.exp(-speed * dt));
function move(dt) {
  dog.push += (-300 * dog.squash - 13 * dog.push) * dt; dog.squash = Math.max(-0.3, Math.min(0.22, dog.squash + dog.push * dt));
  dog.belly = Math.max(0, dog.belly - 0.0015 * dt); headTurn = ease(headTurn, 0, 5, dt); petted = Math.max(0, petted - 0.75 * dt);
  if (trip) { const { done } = trip.way.next(dt); if (done) end(true); }
  if (mode === 'held') {
    const x = ease(dog.x, pointer.x, 22, dt), y = ease(dog.y, Math.min(floor + 10, pointer.y + FEET - SCRUFF[1]), 22, dt), speed = (x - dog.x) / dt;
    dog.spin += (-70 * (dog.angle - Math.max(-55, Math.min(55, speed * 0.035))) - 5 * dog.spin) * dt; dog.x = x; dog.y = y;
  } else {
    dog.spin += (-160 * dog.angle - 16 * dog.spin) * dt;
    if (mode === 'air') {
      dog.vy += GRAVITY * dt; dog.y += dog.vy * dt; dog.x += dog.vx * dt;
      if (dog.x < 130 || dog.x > width - 130) { dog.vx *= -0.5; dog.x = Math.max(130, Math.min(width - 130, dog.x)); }
      if (dog.y >= floor) { dog.y = floor; dog.push -= Math.min(5, dog.vy / 420); if (dog.vy > 1300) { dog.vy *= -0.28; dog.vx *= 0.5; } else { mode = 'ground'; dog.vx = dog.vy = 0; if (clock - woozy < 3) { woozy = -9; talk('Everything is spinning...', 4.5); play('dizzy', { until: 4.8, then: home() }); } } landed = clock; }
    }
  }
  dog.angle += dog.spin * dt;
  if (free()) {
    const gap = pointer.x - dog.x, away = Math.abs(gap) > 420, rested = clock - pointer.moved;
    if (carried && ['idle', 'walk', 'hungry', 'eat', 'question', 'done', 'read', 'carry', 'peek'].includes(state) && mouthGap() > 230) { if (state !== 'idle' && state !== 'walk') play('idle'); walkTo(pointer.x - Math.sign(gap) * 60, 2); }
    else if (state === 'idle' && goal === null) {
      if (!PET.desk && pointer.here && away && rested > 0.7 && called < pointer.moved) { called = clock; walkTo(pointer.x - Math.sign(gap) * 230); }
      else if (PET.desk ? !PET.still?.() && Math.random() < 0.03 * dt : clock - lastTouch > 6 && Math.random() < 0.25 * dt) {
        const what = Math.random(), funny = Object.keys(model.acts?.idle ?? {}).length > 1;
        if (what < (funny ? 0.45 : 0.65)) walkTo(PET.desk ? dog.x + (Math.random() - 0.5) * 2400 : 150 + Math.random() * (width - 300), 0.9);
        else if (!funny || what > 0.8) play('read', { until: 9.6, then: 'idle' });
        else if (act === 'idle') { let name = pickAct('idle'); if (name === 'idle') name = pickAct('idle'); another(name); change = clock + 2 * model.seconds(name); }
      }
    } else if ((state === 'walk' || state === 'carry') && goal === null) { if (state === 'carry' && clock > change) another(pickAct('carry')); walkTo(dog.x > width / 2 ? 0 : width, 1); }
    if (goal !== null) {
      const left = goal - dog.x, step = SPEED * pace * dt;
      if (Math.abs(left) <= Math.max(step, 4)) { goal = null; dog.push -= 0.5; if (state === 'peek') { atEdge = true; began = clock; dressUp(); } }
      else { face = Math.sign(left); dog.x += face * step; steps += pace * dt; }
    }
  }
  if (state === 'peek' && atEdge) gone = ease(gone, tucked ? 1 : 0, 7, dt);
  if (state === 'peek' && atEdge) out = ease(out, tucked ? 0.1 : PET.still?.() || (PET.desk && ['question', 'done', 'error'].includes(work)) || pointer.here && clock - pointer.moved < 8 && edgeGap() < 430 ? 1 : 0.1, 5, dt);
  if (clock >= ends) { const fed = state === 'eat', slept = dozing; play(next); dozing = slept && next === 'sleep'; if (fed) { hop(760); hearts(5); } }
  // In a long state he does another act now and then, at the end of a loop. Doing nothing is the rest between two acts.
  if (clock > change && ends === Infinity && (mode === 'ground' || mode === 'perch') && !trip) {
    if (state === 'peek') { if (atEdge) dressUp(false); }
    else if (state === 'idle') { if (act !== 'idle') another('idle'); }
    else if (!['walk', 'carry'].includes(state) && !swatting() && (clock - began) % model.seconds(act) <= dt && Object.keys(model.acts?.[state] ?? {}).length > 1) another(pickAct(state));
  }
  if (joke && clock > joke.from) { if ((state === 'peek' ? wear : shown) !== joke.name || clock - joke.from > 9) joke = null; else if (clock > words.ends) { const { text } = joke; joke = null; joked = clock; talk(text, 4); } }
  if (state === 'idle' && ends === Infinity && mode === 'ground' && goal === null && clock - lastTouch > AWAY) sleep();
  else if (dozing && clock - lastTouch < 0.1 && (PET.desk || mouthGap() < 330)) wake();
  if (petted > 0.35 && Math.random() < 3.2 * dt) hearts(1);
  if (petted > 0.35 && clock - chuckled > 25) { chuckled = clock; talk(one('Hehe.', 'Right there.', 'Do not stop.')); }
  for (const b of bits) { b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.kind === 'cookie') { b.vy += GRAVITY * 0.6 * dt; if (b.y > floor - 20) { b.y = floor - 20; b.vy *= -0.35; } b.turn += b.vy * 0.05 * dt; } }
  bits.splice(0, bits.length, ...bits.filter((b) => b.age < b.life));
}

// ---- The hunt ----
function end(ok) { const { done } = trip; trip = null; done(ok); }
/** Stops a hunt, for example because you pick him up. In the air he falls from where he is. */
function halt() {
  if (!onHunt()) return;
  if (trip) end(false); pose = null; loaded = false; if (mode === 'leap' || mode === 'perch') { mode = 'air'; dog.vx = dog.vy = 0; }
  play(work);
}
const LEAP = 1500, OUT = 260, BELOW = 640, wait = function* (seconds) { for (let t = 0; t < seconds;) t += yield; };
/** One jump of his feet to (x, y), `high` units above the straight line. */
function* leap(x, y, high, seconds) {
  const { x: x0, y: y0 } = dog; mode = 'leap'; dog.spin = dog.vx = dog.vy = 0; if (Math.abs(x - x0) > 40) face = Math.sign(x - x0);
  for (let u = 0; u < 1;) { u = Math.min(1, u + (yield) / seconds); dog.x = x0 + (x - x0) * u; dog.y = y0 + (y - y0) * u - 4 * high * u * (1 - u); dog.angle = face * 32 * Math.sin(Math.PI * u) * Math.min(1, Math.abs(x - x0) / 400); pose = loaded ? ['carry', 0.3 * u] : [disguise.pounce, 0.36 + 0.5 * u]; }
  dog.push -= 2.4;
}
/** Runs over the floor in long jumps until he is this close to x. */
function* bound(x, close = 0) { while (Math.abs(x - dog.x) > close + 4) yield* leap(dog.x + Math.sign(x - dog.x) * Math.min(LEAP, Math.abs(x - dog.x) - close * 0.6), floor, 190, 0.3); }
/** Every place is in units of the window, except `spot`, which spot() returns. A way is [across, down]: [1, 0] is to the right, [0, -1] is up. */
const TRIPS = {
  /** He sees a question: he lets go of an edge, lands, and looks at you with his ears up. */
  * notice() { loaded = false; disguise = { stalk: pickAct('stalk'), pounce: pickAct('pounce') }; play('stalk'); pose = ['idle', 1]; while (mode !== 'ground') yield; face = pointer.x < dog.x ? -1 : 1; startled = clock; hop(620); yield; while (mode !== 'ground') yield; yield* wait(0.35); },
  /** He creeps closer, then wiggles. */
  * stalk() { play('stalk'); face = pointer.x < dog.x ? -1 : 1; for (let t = 0; t < 1.5;) { const dt = yield; t += dt; if (t < 0.85) dog.x = Math.max(150, Math.min(width - 150, dog.x + face * SPEED * 0.8 * dt)); pose = [disguise.stalk, Math.min(t, 1.5)]; } },
  /** He jumps to (x, y) and stays there, on top of the card. */
  * pounce(x, y, toward) {
    loaded = false;
    if (mode === 'ground') { play('stalk'); yield* bound(x, LEAP * 0.8); for (let t = 0; t < 0.18;) { t += yield; pose = [disguise.pounce, Math.min(0.3, 0.1 + t)]; } }
    yield* leap(x, y, 240, Math.max(0.42, Math.min(0.68, Math.hypot(x - dog.x, y - dog.y) / 4600)));
    state = 'question'; act = pickAct('question'); change = stay(state); began = clock; ends = Infinity; pose = null; mode = 'perch'; face = toward; dog.angle = 0; dog.push -= 2.2;
  },
  /** He leaves the screen that way. */
  * leave(across, down) { if (state !== 'carry') play('stalk'); if (across) yield* bound(across > 0 ? width + OUT : -OUT); else if (down < 0) yield* leap(dog.x + face * 160, -80, 0, 0.45); else yield* leap(dog.x + face * 160, floor + BELOW, 300, 0.55); },
  /** He jumps off the card, with a box when he carries your answer. */
  * drop(box) { loaded = box; play(box ? 'carry' : 'walk'); mode = 'air'; dog.vy = -700; dog.vx = 0; pose = [box ? 'carry' : 'idle', 0]; while (mode !== 'ground') yield; },
  /** He goes back to where he was before the hunt. */
  * settle({ edge, part, up }) {
    if (mode === 'leap') yield* leap(dog.x, floor, dog.y > floor ? 500 : 0, 0.5);
    const aside = edge === 'left' ? 165 : edge === 'right' ? width - 165 : Math.max(190, Math.min(width - 190, part * width)), pace = Math.max(1.6 * SPEED, Math.abs(aside - dog.x) / 1.8); mode = 'ground'; dog.y = floor;
    while (Math.abs(aside - dog.x) > 4) { const dt = yield; face = Math.sign(aside - dog.x); dog.x += face * Math.min(Math.abs(aside - dog.x), pace * dt); steps += Math.min(3, pace / SPEED) * dt; pose = [loaded ? 'carry' : 'walk', steps]; }
    if (edge === 'top') yield* leap(aside, FEET - HOLDS.top.line, 60, 0.5); else if (up > 60 && (edge === 'left' || edge === 'right')) yield* leap(aside, floor - up, 160, 0.45);
    const y = floor - up; pose = null; loaded = false; mode = 'ground'; dog.angle = 0; dog.y = floor; if (edge) hold(edge, y); else play(work);
  },
};

/** While you are the fly, he follows you and swings when you come near the bat. */
function bug(dt) {
  if (!swatting() || !pointer.here) return undefined;
  const [x, y] = own(), near = x > 320 && x < 570 && y > 240 && y < 525, flat = clock < flatUntil;
  if (near && !flat && clock - swing > 1.3) swing = clock;
  const u = clock - swing;
  ready = ease(ready, Math.hypot(x - 400, y - 380) < 420 ? -30 : 0, 8, dt);
  if (u > 0.2 && u < 0.27 && !flat && x > 325 && x < 545 && y > 300 && y < 525) flatUntil = clock + 1.1;
  return { x: flat ? Math.min(500, Math.max(380, x)) : x, y, flat, angle: u < 0.75 ? keys(u, [[0, ready], [0.12, -42], [0.22, 9], [0.4, 3], [0.75, ready]]) : ready, hit: clamp(1 - Math.abs(u - 0.32) / 0.16) };
}

// ---- Drawing ----
const drawBit = (b) => { const left = 3 * (1 - b.age / b.life), what = b.kind === 'heart' ? at(b.x + 10 * Math.sin(b.age * 6), b.y, b.turn, heart(), Math.min(1, b.age * 6)) : cookie.whole(b.x, b.y, b.turn); return show(left, what); };
function draw(dt) {
  const t = clock - began, [ox, oy] = own(), gap = [ox - FACE[0], oy - FACE[1]], far = Math.hypot(...gap), bliss = petted > 0.35;
  const watching = pointer.here && !['sleep', 'doze', 'dizzy', 'read'].includes(state) && (carried || act === 'error' || clock - pointer.moved < 3) && t > 0 && state !== 'eat';
  attention = ease(attention, watching ? 1 : 0, 9, dt);
  look[0] = ease(look[0], 9 * gap[0] / Math.max(far, 170), 14, dt); look[1] = ease(look[1], 6 * gap[1] / Math.max(far, 170), 14, dt);
  const toward = gap[0] / Math.max(far, 320), jump = clamp(1 - (clock - startled) / 0.25), shock = clamp(1 - (clock - landed) / 0.3);
  const near = carried && mouthGap() < 300 ? 0.5 + 0.5 * Math.sin(clock * 14) : 0;
  const hand = {
    edge: PET.desk, flip: face < 0, wear,
    woozy: mode === 'held' && clock - woozy < 3 ? clock / 1.2 : undefined,
    follow: attention, look, bliss: bliss && mode === 'ground', blink: Math.max(jump, shock), chew: near, bug: bug(dt),
    tilt: attention * toward * (bliss ? 9 : 5) + headTurn, lean: attention * toward * 7 + (bliss ? 4 * Math.sin(clock * 7) : 0), stretch: dog.squash, belly: dog.belly - dog.squash * 0.7,
    ears: (bliss ? 7 * Math.sin(clock * 14) : 0) + Math.max(-12, Math.min(26, -dog.push * 5 + (mode === 'air' ? dog.vy * 0.02 : 0))) + 14 * jump,
  };
  const edge = state === 'peek' && atEdge, loop = (name, time = t) => model.draw(name, time % model.seconds(name), hand);
  const walks = !pose && !edge && mode !== 'held' && goal !== null && free();
  shown = mode === 'held' ? grip : pose ? pose[0] : edge ? `edge-${side}` : walks && state !== 'carry' ? stride : state === 'walk' ? 'idle' : act;
  const body = edge && mode !== 'held' && !pose ? model.draw(shown, t % 4.8, { ...hand, flip: false, follow: side === 'top' ? attention : 0, tilt: 0, lean: 0, wall: false, out }) : loop(shown, pose ? pose[1] : walks ? steps : t);
  const holding = edge && mode === 'ground', place = holding ? `translate(${corner().join(' ')})` : `translate(${dog.x - SCRUFF[0]} ${dog.y - FEET}) rotate(${dog.angle} ${SCRUFF})${face > 0 ? '' : ` translate(${2 * MIRROR} 0) scale(-1 1)`}`;
  const up = clamp((floor - dog.y) / 500), [px, py] = plate(), cast = model.shadow[shown], [middle, radius] = cast || model.shadow.standing;
  const shadow = holding || mode === 'perch' || (cast === null && mode === 'ground') ? '' : `<ellipse pointer-events="none" cx="${dog.x - SCRUFF[0] + (face > 0 ? middle : 2 * MIRROR - middle)}" cy="${floor + 3}" rx="${radius * (1 - 0.5 * up)}" ry="${8 * (1 - 0.5 * up)}" fill="#120d08" opacity="${0.16 * (1 - 0.6 * up)}"/>`;
  const dish = `<ellipse cx="${px}" cy="${py}" rx="74" ry="13" fill="#fff" stroke="#120d08" stroke-width="6"/>` + cookie.whole(px - 26, py - 34, -14) + cookie.whole(px + 30, py - 32, 40) + cookie.whole(px + 2, py - 66, 170) + line(`M${px - 62} ${py + 2}Q${px} ${py + 16} ${px + 62} ${py + 2}`, 5);
  layer(ground, `${PET.desk ? '' : `<rect x="-50" y="${floor - 34}" width="${width + 100}" height="400" fill="#c6dccf"/>`}${shadow}${PET.desk ? '' : dish}`);
  layer(him, body.picture); him.setAttribute('transform', `${place} ${body.move}`.trim());
  layer(air, `${bits.map(drawBit).join('')}${carried ? cookie.whole(pointer.x, pointer.y, 8 * Math.sin(clock * 5)) : ''}`);
  const over = pointer.here && touched();
  stage.style.cursor = swatting() ? 'none' : carried || mode === 'held' ? 'grabbing' : onPlate() || over ? 'grab' : 'default';
}

for (const name of Object.values(GROUPS).flat()) {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.state = name; b.textContent = STATES[name].title; b.addEventListener('click', () => { lastTouch = clock; play(name); }); menu.append(b);
}
play('idle'); resize(); new ResizeObserver(resize).observe(stage); dog.push = 0;
let last = performance.now();
requestAnimationFrame(function frame(now) {
  const wait = (PET.pace?.() ?? 0) - (now - last);
  if (wait > 0) { if (wait > 24) setTimeout(requestAnimationFrame, wait - 12, frame); else requestAnimationFrame(frame); return; }
  const dt = Math.min(PET.desk ? 0.07 : 0.033, Math.max(0.001, (now - last) / 1000)); last = now; clock += dt;
  move(dt); draw(dt); PET.drawn?.(); requestAnimationFrame(frame);
});

/** Menu commands end a hunt first. */
const after = (what) => (...how) => { halt(); return what(...how); };
return {
  groups: Object.entries(GROUPS).map(([title, names]) => ({ title, names, titles: names.map((name) => STATES[name].title) })),
  play: after(play), talk, mouth,
  /** Does one part of a hunt. The promise says if he got to its end. */
  trip: (name, ...how) => new Promise((done) => { if (trip) end(false); trip = { way: TRIPS[name](...how), done }; }),
  /** Puts him just outside the screen, on the side where he comes from, when he goes that way. */
  enter(across, down) { mode = 'leap'; pose = [disguise.pounce, 0.5]; dog.x = across > 0 ? -OUT : across < 0 ? width + OUT : Math.max(190, Math.min(width - 190, pointer.x + (pointer.x > width / 2 ? -700 : 700))); dog.y = across ? floor : down < 0 ? floor + BELOW : -80; if (across) mode = 'ground'; },
  /** Where he is now, so that he can come back to it. */
  spot: () => ({ edge: state === 'peek' && atEdge ? side : null, part: dog.x / width, up: floor - dog.y }),
  hunting: onHunt,
  halt,
  must(text) { must = text; },
  says: () => (clock < words.ends ? words.text : must),
  asks: () => (clock < words.ends ? words.asks : !!must),
  /** Claude's state changed. He does not let go of an edge or of your hand for it, and he finishes a short visit first. */
  work(name) {
    if (name === work) return;
    work = name; if (state === 'peek' && atEdge) dressUp();
    if (mode === 'held' || (state === 'peek' && (atEdge || tucked)) || onHunt()) return;
    if (ends < Infinity && ['eat', 'error', 'dizzy'].includes(state)) next = name; else play(name);
  },
  /** Hides him at an edge, or lets him look out again. From the floor he first walks to the nearest side. */
  tuck(on) { if (on === tucked) return; tucked = on; if (on && state !== 'peek') play('peek'); },
  /** He stands or holds an edge, and goes nowhere. */
  rests: () => mode === 'ground' && goal === null && !onHunt() && !carried,
  stick(edge) { halt(); if (edge === 'left' || edge === 'right') pointer.y = floor - 230; hold(edge); },
  feed() { halt(); if (state === 'peek') play('idle'); feed(); },
  call(x) { halt(); if (state !== 'idle') play('idle'); const to = x * width / stage.getBoundingClientRect().width; walkTo(to, Math.max(1.6, Math.min(4, Math.abs(to - dog.x) / SPEED / 4))); },
  /** On another screen he keeps hanging from the hand. */
  moved() { resize(); if (onHunt()) return; if (mode === 'held') { dog.x = pointer.x; dog.y = pointer.y + FEET - SCRUFF[1]; } else dog.x = Math.max(150, Math.min(width - 150, dog.x)); },
  held: () => mode === 'held',
  /** The picture he shows: a state, or one of its acts. At an edge it is what he wears. */
  shows: () => (state === 'peek' && atEdge ? wear : shown),
  busy: () => mode !== 'ground' || (gone > 0.01 && gone < 0.99) || goal !== null || petted > 0 || clock - startled < 1 || bits.length > 0 || Math.abs(dog.angle) > 0.5 || Math.abs(dog.squash) > 0.004 || (state === 'idle' && act !== 'idle') || (state === 'peek' && atEdge ? out > 0.12 && out < 0.98 || out > 0.5 && side !== 'top' : !['idle', 'sleep', 'read', 'long-work', 'think', 'work'].includes(state)),
  now: () => (mode === 'held' ? 'held' : mode === 'perch' ? 'perch' : onHunt() ? 'hunt' : state === 'peek' && atEdge ? `edge ${side}` : state),
};
}
