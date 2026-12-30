// What Claude's sessions mean for him: which state he shows and what he says. The app reads the sessions once a second and passes them in.
// A session is { id, name, editor, status, waitingFor, promptedAt, tool, toolAt, helpers, compactedAt, failedAt, failure, stoppedAt, said, saidAt }. All times are in milliseconds.
const SEARCH = ['Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch', 'Read'], WRITE = ['Edit', 'Write', 'NotebookEdit'];
/** What needs you, or tells you something, shows at once. Other states stay at least this long, so he does not flicker. */
const AT_ONCE = ['question', 'error', 'done', 'idle', 'sleep'], STAY = 6000;

/** The question at the end of an answer in plain text, or ''. Code and marks do not count, and a question long before the end is not for you. */
export function asked(said = '') {
  const text = said.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:[-*>#]+|\d+\.)\s+/gm, '').replace(/[*_`]/g, '').trim(), end = text.lastIndexOf('?');
  if (end < 0 || text.length - end > 160) return '';
  const one = text.slice(0, end + 1).split(/(?<=[.!?:])\s+|\n+/).at(-1).trim(); return one.length > 110 ? `${one.slice(0, 106).replace(/\s+\S*$/, '')}...?` : one.length > 3 ? one : '';
}

const needsYou = (s) => s.status === 'waiting' && s.waitingFor !== 'dialog open';
/** A chat can have a long name. */
export const short = (name) => (name.length > 30 ? `${name.slice(0, 27).replace(/\s+\S*$/, '')}...` : name);
/** The chat you would reply to: one that waits for you, else the one that finished last, else the one you wrote to last. Only VS Code can open one. */
export function latest(sessions) {
  const at = (s) => Math.max(s.saidAt, s.failedAt, s.stoppedAt, s.promptedAt), rank = (s) => (needsYou(s) ? 2 : s.status === 'busy' ? 0 : 1);
  return sessions.filter((s) => s.editor).sort((a, b) => rank(b) - rank(a) || at(b) - at(a))[0] ?? null;
}

export function watcher() {
  let before = null, finished = -1e9, wondered = -1e9, failed = -1e9, limited = -1e9, shown = 'idle', shownAt = -1e9;
  /** Sessions that just finished. */
  const ended = new Map();
  /** Returns { state, must, news, line }: `must` stays until you have answered, `news` is said at once, `line` is about ordinary work. News is [text, seconds, seconds when he has a joke to tell, true for a question to you]. */
  return function read(found, now) {
    // Sessions that another program starts have no promptedAt: count from when they were first seen at work.
    const sessions = found.map((one) => { const s = { ...one, name: short(one.name) }; if (s.promptedAt) return s; const old = before?.get(s.id); return { ...s, promptedAt: old && (old.status !== 'idle' || s.status === 'idle') ? old.promptedAt : s.status === 'idle' ? 0 : now }; });
    const news = [], busy = sessions.filter((s) => s.status === 'busy'), asking = sessions.filter(needsYou);
    for (const s of sessions) {
      const old = before?.get(s.id), minutes = Math.round((now - s.promptedAt) / 60000);
      if (!before || s.status === 'waiting') continue;
      if (s.status === 'busy' && s.promptedAt > (old?.promptedAt ?? 0) && now - s.promptedAt < 15000) { failed = limited = wondered = -1e9; news.push(['On it!', 2.5]); }
      if (s.status !== 'idle' || !old || old.status === 'idle' || s.stoppedAt > s.promptedAt) continue;
      if (s.failedAt > s.promptedAt) {
        if (s.failure === 'rate_limit') { limited = now; news.push(['Out of cookies. The limit is used up.', 15]); } else { failed = now; news.push([`${s.name} stopped with an error`, 15]); }
      } else { finished = now; news.push([`${s.name} is done${minutes > 1 ? `, after ${minutes} minutes` : '!'}`, 8, 4]); ended.set(s.id, now); }
    }
    // The end of the answer can reach the file a moment later than the news that Claude is done.
    for (const [id, at] of ended) {
      const s = sessions.find((one) => one.id === id), question = s?.status === 'idle' && s.saidAt >= s.promptedAt - 1000 ? asked(s.said) : '';
      if (question) { wondered = now; news.push([`${s.name} asks: ${question}`, 14, 14, true]); }
      if (question || !s || s.said || now - at > 4000) ended.delete(id);
    }
    before = new Map(sessions.map((s) => [s.id, s]));

    const last = busy.reduce((a, b) => (b.toolAt > a.toolAt ? b : a), busy[0]), helpers = busy.reduce((sum, s) => sum + s.helpers, 0), longest = Math.floor((now - Math.min(...busy.map((s) => s.promptedAt))) / 60000);
    // A tool from an earlier prompt says nothing about this one.
    const quiet = last ? now - Math.max(last.toolAt, 0) : 0, working = last && last.toolAt > last.promptedAt && quiet < 45000;
    const wanted = asking.length ? 'question' : now - failed < 90000 ? 'error' : now - wondered < 14000 ? 'question' : now - finished < 8000 ? 'done' : !busy.length ? (now - limited < 3600000 ? 'sleep' : 'idle')
      : busy.some((s) => now - s.compactedAt < 10000) ? 'clean-up' : last.tool === 'EnterWorktree' && quiet < 15000 ? 'carry' : helpers > 1 ? 'many-helpers' : helpers ? 'one-helper' : busy.length > 2 ? 'many-sessions' : longest >= 10 ? 'long-work' : !working ? 'think' : SEARCH.includes(last.tool) ? 'search' : 'work';
    if (wanted !== shown && (AT_ONCE.includes(wanted) || AT_ONCE.includes(shown) || now - shownAt > STAY)) { shown = wanted; shownAt = now; }

    const names = [...new Set(busy.map((s) => s.name))].sort().slice(0, 3).join(', ');
    const line = !last ? null : {
      think: `Thinking about ${last.name}...`, work: WRITE.includes(last.tool) ? `Writing in ${last.name}` : last.tool === 'Bash' ? `Running commands in ${last.name}` : `Working on ${last.name}`,
      search: last.tool?.startsWith('Web') ? `Searching the web for ${last.name}` : `Looking through ${last.name}`, 'long-work': `This takes a while. ${longest} minutes so far.`,
      'many-sessions': `${busy.length} sessions at work: ${names}`, 'one-helper': `A helper is working on ${last.name}`, 'many-helpers': `${helpers} helpers are running`, 'clean-up': 'Tidying up the conversation', carry: 'Moving to a new worktree',
    }[shown] ?? null;
    return { state: shown, must: asking.length > 1 ? `${asking.length} sessions need your answer` : asking.length ? `${asking[0].name} needs your answer` : '', news, line };
  };
}
