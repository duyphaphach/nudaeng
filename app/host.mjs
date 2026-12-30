// The page inside the desktop app. It is the same on every system. main.rs gives it the pointer, Claude's sessions, the menu and the window.
import { latest, short, watcher } from '../claude.mjs';
import { start } from '../play.mjs';
import { allow, answer, comes, deny, place as beside, understand, words as clean } from './ask.mjs';
import { buttons as makeButtons } from './buttons.mjs';
import { card as makeCard } from './card.mjs';

export function host(it) {
const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const SIZES = [['Small', 0.176], ['Medium', 0.238], ['Large', 0.319], ['Extra large', 0.396]], LINES = ['Nothing to do. Pet me?', 'Is it cookie time?', 'It is quiet today.', 'Drag me to an edge. I hold on.'];
const saved = (key, other) => localStorage.getItem(key) ?? other, stage = document.querySelector('#stage'), bubble = document.querySelector('#bubble'), words = bubble.querySelector('span');
let size = +saved('size', 1), talks = saved('talk', 'yes') === 'yes', follows = saved('follow', 'yes') === 'yes', hunts = saved('hunt', 'yes') === 'yes', linked = false, down = false, grabbed = false, calm = 0, moving = false, spoke = -1e9, topic = '', at = [-1e4, -1e4], said = '';

/** Full speed while something happens. Fewer pictures while he only breathes and the pointer is far away. */
const PET = { desk: true, floorRoom: 4, away: 180, pace: () => (pet?.hunting() && pet.now() !== 'perch' ? 15 : calm > 40 ? 62 : 29), drawn, still: () => cookies.on(), poked: () => found() || called(), taken: () => letGo() };
function measure() { const scale = SIZES[size]?.[1] ?? SIZES[1][1]; Object.assign(PET, { room: innerHeight / scale, reach: 26 / scale, slack: 5 / scale }); }
let pet;
measure(); pet = start(it, PET); addEventListener('resize', () => { if (!travelling) settle(); });

// ---- The pointer ----
/** The app reports every move, also when the pointer is over another window. So the page's own moves are not needed. */
const own = new WeakSet();
function tell(type, x, y) { const e = new PointerEvent(type, { clientX: x, clientY: y, pointerType: 'mouse', bubbles: true, cancelable: true }); own.add(e); (type === 'pointerdown' ? stage : window).dispatchEvent(e); }
/** Is this point on him? Clicks beside him go to the window behind. */
const onHim = ([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && stage.contains(e) && e !== stage && (e.localName !== 'image' || solid(e, x, y)); };
/** For a picture: is it solid here? Clear parts do not count. The small copy is made once, and until it is ready the whole picture counts. */
const copies = new Map();
function solid(e, x, y) {
  const href = e.getAttribute('href'), width = +e.getAttribute('width'), height = +e.getAttribute('height');
  if (!copies.has(href)) {
    copies.set(href, null); const small = Math.min(1, 1024 / width), canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(width * small), height: Math.ceil(height * small) }), picture = new Image();
    picture.onload = () => { try { const c = canvas.getContext('2d', { willReadFrequently: true }); c.drawImage(picture, 0, 0, canvas.width, canvas.height); copies.set(href, { small, wide: canvas.width, data: c.getImageData(0, 0, canvas.width, canvas.height).data }); } catch { /* The whole picture keeps counting. */ } };
    picture.src = href;
  }
  const copy = copies.get(href), matrix = e.getScreenCTM(); if (!copy || !matrix) return true;
  const at = new DOMPoint(x, y).matrixTransform(matrix.inverse()), u = Math.floor(at.x * copy.small), v = Math.floor(at.y * copy.small);
  return copy.data[(v * copy.wide + u) * 4 + 3] > 24;
}
/** Is the pointer this close to his mouth? */
const near = (gap) => { const k = innerWidth / stage.viewBox.baseVal.width, [x, y] = pet.mouth(); return Math.hypot(at[0] - x * k, at[1] - y * k) < gap; };
const onCard = () => { const e = document.elementFromPoint(...at); return card.has(e) || cookies.has(e); };
/** Where he is on the screen. A strip of pictures is much wider than the one that shows. */
function around() {
  const him = stage.children[1], strip = him.querySelector('svg'); if (!strip) return him.getBoundingClientRect();
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((key) => +strip.getAttribute(key)), all = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([a, b]) => new DOMPoint(a, b).matrixTransform(strip.parentNode.getScreenCTM())), xs = all.map((p) => p.x), ys = all.map((p) => p.y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}
/** Wayland does not tell where the pointer goes when it leaves him, so `at` stays where it was last. */
let outside = false; document.documentElement.addEventListener('pointerleave', () => { if (outlined && !down) { outside = true; cookies.hover(null); } });
/** Some systems let the window take the pointer only at places that it told before. The app then asks for this outline: him in rows as wide as he is there, his card and his buttons. While you hold him it is the whole window. */
let outlined = false, told = '', looked = 0;
function outline(now) {
  if (!outlined || now - looked < 120) return; looked = now;
  const boxes = [], ROW = 10, add = (x, y, w, h) => boxes.push([x, y, w, h].map(Math.round));
  if (down) add(0, 0, innerWidth, innerHeight);
  else {
    const r = around(), from = Math.max(0, r.left), to = Math.min(innerWidth, r.right);
    for (let y = Math.max(0, r.top) + ROW / 2; y < Math.min(innerHeight, r.bottom + ROW); y += ROW) { let a = from, b = to; while (a < b && !onHim([a, y])) a += 5; while (b > a && !onHim([b, y])) b -= 5; if (b > a) add(a - 5, y - ROW / 2, b - a + 10, ROW); }
    if (card.open()) { const c = document.querySelector('#card').getBoundingClientRect(); add(c.left, c.top, c.width, c.height); }
    if (cookies.on()) { const c = cookies.box(); add(c.left - 4, c.top - 2, c.width + 8, c.height + 4); }
  }
  const all = JSON.stringify(boxes); if (all !== told) { told = all; invoke('outline', { boxes }); }
}
function grab() { const on = down || onHim(at) || onCard(); if (on !== grabbed) { grabbed = on; invoke('grab', { on }); } }
listen('pointer', async ({ payload }) => {
  at = payload; outside = false; const [x, y] = at, r = stage.getBoundingClientRect();
  if (down && pet.held() && !moving && (x < 0 || y < -60 || x > r.width || y > r.height + 120)) { moving = true; await invoke('fit', { here: true }).finally(() => { moving = false; }); }
  tell('pointermove', x, y); if (near(500)) calm = Math.min(calm, 30); grab(); const over = document.elementFromPoint(x, y); card.hover(over); cookies.hover(over);
});
for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel']) {
  addEventListener(type, (e) => {
    if (own.has(e) || card.has(e.target) || cookies.has(e.target)) return;
    // A cancel does not say where.
    e.stopImmediatePropagation(); if (type !== 'pointercancel') { at = [e.clientX, e.clientY]; outside = false; }
    if (type === 'pointerdown' && e.button === 0 && !e.ctrlKey) { down = true; stage.setPointerCapture?.(e.pointerId); tell(type, ...at); }
    if (down && (type === 'pointerup' || type === 'pointercancel' || (type === 'pointermove' && !(e.buttons & 1)))) { down = false; tell('pointerup', ...at); if (!origin) localStorage.setItem('place', pet.now()); }
  }, true);
}
addEventListener('contextmenu', (e) => { e.preventDefault(); if (!card.has(e.target)) invoke('popup', { items: menu() }); });

// ---- Words ----
/** Called after every picture. */
function drawn() {
  if (quiet && pet.held()) { quiet = false; duck(); }
  const text = talks && !hushed() ? pet.says() : '', k = innerWidth / stage.viewBox.baseVal.width, [mx, my, way] = pet.mouth(), x = mx * k, y = my * k;
  calm = down || pet.busy() ? 0 : calm + 1;
  if (grabbed || near(800 * k)) grab();
  const r = around(), him = [Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom)];
  cookies.update(!down && !outside && onHim(at), !down && !quiet && !chasing && !origin && pet.rests(), him, way === 'left' || way === 'right' ? y + 6 : 0);
  outline(performance.now());
  if (text !== said) { said = text; bubble.className = ''; if (text) { words.textContent = text; void bubble.offsetWidth; bubble.className = pet.asks() ? 'on asks' : 'on'; } }
  if (!text) return;
  const w = bubble.offsetWidth, h = bubble.offsetHeight, wish = way === 'left' ? x - w + 21 : way === 'right' ? x - 21 : x - w / 2, left = Math.max(4, Math.min(innerWidth - w - 4, wish)), top = Math.max(4, Math.min(innerHeight - h - 4, way === 'down' ? y + 10 : y - h - 10));
  bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`; bubble.style.setProperty('--tip', `${Math.round(Math.max(21, Math.min(w - 21, x - left)))}px`); bubble.dataset.way = way === 'down' ? 'down' : 'up';
  const b = cookies.box(); bubble.classList.toggle('under', cookies.on() && b.left < left + w && b.right > left && b.top < top + h && b.bottom > top);
}

// ---- Claude ----
const read = watcher();
/** The chats that are open now, with their names as they may be shown. */
let chats = [];
/** News comes at once. Lines about ordinary work come at most every 25 seconds, and once in 90 seconds while nothing changes. */
listen('claude', ({ payload }) => {
  chats = payload.map((s) => ({ ...s, name: clean(s.name) })); const now = Date.now(), { state, must, news, line } = read(chats, now);
  elsewhere(payload); seek();
  if (!follows) { needed = false; needs = ''; duck(); return; }
  if (news.some(([, , , asks]) => asks)) wanted = now + 14000;
  needs = must; if (!must) known = ''; needed = must !== known || now < wanted; duck();
  pet.must(chasing ? '' : must); pet.work(state);
  if (chasing || (hushed() && !news.some(([, , , asks]) => asks))) return;
  if (news.length) { pet.talk(...news.at(-1)); spoke = now; return; }
  if (now - spoke < (state === topic ? 90000 : 25000)) return;
  if (line) pet.talk(line, 5); else if (now - spoke > 400000) pet.talk(LINES[Math.floor(Math.random() * LINES.length)], 4); else return;
  topic = state; spoke = now;
});

// ---- The buttons beside him ----
/** Hidden, he says nothing, until Claude needs you or you click him. `from` is what he did before. */
let quiet = false, needed = false, wanted = 0, from = '', needs = '', known = '';
const hushed = () => quiet && !needed && asks.every((q) => q.known) && !origin, duck = () => pet.tuck(hushed());
/** A click on him while he hides. The answer is true when he stays at the edge. */
function found() { if (!quiet) return false; quiet = false; duck(); return !asks.length && from.startsWith('edge '); }
/** Without an id it is a new chat. */
async function openChat(id) { try { await invoke('open_chat', { id }); } catch (error) { pet.talk(String(error), 5); } }
/** The chat that the arrow names. Another one can finish while you point at it. */
let named = null;
const cookies = makeButtons(document.querySelector('#buttons'), { new: () => openChat(null), reply: () => openChat(named.id), hide },
  { new: () => 'New chat', reply: () => { named = latest(chats); return named && `Reply in ${named.name}`; }, hide: () => 'Hide' });
/** You know what waits for you now, so only something new brings him out. */
function hide() { from = pet.now(); quiet = true; known = needs; needed = false; wanted = 0; for (const q of asks) q.known = true; pet.talk('', 0); duck(); }

// ---- Questions ----
/** The questions that wait for you, oldest first. Claude Code shows each one too, and the first answer counts. */
let asks = [], chasing = null, bored = 0;
/** Where he was before he left to hunt. It stays until he is back there, or until you give him another place. */
let origin = null;
/** Every new order for him ends the one before it: each step first checks that its own turn is not over. */
let turn = 0, travelling = false, stale = false;
const order = () => { const mine = ++turn, on = () => mine === turn; return { on, go: async (...what) => on() && await pet.trip(...what) && on() }; };
const card = makeCard(document.querySelector('#card'), { keys: (on) => invoke('keys', { on }) });
/** After so many seconds of work beside an open card he takes it away. */
const PATIENCE = 60, THANKS = ['Got it!', 'Thanks!', 'I will tell Claude.'];
/** Without an answer from the system he does not know if you rest: then every comparison with this is false. */
const idle = async () => (await invoke('idle')) ?? NaN;
const unit = () => stage.viewBox.baseVal.width / innerWidth, waiting = () => asks.filter((q) => q !== chasing).length;
listen('ask', ({ payload }) => { hear(payload); });
listen('unask', ({ payload }) => { const q = asks.find((a) => a.id === payload); if (q) drop(q); });
function hear(raw) {
  // A question that comes while the page starts is told twice.
  if (asks.some((a) => a.id === raw.id)) return;
  let about = null; try { about = understand(raw); } catch (error) { console.error(error); }
  if (about && follows) asks.push({ ...about, name: about.folder, input: raw.input, since: performance.now(), seen: false, later: false, still: 0 }); else invoke('answer', { id: raw.id, out: null });
}

/** A session that waited and goes on was answered in Claude Code itself, so its card is old. So is a question whose session never waits: you were faster than the first look. */
function elsewhere(sessions) {
  for (const q of [...asks]) { const now = sessions.find((s) => s.id === q.session); if (now?.status === 'waiting') q.seen = true; else if (q.seen || (now && ++q.still > 4)) drop(q); }
}
function drop(q) { asks = asks.filter((a) => a !== q); invoke('answer', { id: q.id, out: null }); if (chasing === q) { if (card.open() && card.typing()) card.late(); else faster(); } }
function faster() { card.fold(); pet.talk('You were faster!', 2.5); goHome(false); }
async function seek() {
  if (card.over()) { if ((!card.typing() || await idle() > PATIENCE) && card.over()) faster(); return; }
  if (chasing) { bored = card.open() && !onCard() && !card.typing() && await idle() < 5 ? bored + 1 : 0; if (bored > PATIENCE) later(); return; }
  const free = () => !chasing && !origin && !down && !pet.held() && !pet.hunting(), q = asks.find((a) => !a.later); if (!q || !hunts || !free()) return;
  if (comes(await idle(), (performance.now() - q.since) / 1000) && free() && asks.includes(q)) hunt(q);
}
/** A click on him while a question waits. */
function called() { if (chasing) return true; if (!asks.length) return false; hunt(asks[0], true); return true; }

/** Moves the window to another screen and waits until the page has its new size. The answer is where the pointer is now. */
async function travel(to) {
  travelling = true;
  const settled = new Promise((done) => { addEventListener('resize', () => requestAnimationFrame(done), { once: true }); setTimeout(done, 300); }), point = await invoke('travel', { to });
  await settled; travelling = false; measure(); pet.moved(); if (point) { at = point; tell('pointermove', ...at); }
}
/** `quick`: without the creeping. `keep`: the card is open and only needs another place, with everything you chose and typed. */
async function hunt(q, quick = false, keep = false) {
  const { on, go } = order(), lost = () => { if (on()) letGo(); };
  q.name = chats.find((s) => s.id === q.session)?.name || q.folder;
  chasing = q; bored = 0; pet.must(''); if (!origin) { origin = pet.spot(); invoke('leave'); }
  if (!quick) { pet.talk(q.kind === 'permission' ? `${short(q.name)} needs a yes!` : `${short(q.name)} asks!`, 1.8, 1.8, true); if (!await go('notice') || !await go('stalk')) return lost(); }
  const way = keep ? [0, 0] : await invoke('away', { to: 'pointer' }); if (!on()) return;
  if (way[0] || way[1]) { if (!await go('leave', ...way)) return lost(); await travel('pointer'); if (!on()) return; pet.enter(...way); }
  const k = unit(), [head] = it.body.touch.standing, him = [(head[1] - head[0]) / k, it.body.tall / k], room = keep ? card.room() : card.prepare(q, { answer: (picks) => send(q, answer(q, picks)), allow: () => send(q, allow()), deny: () => send(q, deny()), later, more: waiting });
  // You may go on while he jumps. Then he jumps again, so that the card never opens under your pointer.
  let spot; const under = () => at[0] > spot.left - 12 && at[0] < spot.left + room[0] + 12 && at[1] > spot.top - 12 && at[1] < spot.top + room[1] + 12;
  for (let i = 0; i < 4 && (!spot || under()); i++) { spot = beside(at, room, him, [innerWidth, innerHeight]); if (!await go('pounce', spot.foot * k, (spot.top + 1.5) * k, spot.face)) return lost(); }
  card.show(spot);
}
function send(q, out) {
  asks = asks.filter((a) => a !== q); invoke('answer', { id: q.id, out }); card.fold();
  const next = asks.find((a) => !a.later); if (next) { hunt(next, true); return; }
  pet.talk(THANKS[Math.floor(Math.random() * THANKS.length)], 2); goHome(true);
}
/** He takes the card away and waves until you click him. */
function later() { if (!chasing) return; chasing.later = true; card.fold(); goHome(false); }
/** You picked him up, or asked him for something else. He stays where he is now. */
function letGo() { turn++; if (chasing) chasing.later = true; chasing = origin = null; card.fold(); pet.halt(); if (stale) settle(); }
async function goHome(box) {
  const { on, go } = order(), lost = () => { if (on()) letGo(); }; chasing = null;
  if (!origin || pet.held() || !await go('drop', box)) return lost();
  const way = await invoke('away', { to: 'home' }); if (!on()) return;
  if (way[0] || way[1]) { if (!await go('leave', ...way)) return lost(); await travel('home'); if (!on()) return; pet.enter(...way); }
  if (!await go('settle', origin)) return lost();
  origin = null; if (stale) settle();
}

// ---- The menu ----
const EDGES = ['left', 'right', 'top', 'bottom'], place = (value) => localStorage.setItem('place', value);
const menu = () => [
  { id: 'call', title: 'Come here' }, { id: 'feed', title: 'Give him a cookie' },
  { title: 'Hold an edge', items: EDGES.map((edge) => ({ id: `stick ${edge}`, title: edge[0].toUpperCase() + edge.slice(1), on: pet.now() === `edge ${edge}` })) },
  { title: 'Show me', items: pet.groups.map((g) => ({ title: g.title, items: g.names.map((name, i) => ({ id: `play ${name}`, title: g.titles[i] })) })) },
  {}, { id: 'follow', title: 'Follow Claude', on: follows }, { id: 'link', title: 'Answer Claude from here', on: linked }, ...(linked ? [{ id: 'hunt', title: 'Hunt for my answers', on: hunts }] : []), { id: 'talk', title: 'Talk', on: talks },
  { title: 'Size', items: SIZES.map(([title], i) => ({ id: `size ${i}`, title, on: i === size })) },
  {}, { id: 'quit', title: `Quit ${it.title}` },
];
const tray = () => invoke('tray', { items: menu() });
listen('menu', ({ payload }) => {
  const [what, value] = payload.split(' ');
  if (origin && ['call', 'feed', 'stick', 'play', 'follow'].includes(what)) letGo();
  if (['call', 'feed', 'stick', 'play', 'link'].includes(what)) { quiet = false; duck(); }
  ({
    call: () => { pet.call(innerWidth / 2); place('ground'); }, feed: () => pet.feed(), stick: () => { pet.stick(value); place(`edge ${value}`); }, play: () => pet.play(value),
    follow: () => { follows = !follows; localStorage.setItem('follow', follows ? 'yes' : 'no'); if (!follows) { pet.work('idle'); pet.must(''); for (const q of asks) invoke('answer', { id: q.id, out: null }); asks = []; } },
    link: async () => {
      try { linked = await invoke('link', { on: !linked }); pet.talk(linked ? 'I will bring you what Claude asks.' : 'You answer in Claude Code again.', 5); } catch (error) { pet.talk(String(error), 9); }
      tray();
    },
    hunt: () => { hunts = !hunts; localStorage.setItem('hunt', hunts ? 'yes' : 'no'); },
    talk: () => { talks = !talks; localStorage.setItem('talk', talks ? 'yes' : 'no'); }, size: () => { size = +value; localStorage.setItem('size', size); settle(); },
  })[what]?.();
  tray();
});

/** After a new size or a new screen he goes back to the edge he was holding. With a card he jumps to a new place for it, and on his way home he first gets there. */
function settle() {
  if (!pet) return;
  measure(); stale = !!origin && !chasing; const was = pet.now(); pet.moved();
  if (card.over()) faster(); else if (chasing) hunt(chasing, true, card.open()); else if (!origin && was.startsWith('edge ')) pet.stick(was.slice(5));
}
const was = saved('place', 'edge right'); if (was.startsWith('edge ')) pet.stick(was.slice(5));
pet.talk(`Hi, I am ${it.title}!`, 4); tray(); invoke('ready').then((on) => { outlined = on === true; });
invoke('linked').then((on) => { linked = on; tray(); }); invoke('asked').then((all) => all.forEach(hear));
}
