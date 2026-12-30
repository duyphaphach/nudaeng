// What a question from Claude Code means for the card, and your answer in the form that Claude Code expects from a PermissionRequest hook:
// https://code.claude.com/docs/en/hooks#permissionrequest-decision-control. Nothing here touches the page.

/** Letters that hide or reorder text would let a command look different from what it is, so they are written out. An emoji keeps the ones that belong to it. */
const HIDDEN = /(\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?(?:\u200d\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)*|[0-9#*]\ufe0f\u20e3)|(?![\n\t])[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;
const plain = (text) => String(text ?? '').replaceAll('\r\n', '\n').replace(HIDDEN, (c, emoji) => emoji ?? `\\u{${c.codePointAt(0).toString(16)}}`);
/** In a sentence a special space is only a space. */
export const words = (text) => plain(String(text ?? '').replace(/\p{Zs}/gu, ' '));
const lines = (mark, text) => plain(text).split('\n').map((line) => `${mark} ${line}`).join('\n'), one = (what) => plain(typeof what === 'string' ? what : JSON.stringify(what)).replaceAll('\n', ' \\n ');
/** What each tool is about to do, in words, the fields that say it, and how they look. */
const RUN = ['run this command', ['command']], TOOLS = {
  Bash: RUN, PowerShell: RUN, Monitor: RUN, Read: ['read this file', ['file_path'], (i) => one(i.file_path)], WebFetch: ['open this page', ['url']], WebSearch: ['search the web for this', ['query']],
  Write: ['write this file', ['file_path', 'content'], (i) => `${one(i.file_path)}\n\n${lines('+', i.content)}`], Edit: ['change this file', ['file_path', 'old_string', 'new_string'], (i) => `${one(i.file_path)}\n\n${lines('-', i.old_string)}\n${lines('+', i.new_string)}`],
};
/** Everything you must see before you allow it: also every field that this list does not know. Those come apart from the command, so that a command cannot look like one of them. */
function permission(tool, about) {
  const [does, main, look = (i) => plain(i[main[0]])] = TOOLS[tool] ?? [], known = main?.every((key) => typeof about[key] === 'string');
  if (!known) return { text: `May Claude use ${plain(tool)}?`, detail: plain(JSON.stringify(about, null, 2)), rest: [] };
  return { text: `May Claude ${does}${about.dangerouslyDisableSandbox ? ' outside the sandbox' : ''}?`, detail: look(about), rest: Object.entries(about).filter(([key]) => !main.includes(key)).map(([key, what]) => [one(key), one(what)]) };
}

/** Returns { id, session, folder, kind, steps } or, for a permission, { ..., kind: 'permission', where, text, detail, rest }. Returns null for what only Claude Code itself can show, such as a plan. */
export function understand({ id, input }) {
  const { session_id: session = '', cwd = '', tool_name: tool = '', tool_input: about = {} } = input ?? {}, folder = words(cwd.replace(/[/\\]+$/, '').split(/[/\\]/).at(-1) || 'Claude');
  if (tool === 'ExitPlanMode' || !tool) return null;
  if (tool === 'AskUserQuestion') {
    // `label` goes back to Claude, so it stays exactly as it came. `show` is what you see.
    const steps = (about.questions ?? []).map((q) => ({ head: words(q.header), text: words(q.question), many: q.multiSelect === true, more: (q.options ?? []).some((o) => o.preview), options: (q.options ?? []).map((o) => ({ label: String(o.label ?? ''), show: words(o.label), text: words(o.description) })) }));
    return steps.length ? { id, session, folder, kind: 'question', steps } : null;
  }
  return { id, session, folder, kind: 'permission', where: one(cwd), ...permission(tool, about) };
}
const say = (decision) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });
/** `picks` has one entry for every question: the label, your own words, or a list of labels. */
export const answer = ({ input }, picks) => say({ behavior: 'allow', updatedInput: { ...input.tool_input, answers: Object.fromEntries(input.tool_input.questions.map((q, i) => [q.question, [picks[i]].flat().join(', ')])) } });
export const allow = () => say({ behavior: 'allow' });
export const deny = () => say({ behavior: 'deny', message: 'The user pressed Deny.' });

const REST = 1, LONGEST = 4;
/** Does he come now? A short rest of your hands is the best moment. But somebody who works without a rest must see the question too, so he never waits longer than LONGEST. All in seconds. */
export const comes = (rested, waited) => rested >= REST || waited >= LONGEST;

const GAP = 34, EDGE = 8;
/**
 * Where the card goes: beside the pointer, never under it, so that a click you were about to make in another window cannot answer. He stands on top of it, so there must be room for him too.
 * All in pixels: the pointer [x, y], the card [w, h], him [w, h], the screen [w, h]. Returns { left, top, foot, face }: `foot` is where he stands, and he looks at the pointer.
 */
export function place([x, y], [w, h], [wide, tall], [W, H]) {
  const top = Math.max(tall + EDGE, Math.min(H - h - EDGE, y - h * 0.4)), left = Math.max(EDGE, Math.min(W - w - EDGE, x - w / 2)), right = W - x >= x;
  const sides = [[x + GAP, top, 1], [x - GAP - w, top, -1]], spots = [...(right ? sides : sides.reverse()), [left, y + GAP + tall, 0], [left, y - GAP - h, 0]];
  const [l, t, side] = spots.find(([l, t]) => l >= EDGE && l + w <= W - EDGE && t >= tall + EDGE && t + h <= H - EDGE) ?? [x < W / 2 ? W - w - EDGE : EDGE, top, x < W / 2 ? 1 : -1];
  const foot = side === 0 ? l + w / 2 : side > 0 ? l + wide * 0.62 : l + w - wide * 0.62;
  return { left: Math.round(l), top: Math.round(t), foot: Math.round(foot), face: x < foot ? -1 : 1 };
}
