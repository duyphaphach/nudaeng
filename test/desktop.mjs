// Starts the app on a real Linux desktop, plays with him by moving the real pointer, and checks what happens: node test/desktop.mjs <the app> <its identifier>. The pictures go to screens/.
// It needs X11 with a window manager and a compositor, xdotool, ImageMagick and Python with GTK. It is the same test as desktop.ps1 for Windows.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import sharp from 'sharp';

const [app, id] = process.argv.slice(2), sleep = (seconds) => wait(seconds * 1000), xdo = (...args) => execFileSync('xdotool', args.map(String), { encoding: 'utf8' }).trim();
const [W, H] = xdo('getdisplaygeometry').split(' ').map(Number), temp = mkdtempSync(join(tmpdir(), 'behind-')), log = join(temp, 'log.txt'); mkdirSync('screens', { recursive: true }); writeFileSync(log, '');
let failed = 0; const check = (what, ok) => { console.log(`${ok ? 'ok      ' : 'FAILED  '}${what}`); if (!ok) failed++; };
const told = (what) => readFileSync(log, 'utf8').split('\n').filter((line) => line.startsWith(what)).length;

const point = async (x, y) => { xdo('mousemove', Math.round(x), Math.round(y)); await sleep(0.025); }, down = async (button = 1) => { xdo('mousedown', button); await sleep(0.08); }, up = async (button = 1) => { xdo('mouseup', button); await sleep(0.08); };
const click = async (x, y) => { await point(x, y); await sleep(0.4); await down(); await up(); };
async function drag(x1, y1, x2, y2) { await point(x1, y1); await sleep(0.4); await down(); for (let i = 1; i <= 24; i++) await point(x1 + (x2 - x1) * i / 24, y1 + (y2 - y1) * i / 24); await sleep(0.4); await up(); await sleep(4); }
/** Somebody who works without a pause: the pointer never rests. */
async function work(seconds) { for (let i = 0; i < seconds * 10; i++) { xdo('mousemove_relative', '--', i % 2 ? -3 : 3, 0); await sleep(0.1); } }

/** The dots of the screen, every third in both directions, that are not the green behind him. `white` counts the ones of his bubble or his card. */
async function shot(name) {
  const file = `screens/${name}.png`; execFileSync('import', ['-silent', '-window', 'root', file]);
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }), all = [], white = [];
  for (let y = 0; y < info.height; y += 3) for (let x = 0; x < info.width; x += 3) { const i = (y * info.width + x) * 3, [r, g, b] = [data[i], data[i + 1], data[i + 2]]; if (r > 60 || b > 60 || g < 180) { all.push([x, y]); if (r > 250 && g > 250 && b > 250) white.push([x, y]); } }
  const box = (dots) => { const xs = dots.map(([x]) => x), ys = dots.map(([, y]) => y), mean = (list) => Math.round(list.reduce((a, b) => a + b, 0) / list.length); return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), x: mean(xs), y: mean(ys), count: dots.length }; };
  return { him: all.length < 40 ? null : { ...box(all), white: white.length }, card: white.length < 2000 ? null : box(white) };
}
/** He tells a joke now and then. This looks again until there is no bubble. */
async function find(name) { let him; for (let i = 0; i < 20; i++) { ({ him } = await shot(name)); if (him && him.white < 80) break; await sleep(1); } return him; }
async function card(name) { for (let i = 0; i < 12; i++) { await sleep(2); const { card } = await shot(name); if (card) { await sleep(1); return card; } } return null; }

// A session of this very process, so that he has something to follow.
const claude = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), file = join(claude, 'sessions', `${process.pid}.json`); for (const folder of ['sessions', 'projects/demo']) mkdirSync(join(claude, folder), { recursive: true });
const session = (status, waitingFor = '') => writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId: 'demo', cwd: '/work/demo-shop', status, waitingFor, promptedAt: Date.now() }));
/** Asks the way Claude Code does: a copy of the app gets the question on its input, and its output is the answer. */
function ask() {
  const copy = spawn(app, ['--ask'], { stdio: ['pipe', 'pipe', 'inherit'] }); let text = ''; copy.stdout.on('data', (part) => { text += part; }); const over = new Promise((done) => copy.on('close', done));
  copy.stdin.end(JSON.stringify({ session_id: 'demo', cwd: '/work/demo-shop', hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Tea or coffee?', header: 'Drink', multiSelect: false, options: [{ label: 'Tea', description: '' }, { label: 'Coffee', description: '' }] }] } }));
  return async () => { if (await Promise.race([over.then(() => false), sleep(5).then(() => true)])) { copy.kill(); return 'no answer'; } return text ? JSON.parse(text).hookSpecificOutput.decision.updatedInput.answers['Tea or coffee?'] : 'nothing'; };
}
/** Seconds of work and megabytes of the app and everything it started. */
function use(pid) {
  const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,cputimes='], { encoding: 'utf8' }).trim().split('\n').map((row) => row.trim().split(/\s+/).map(Number)), mine = new Set([pid]);
  for (let size = 0; size !== mine.size;) { size = mine.size; for (const [p, parent] of rows) if (mine.has(parent)) mine.add(p); }
  const all = rows.filter(([p]) => mine.has(p)); return { seconds: all.reduce((sum, r) => sum + r[3], 0), memory: all.reduce((sum, r) => sum + r[2], 0) / 1024, count: all.length };
}

const green = spawn('python3', [join(import.meta.dirname, 'behind.py'), log], { stdio: 'inherit' }); await sleep(3); await point(300, 300);
const pet = spawn(app, [], { stdio: 'inherit' }), begun = Date.now(); let ended = null; pet.on('exit', (code, signal) => { ended = signal ?? code; });
try {
  let a; do { await sleep(1); a = (await shot('1-start')).him; } while (!a && Date.now() - begun < 40000 && ended === null);
  console.log(`he shows up ${Math.round((Date.now() - begun) / 1000)} seconds after the start`); if (!a) throw new Error(`He did not show up. The app ended with: ${ended}`);
  await sleep(7); a = await find('1-start');
  check('he is on the right edge', a?.right >= W - 8);
  await point(300, 300); await down(); await up(); await sleep(1); const clicks = told('click'); check('a click beside him arrives behind', clicks >= 1);
  await drag(a.x, a.y, W / 2, H / 2); check('grabbing him does not click the window behind', told('click') === clicks);
  await point(300, 300); await sleep(1); const b = await find('2-dropped'); check('he drops to the floor in the middle', b && Math.abs(b.x - W / 2) < 120 && b.bottom >= H - 14);
  await drag(b.x, b.y, 3, H / 2); await point(600, 300); await sleep(1); const c = await find('3-left'); check('he holds the left edge', c?.left <= 6);
  await drag(c.left + 14, c.y, W / 2, 4); await point(200, 600); await sleep(1); const d = await find('4-top'); check('he hangs from the top edge', d?.top <= 12);

  session('busy'); await sleep(3); await shot('5-busy'); session('waiting', 'permission prompt'); await sleep(4); await shot('6-needs-you');
  await point(400, 300); let reply = ask(), e = await card('7-question'); check('he brings the question beside the pointer', e && e.left > 400 && e.left < 480);
  if (e) await click(e.left + 150, e.top + 86); let said = await reply(); check(`a click on Tea answers Claude: ${said}`, said === 'Tea'); check('the window behind did not get that click', told('click') === clicks);
  await sleep(5); await click(400, 300); xdo('key', 'a'); await sleep(0.5); check('the window behind has the keyboard', told('key a') === 1);
  reply = ask(); e = await card('8-own-answer'); if (e) { await click(e.left + 100, e.bottom - 81); await sleep(1); xdo('type', '--delay', '60', 'Green tea'); await sleep(1); await shot('9-typed'); xdo('key', 'Return'); }
  said = await reply(); check(`an answer of your own arrives: ${said}`, said === 'Green tea'); check('no letter of it went to the window behind', told('key') === 1);
  await sleep(1); xdo('key', 'b'); await sleep(0.5); check('the window you worked in has the keyboard again', told('key b') === 1);
  await sleep(5); await point(400, 300); reply = ask(); await work(20); e = (await shot('10-elsewhere')).card; check('he comes although you never pause', e); session('busy'); said = await reply(); await sleep(1);
  check(`he takes the card away when you answer in Claude Code: ${said}`, e && said === 'nothing' && !(await shot('11-gone')).card);

  session('waiting', 'permission prompt'); await sleep(6); const f = (await shot('12-back')).him; await point(f.x, f.bottom - 40); await sleep(0.5); await down(3); await up(3); await sleep(2); await shot('13-menu');
  // The sixth line of his menu tells Claude Code to bring its questions here.
  for (let i = 0; i < 6; i++) { xdo('key', 'Down'); await sleep(0.1); } await shot('14-link'); xdo('key', 'Return'); await sleep(2); await shot('15-linked');
  const settings = join(claude, 'settings.json'), hook = existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')).hooks?.PermissionRequest?.[0].hooks[0] : null; check(`his menu links him to Claude Code: ${hook?.command}`, hook?.args[0] === '--ask' && existsSync(hook.command));
  session('idle'); await point(300, 300); await sleep(5); const t0 = use(pet.pid); await sleep(10); const t1 = use(pet.pid); check('he is still running', ended === null);
  console.log(`uses ${((t1.seconds - t0.seconds) * 10).toFixed(0)}% of one core and ${t1.memory.toFixed(0)} MB in ${t1.count} processes, on a machine without a graphics card`);
} catch (error) { console.error(error); failed++; } finally { pet.kill(); green.kill(); rmSync(file, { force: true }); rmSync(temp, { recursive: true }); }
process.exit(failed ? 1 : 0);
