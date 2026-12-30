import assert from 'node:assert/strict';
import { test } from 'node:test';

// The few browser parts that the behavior file uses, at the size of a normal screen.
const W = 1728, H = 1050, SCALE = 0.238, heard = {}, hears = (where) => (type, f) => { (heard[where + type] ??= []).push(f); };
const node = () => ({ style: {}, dataset: {}, children: [], textContent: '', addEventListener() {}, setAttribute() {}, append(child) { this.children.push(child); } });
const layers = Array.from({ length: 3 }, () => ({ innerHTML: '', setAttribute(name, value) { this[name] = value; } }));
const stage = Object.assign(node(), { children: layers, addEventListener: hears('stage '), getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H, bottom: H }) });
let nextFrame, ms = 0;
Object.assign(globalThis, {
  addEventListener: hears('window '), ResizeObserver: class { observe() {} }, requestAnimationFrame: (f) => { nextFrame = f; },
  document: { querySelector: (q) => (q === '#stage' ? stage : node()), createElement: node, addEventListener() {} },
});
Object.defineProperty(globalThis, 'performance', { value: { now: () => 0 } });
// Now and then he walks or reads by his own choice. Here he does so only when a test puts the choice in `chance`.
const chance = [];
Math.random = () => chance.shift() ?? 0.99;
const { start } = await import('../play.mjs'), { model } = await import('../tools/load.mjs');
/** The behavior must be the same for a model drawn by code and for one made from pictures: node --test runs this file for the first, behavior-pictures.test.mjs for the second. */
const it = await model(globalThis.MODEL ?? 'nudaeng'), pet = start(it, { desk: true, room: H / SCALE, floorRoom: 4, away: 180, reach: 26 / SCALE, slack: 5 / SCALE });

const send = (type, [x, y]) => { for (const f of heard[(type === 'pointerdown' ? 'stage ' : 'window ') + type]) f({ clientX: x, clientY: y, pointerType: 'mouse', preventDefault() {} }); };
const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { nextFrame(ms += 1000 / 30); assert.ok(!/NaN|undefined/.test(layers.map((layer) => layer.innerHTML + (layer.transform ?? '')).join('').replace(/href="data:[^"]*"/g, '')), `a broken picture in "${pet.now()}"`); } };
/** Where his feet are on the screen. */
const feet = () => { const [, x, y] = layers[1].transform.match(/^translate\((\S+) ([^)]+)\)/).map(Number); return [(x + it.body.neck[0]) * SCALE, (y + it.body.feet) * SCALE]; };
function drag(to) {
  pet.play('idle'); run(2); const [x, y] = feet(), from = [x, y - 60];
  send('pointermove', from); run(0.1); send('pointerdown', from);
  for (let i = 1; i <= 15; i++) { send('pointermove', from.map((f, j) => f + (to[j] - f) * i / 15)); run(0.034); }
  assert.equal(pet.now(), 'held'); run(0.4); send('pointerup', to); run(2.5);
}

for (const [edge, to] of Object.entries({ left: [4, 500], right: [W - 4, 400], top: [800, 6], bottom: [700, H - 4] })) {
  test(`holds the ${edge} edge, and keeps it while Claude works`, () => { drag(to); assert.equal(pet.now(), `edge ${edge}`); for (const state of ['work', 'question', 'idle']) { pet.work(state); run(1); assert.equal(pet.now(), `edge ${edge}`); } });
}
test('drops to the floor', () => { drag([900, 400]); assert.equal(pet.now(), 'idle'); const [x, y] = feet(); assert.ok(Math.abs(x - 900) < 60 && y > H - 6, `he is at ${x}, ${y}`); });
test('shows every state that Claude can ask for', () => { for (const name of pet.groups.flatMap((g) => g.names)) { pet.work(name); run(5); assert.equal(pet.now(), name); } pet.work('idle'); });
test('eats a cookie and goes back', () => { run(1); pet.feed(); run(0.5); assert.equal(pet.now(), 'eat'); run(4); assert.equal(pet.now(), 'idle'); });
test('comes when called', () => { pet.call(300); run(12); assert.ok(Math.abs(feet()[0] - 300) < 40); });
test('a click makes him talk, and an answer that is needed stays', () => { pet.must('shop needs your answer'); run(6); assert.equal(pet.says(), 'shop needs your answer'); assert.equal(pet.asks(), true); const [x, y] = feet(); send('pointermove', [x, y - 40]); send('pointerdown', [x, y - 40]); send('pointerup', [x, y - 40]); run(0.2); assert.notEqual(pet.says(), 'shop needs your answer'); run(4); assert.equal(pet.says(), 'shop needs your answer'); pet.must(''); });
test('walks and reads by himself when nothing happens', () => {
  pet.play('idle'); run(1); const [before] = feet(); chance.push(0, 0, 0.9); run(4); assert.ok(feet()[0] - before > 60, 'he walks'); run(8); assert.equal(pet.now(), 'idle');
  chance.push(0, 0.9); run(1); assert.equal(pet.now(), 'read'); run(12); assert.equal(pet.now(), 'idle');
});
test('falls asleep when you are away, and wakes up', () => { pet.play('idle'); send('pointermove', [10, 10]); run(260); assert.equal(pet.now(), 'sleep'); send('pointermove', [500, 500]); run(2); assert.notEqual(pet.now(), 'sleep'); });

// ---- The acts ----
const skip = Object.keys(it.acts.work).length < 2 && 'this model has no acts', looks = (state) => { pet.play(state); run(0.2); return pet.shows(); };
test('does every act of a state before he repeats one', { skip }, () => { for (const state of ['work', 'done', 'sleep']) { const all = Object.keys(it.acts[state]), seen = all.map(() => looks(state)); assert.deepEqual([...new Set(seen)].sort(), all.sort()); const again = all.map(() => looks(state)); assert.notEqual(again[0], seen.at(-1)); assert.deepEqual([...again].sort(), all, 'the second round has all of them too'); assert.equal(pet.now(), state); } });
test('does another act when a state takes long, and says its line', { skip }, () => { pet.play('idle'); run(100); const first = looks('work'), heard = new Set(), seen = new Set(); for (let i = 0; i < 200; i++) { run(1); heard.add(pet.says()); seen.add(pet.shows()); } assert.equal(pet.now(), 'work'); assert.ok(seen.size > 2 && seen.has(first), [...seen].join()); assert.ok(Object.values(it.acts.work).flat().some((line) => heard.has(line)), [...heard].join()); });
test('does something funny now and then when nothing happens, and stops when he walks', { skip }, () => {
  send('pointermove', [10, 10]); pet.play('idle'); run(1); assert.equal(pet.shows(), 'idle'); chance.push(0, 0.7); run(1); const act = pet.shows(); assert.match(act, /^idle\../); run(14); assert.equal(pet.shows(), 'idle');
  chance.push(0, 0.7); run(1); assert.match(pet.shows(), /^idle\../); pet.call(400); run(0.5); assert.match(pet.shows(), /^walk/); run(12); assert.equal(pet.shows(), 'idle');
});
test('wears something for the work at an edge', { skip }, () => { drag([4, 500]); for (const state of ['work', 'done', 'long-work']) { pet.work(state); run(0.2); assert.ok(pet.shows() in it.looks[state], pet.shows()); assert.equal(pet.now(), 'edge left'); } drag([800, 6]); pet.work('many-helpers'); run(0.2); assert.equal(pet.shows(), null, 'no room for a crown'); pet.work('idle'); });
test('the news comes before the joke', { skip }, () => { pet.play('idle'); run(100); pet.work('work'); pet.play('idle'); run(30); let act; do { act = looks('done'); } while (act === 'done'); pet.talk('shop is done!', 8, 4); run(3); assert.equal(pet.says(), 'shop is done!'); run(2); assert.ok(it.acts.done[act].includes(pet.says()), pet.says()); pet.work('idle'); pet.play('idle'); });
test('a question comes before the joke, also at an edge, and the same costume makes no new joke', { skip }, () => {
  for (const place of [[900, 400], [4, 500]]) { drag(place); pet.work('idle'); run(100); pet.must('shop needs your answer'); pet.work('question'); run(0.5); for (let i = 0; i < 6; i++) { assert.equal(pet.says(), 'shop needs your answer'); run(0.5); } }
  const lines = Object.values(it.looks.question).flat(); let before, times = 0; for (let i = 0; i < 1200; i++) { run(0.5); const now = pet.says(); if (now !== before && lines.includes(now)) times++; before = now; } assert.equal(times, 1); pet.must(''); pet.work('idle');
});
test('news that is not about the end of the work is not cut short', { skip }, () => { drag([900, 400]); run(100); let act; do { act = looks('done'); } while (act === 'done'); pet.talk('Out of cookies.', 15); run(14); assert.equal(pet.says(), 'Out of cookies.'); pet.play('idle'); });
test('goes to an edge by himself in the costume for the work of now', { skip }, () => { drag([4, 500]); pet.work('done'); run(1); assert.match(pet.shows(), /^done\./); drag([900, 400]); pet.work('idle'); pet.play('peek'); run(16); assert.match(pet.now(), /^edge/); assert.match(pet.shows(), /^idle\./); pet.play('idle'); });

// ---- The hunt ----
/** Does one part of a hunt, and returns if he got to its end. */
async function trip(seconds, ...what) { let ok; pet.trip(...what).then((v) => { ok = v; }); for (let i = 0; i < seconds * 30 && ok === undefined; i++) { run(1 / 30); await null; } return ok; }
const units = (x, y) => [x / SCALE, y / SCALE], near = ([x, y], [a, b], gap = 4) => assert.ok(Math.abs(x - a) < gap && Math.abs(y - b) < gap, `he is at ${x}, ${y}, not at ${a}, ${b}`);
for (const [edge, to] of Object.entries({ left: [4, 500], right: [W - 4, 400], top: [800, 6], bottom: [700, H - 4], floor: [900, 400] })) {
  test(`hunts from the ${edge} and comes back`, async () => {
    drag(to); const spot = pet.spot(), before = pet.now(), start = feet(); send('pointermove', [600, 420]);
    assert.ok(await trip(4, 'notice')); assert.ok(await trip(3, 'stalk')); assert.equal(pet.now(), 'hunt');
    assert.ok(await trip(5, 'pounce', ...units(640, 480), -1)); assert.equal(pet.now(), 'perch'); run(1); near(feet(), [640, 480]);
    pet.work('work'); run(1); assert.equal(pet.now(), 'perch', 'Claude does not call him off'); pet.work('idle');
    assert.ok(await trip(4, 'drop', true)); assert.ok(await trip(5, 'settle', spot)); assert.equal(pet.now(), before); run(1); if (edge !== 'floor') near(feet(), start, 30);
  });
}
for (const way of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
  test(`hunts on another screen, ${way}`, async () => {
    drag([900, 400]); const spot = pet.spot(), unseen = () => { const [x, y] = feet(); return x < -40 || x > W + 40 || y < 0 || y > H + 110; };
    assert.ok(await trip(6, 'leave', ...way)); assert.ok(unseen(), 'he is gone'); pet.moved(); pet.enter(...way); run(1 / 30); assert.ok(unseen(), 'he comes from outside'); if (way[0]) assert.equal(Math.sign(feet()[0] - W / 2), -way[0]);
    assert.ok(await trip(6, 'pounce', ...units(500, 300), 1)); near(feet(), [500, 300]);
    const back = way.map((v) => -v); assert.ok(await trip(4, 'drop', false)); assert.ok(await trip(6, 'leave', ...back)); assert.ok(unseen()); pet.enter(...back); assert.ok(await trip(6, 'settle', spot)); near(feet(), [900, H - 4], 40); assert.equal(pet.now(), 'idle');
  });
}
test('you can pick him up in the middle of a hunt', async () => { drag([900, 400]); send('pointermove', [300, 300]); const hunting = trip(2, 'stalk'); await null; run(0.5); drag([700, 400]); assert.equal(await hunting, false); assert.equal(pet.now(), 'idle'); });
test('a menu command ends a hunt', async () => { assert.ok(await trip(4, 'pounce', ...units(500, 400), 1)); pet.play('read'); run(3); assert.equal(pet.now(), 'read'); near(feet(), [500, H - 4], 30); pet.play('idle'); });
test('hides at an edge while Claude works, and looks out again', () => {
  drag([W - 4, 400]); run(3); const [x] = feet(); pet.tuck(true); run(3); const [hidden] = feet(); assert.ok(hidden > x + 15, `he went ${hidden - x} pixels`);
  for (const state of ['work', 'done', 'question', 'idle']) { pet.work(state); run(2); assert.equal(pet.now(), 'edge right'); assert.ok(Math.abs(feet()[0] - hidden) < 12, state); }
  pet.tuck(false); run(3); assert.ok(Math.abs(feet()[0] - x) < 12); assert.ok(pet.rests());
});
test('hides from the floor at the nearest side, also when the work changes on his way', () => {
  drag([300, 400]); pet.tuck(true); run(0.5); assert.ok(!pet.rests()); pet.work('work'); run(12); assert.equal(pet.now(), 'edge left'); pet.tuck(false); pet.work('idle'); pet.play('idle'); run(3); assert.equal(pet.now(), 'idle');
});
