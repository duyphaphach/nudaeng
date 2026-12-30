import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allow, answer, comes, deny, place, understand } from '../app/ask.mjs';

const from = (tool_name, tool_input) => ({ id: 3, input: { session_id: 's', cwd: '/work/demo-shop', hook_event_name: 'PermissionRequest', tool_name, tool_input } });
const drinks = { question: 'Which drink?', header: 'Drink', multiSelect: false, options: [{ label: 'Tea', description: 'Hot' }, { label: 'Coffee', description: 'Hot too' }] }, extras = { question: 'What with it?', header: 'Extras', multiSelect: true, options: [{ label: 'Milk' }, { label: 'Sugar' }, { label: 'Lemon' }] };

test('a question becomes a card', () => {
  const it = understand(from('AskUserQuestion', { questions: [drinks, extras] }));
  assert.deepEqual([it.folder, it.session, it.kind, it.steps.length, it.steps[1].many], ['demo-shop', 's', 'question', 2, true]); assert.deepEqual(it.steps[0].options[1], { label: 'Coffee', show: 'Coffee', text: 'Hot too' });
});
test('the answer keeps the questions and adds your choice', () => {
  const { hookSpecificOutput: out } = JSON.parse(answer(from('AskUserQuestion', { questions: [drinks, extras] }), ['Tea', ['Milk', 'Lemon']]));
  assert.equal(out.hookEventName, 'PermissionRequest'); assert.equal(out.decision.behavior, 'allow');
  assert.deepEqual(out.decision.updatedInput, { questions: [drinks, extras], answers: { 'Which drink?': 'Tea', 'What with it?': 'Milk, Lemon' } });
});
test('he comes in a pause, and also when you never pause', () => { assert.equal(comes(0, 0), false); assert.equal(comes(0.4, 3), false); assert.equal(comes(1.2, 0.5), true); assert.equal(comes(0, 4), true); });
test('a permission shows everything, also what tries to hide', () => {
  assert.equal(understand(from('Bash', { command: 'rm -rf old\nls' })).detail, 'rm -rf old\nls'); assert.equal(understand(from('Bash', { command: 'ls \u202egpj.sh\u200b\r' })).detail, 'ls \\u{202e}gpj.sh\\u{200b}\\u{d}');
  assert.equal(understand(from('Edit', { file_path: '/a.txt', old_string: 'one', new_string: 'two\nthree' })).detail, '/a.txt\n\n- one\n+ two\n+ three'); assert.match(understand(from('mcp__mail__send', { to: 'a@b.c' })).detail, /"to": "a@b.c"/);
  assert.equal(JSON.parse(allow()).hookSpecificOutput.decision.behavior, 'allow'); assert.equal(JSON.parse(deny()).hookSpecificOutput.decision.behavior, 'deny');
});
test('a permission shows fields that change what you allow', () => {
  const bash = understand(from('Bash', { command: 'npm test', description: 'Tests', dangerouslyDisableSandbox: true })); assert.equal(bash.text, 'May Claude run this command outside the sandbox?'); assert.equal(bash.detail, 'npm test'); assert.deepEqual(bash.rest, [['description', 'Tests'], ['dangerouslyDisableSandbox', 'true']]); assert.equal(bash.where, '/work/demo-shop');
  assert.match(understand(from('Edit', { file_path: '/a', old_string: 'x', new_string: 'y', replace_all: true })).rest.join(), /^replace_all,true$/); assert.match(understand(from('Monitor', { ws: { url: 'wss://a.b' } })).detail, /wss:\/\/a\.b/);
});
test('a command cannot look like one of the other settings', () => {
  const honest = understand(from('Bash', { command: 'npm test', description: 'Runs `x`' })), fake = understand(from('Bash', { command: 'npm test\n\ndescription: Runs `x`' })); assert.notDeepEqual([honest.detail, honest.rest], [fake.detail, fake.rest]); assert.deepEqual(fake.rest, []);
  assert.deepEqual(understand(from('Bash', { command: 'ls', description: 'a\ntimeout: 5' })).rest, [['description', 'a \\n timeout: 5']]); assert.equal(understand(from('Write', { file_path: '/a\n\n+ x', content: 'y' })).detail, '/a \\n  \\n + x\n\n+ y');
});
test('hidden letters are written out everywhere, and an emoji stays an emoji', () => {
  for (const c of ['\u3164', '\u115f', '\uffa0', '\u2800', '\u180e', '\u034f', '\ufe00', '\ufe0f', '\u{e0100}', '\u{e0041}', '\u00a0', '\u2003', '\u200d', '\u2066', '\ud800']) assert.equal(understand(from('Bash', { command: `a${c}b` })).detail, `a\\u{${c.codePointAt(0).toString(16)}}b`);
  for (const fine of ['\u26a0\ufe0f ok', '\u{1f468}\u200d\u{1f4bb} 1\ufe0f\u20e3', 'a\tb', 'tiếng Việt, 日本語, 한국어']) assert.equal(understand(from('Bash', { command: fine })).detail, fine);
  const tricky = 'Te\u202ea', it = understand(from('AskUserQuestion', { questions: [{ question: 'Is\u00a0it \u200bfine?', options: [{ label: tricky }] }] }));
  assert.equal(it.steps[0].text, 'Is it \\u{200b}fine?'); assert.deepEqual(it.steps[0].options[0], { label: tricky, show: 'Te\\u{202e}a', text: '' }, 'Claude gets the label as it came');
  assert.equal(understand({ id: 1, input: { cwd: '/work/a\u202eb/', tool_name: 'Bash', tool_input: { command: 'ls' } } }).folder, 'a\\u{202e}b');
});
test('a plan and anything unknown stay in Claude Code', () => { assert.equal(understand(from('ExitPlanMode', { plan: 'x' })), null); assert.equal(understand({ id: 1, input: null }), null); assert.equal(understand(from('AskUserQuestion', {})), null); });

test('the card is on the screen, with room for him, and never under the pointer', () => {
  for (const screen of [[1280, 680], [1512, 900], [2056, 1290], [3008, 1650]]) for (const him of [[42, 85], [58, 114], [95, 190]]) for (const card of [[300, 190], [300, 330], [300, 440]]) for (let x = 0; x <= screen[0]; x += 37) for (let y = 0; y <= screen[1]; y += 41) {
    const { left, top, foot } = place([x, y], card, him, screen), where = `pointer ${x},${y} card ${card} him ${him} on ${screen}: ${left},${top}`;
    assert.ok(left >= 0 && left + card[0] <= screen[0] && top - him[1] >= 0 && top + card[1] <= screen[1], where); assert.ok(foot - him[0] / 2 >= left - 1 && foot + him[0] / 2 <= left + card[0] + 1, where);
    assert.ok(x < left - 20 || x > left + card[0] + 20 || y < top - him[1] || y > top + card[1], where);
  }
});
