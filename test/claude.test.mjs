import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latest, short, watcher } from '../claude.mjs';

const MINUTE = 60000, START = 1e12;
const session = (more = {}) => ({ id: 'a', name: 'shop', status: 'idle', waitingFor: '', promptedAt: START, tool: '', toolAt: 0, helpers: 0, compactedAt: 0, failedAt: 0, failure: '', stoppedAt: 0, ...more });
/** Shows him each moment in turn, and returns what he made of the last one. */
const after = (...moments) => { const read = watcher(); return moments.map(([seconds, ...sessions]) => read(sessions, START + seconds * 1000)).at(-1); };
const busy = (more) => session({ status: 'busy', ...more }), used = (tool, seconds) => ({ tool, toolAt: START + seconds * 1000 });

test('nothing runs', () => assert.deepEqual(after([0, session()]), { state: 'idle', must: '', news: [], line: null }));
test('a prompt', () => { const it = after([-1, session({ promptedAt: 0 })], [1, busy()]); assert.equal(it.state, 'think'); assert.deepEqual(it.news, [['On it!', 2.5]]); });
test('a tool from an earlier prompt does not count', () => assert.equal(after([5, busy(used('Grep', -20))]).state, 'think'));
test('searching and writing', () => {
  assert.equal(after([10, busy(used('Grep', 9))]).state, 'search');
  const it = after([10, busy(used('Edit', 9))]); assert.equal(it.state, 'work'); assert.equal(it.line, 'Writing in shop');
});
test('ordinary states do not flicker', () => { assert.equal(after([10, busy(used('Edit', 9))], [12, busy(used('Grep', 11))]).state, 'work'); assert.equal(after([10, busy(used('Edit', 9))], [17, busy(used('Grep', 16))]).state, 'search'); });
test('a question comes first and stays', () => {
  const asks = session({ status: 'waiting', waitingFor: 'permission prompt' }), it = after([10, busy()], [11, asks], [500, asks, busy({ id: 'b' })]);
  assert.equal(it.state, 'question'); assert.equal(it.must, 'shop needs your answer');
  assert.equal(after([1, asks, { ...asks, id: 'b' }]).must, '2 sessions need your answer');
  assert.equal(after([1, session({ status: 'waiting', waitingFor: 'dialog open' })]).state, 'idle');
});
test('finished', () => {
  const it = after([10, busy()], [6 * 60, session()]); assert.equal(it.state, 'done'); assert.deepEqual(it.news, [['shop is done, after 6 minutes', 8, 4]]);
  assert.equal(after([10, busy()], [20, session()], [40, session()]).state, 'idle');
});
test('you stopped it', () => assert.deepEqual(after([10, busy()], [20, session({ stoppedAt: START + 19000 })]).news, []));
test('errors', () => {
  const it = after([10, busy()], [20, session({ failedAt: START + 19000, failure: 'server_error' })]); assert.equal(it.state, 'error'); assert.equal(it.news[0][0], 'shop stopped with an error');
  assert.equal(after([10, busy()], [20, session({ failedAt: START + 19000, failure: 'rate_limit' })]).state, 'sleep');
});
test('helpers, many sessions, long tasks, tidying and worktrees', () => {
  assert.equal(after([5, busy({ helpers: 1 })]).state, 'one-helper'); assert.equal(after([5, busy({ helpers: 3 })]).line, '3 helpers are running');
  assert.equal(after([5, busy(), busy({ id: 'b', name: 'api' }), busy({ id: 'c' })]).line, '3 sessions at work: api, shop');
  assert.equal(after([12 * 60, busy(used('Bash', 12 * 60 - 1))]).line, 'This takes a while. 12 minutes so far.');
  assert.equal(after([60, busy({ compactedAt: START + 55000 })]).state, 'clean-up'); assert.equal(after([60, busy(used('EnterWorktree', 55))]).state, 'carry');
});
test('a session without the time of its prompt counts from when it was first seen at work', () => {
  const none = { promptedAt: 0 };
  assert.equal(after([0, busy(none)]).state, 'think');
  assert.equal(after([0, busy(none)], [12 * 60, busy({ ...none, ...used('Bash', 12 * 60 - 1) })]).line, 'This takes a while. 12 minutes so far.');
  assert.deepEqual(after([0, session(none)], [10, busy(none)]).news, [['On it!', 2.5]]); assert.deepEqual(after([0, session(none)], [10, busy(none)], [11, busy(none)]).news, []);
  assert.deepEqual(after([0, busy(none)], [6 * 60, session(none)]).news, [['shop is done, after 6 minutes', 8, 4]]);
  assert.equal(after([0, busy(none)], [20, session({ ...none, failedAt: START + 19000, failure: 'server_error' })]).state, 'error');
});
test('a question in plain text at the end of an answer', () => {
  const said = (text) => ({ said: text, saidAt: START + 9500 }), it = after([5, busy()], [10, session(said('All done.\n\n**Q1:** Shall I publish `v2`?'))]);
  assert.equal(it.state, 'question'); assert.equal(it.news.at(-1)[0], 'shop asks: Shall I publish v2?'); assert.equal(it.news.at(-1)[3], true, 'in color'); assert.equal(it.must, '');
  assert.equal(after([5, busy()], [10, session()], [11, session(said('May I delete it?'))]).news[0][0], 'shop asks: May I delete it?', 'the file can come later');
  assert.deepEqual(after([5, busy()], [10, session(said('May I delete it?'))], [11, session(said('May I delete it?'))]).news, [], 'only once');
  assert.equal(after([5, busy()], [10, session(said('May I delete it?'))], [19, busy({ promptedAt: START + 18500 })]).state, 'think', 'you replied');
  assert.equal(after([5, busy()], [10, session(said('Is it fast? Yes. ' + 'It takes two seconds on this computer. '.repeat(6)))]).state, 'done');
  assert.equal(after([5, busy()], [10, session(said('Run this:\n```sh\nls ?\n```'))]).state, 'done');
});
test('a long name of a chat', () => {
  assert.equal(short('JANIO HELPER'), 'JANIO HELPER'); assert.equal(short('Shared memory across team Claude accounts'), 'Shared memory across team...'); assert.equal(short('x'.repeat(50)), `${'x'.repeat(27)}...`);
  assert.equal(after([10, busy({ name: 'Shared memory across team Claude accounts' })], [20, session({ name: 'Shared memory across team Claude accounts' })]).news[0][0], 'Shared memory across team... is done!');
});
test('the chat you would reply to', () => {
  const chat = (id, status, more = {}) => session({ id, status, editor: true, saidAt: 0, ...more }), id = (...all) => latest(all)?.id;
  assert.equal(id(chat('old', 'idle', { saidAt: START + 1 }), chat('last', 'idle', { saidAt: START + 2 }), chat('work', 'busy', { promptedAt: START + 9 })), 'last');
  assert.equal(id(chat('last', 'idle', { saidAt: START + 2 }), chat('waits', 'waiting')), 'waits'); assert.equal(id(chat('last', 'idle', { saidAt: START + 2 }), chat('dialog', 'waiting', { waitingFor: 'dialog open' })), 'last');
  assert.equal(id(chat('one', 'busy'), chat('two', 'busy', { promptedAt: START + 5 })), 'two');
  assert.equal(id(session({ id: 'terminal' })), undefined); assert.equal(id(), undefined);
});
