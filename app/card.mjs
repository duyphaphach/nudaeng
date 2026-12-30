// The card he brings: a question with its choices, or a permission. All text comes from Claude, so it is only ever set as text, never as HTML.

/** A click counts only when its press came after this time. You may be in the middle of a click when he lands, or click twice on the last question. */
const DEAF = 600, BETWEEN = 350;
/** Shows a fade at the bottom while there is more to scroll to. The answer is true when the end is in view. */
const ended = (box) => { const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 4; box.classList.toggle('cut', !end); return end; };
const make = (tag, name, text) => { const e = document.createElement(tag); if (name) e.className = name; if (text !== undefined) e.textContent = text; return e; };

/** `root` is the empty element of the card. `keys(on)` gives this window the keyboard, or gives it back. */
export function card(root, { keys }) {
  let about = null, step = 0, picks = [], heard = 0, typing = false, over = false, update = () => {}, done = {}, hot = null, shown = 0, pressed = 0, inside = false;
  const button = (name, act) => { const b = make('button', name); b.type = 'button'; b.addEventListener('click', (e) => { const twice = e.detail > 1 && !b.hasAttribute('aria-pressed'); if (performance.now() >= heard && !(e.detail && pressed < heard) && !twice && !b.disabled) act(b); }); return b; };
  root.addEventListener('pointerdown', () => { pressed = performance.now(); }, true);
  const type = (on) => { if (on !== typing) { typing = on; keys(on); } };
  function next(pick) { picks[step] = pick; if (step + 1 < about.steps.length) { step++; draw(); heard = performance.now() + BETWEEN; } else done.answer(picks); }

  function question({ head, text, many, more, options }) {
    const chosen = new Set([picks[step]].flat().filter((label) => options.some((o) => o.label === label))), field = make('input'), send = button('send', () => finish()), list = make('div', 'list'), box = make('p', 'text', text), bottom = foot(''); let read = false;
    const finish = () => { const own = field.value.trim(), all = [...(many ? chosen : []), ...(own ? [own] : [])]; if (all.length) next(many ? all : own); }, ready = () => {
      // The end of a long question can change what it means.
      read ||= ended(box); ended(box); for (const b of list.children) b.disabled = over || !read;
      send.disabled = over || !read || (!field.value.trim() && !(many && chosen.size));
      bottom.querySelector('small').textContent = over ? 'You answered in Claude Code' : !read ? 'Read the question to its end' : more ? 'VS Code has previews of these' : waiting();
    };
    for (const [i, { label, show, text: small }] of options.entries()) {
      const b = button('choice', () => { if (!many) { next(label); return; } if (!chosen.delete(label)) chosen.add(label); b.setAttribute('aria-pressed', String(chosen.has(label))); ready(); });
      if (many) b.setAttribute('aria-pressed', String(chosen.has(label)));
      const inside = make('span'); inside.append(make('b', '', show)); if (small && small !== show) inside.append(make('small', '', small)); const mark = make('i', many ? 'box' : 'dot'); mark.append(make('i', 'paw')); b.style.setProperty('--i', i); b.append(mark, inside); list.append(b);
    }
    field.type = 'text'; field.placeholder = 'Or type your own answer'; field.setAttribute('aria-label', 'Your own answer'); field.autocomplete = 'off'; field.spellcheck = false;
    // A field that kept the focus while you were in another window does not say so again. The press does.
    field.addEventListener('pointerdown', () => type(true)); field.addEventListener('focus', () => type(true)); field.addEventListener('blur', () => type(false)); field.addEventListener('input', ready);
    field.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter' && !send.disabled) finish(); if (e.key === 'Escape' || (e.key === 'Enter' && over)) field.blur(); });
    send.textContent = many && step + 1 >= about.steps.length ? 'Send' : many ? 'Next' : 'Send'; box.addEventListener('scroll', ready); update = ready; requestAnimationFrame(ready);
    const own = make('div', 'own'); own.append(field, send); list.addEventListener('scroll', () => ended(list)); requestAnimationFrame(() => ended(list));
    return [title(head, about.steps.length > 1 ? `${step + 1} of ${about.steps.length}` : ''), ...place(about.name === about.folder ? '' : about.folder), box, list, own, bottom];
  }
  function permission({ text, detail, rest, where }) {
    const box = make('div', 'all'), yes = button('yes', () => done.allow()), no = button('no', () => done.deny()), row = make('div', 'row');
    // Nobody should allow what they have not seen, so a long command must be read to its end.
    const read = () => { if (ended(box)) yes.disabled = false; yes.textContent = yes.disabled ? 'Read to the end' : 'Allow once'; };
    yes.disabled = true; yes.textContent = 'Allow once'; box.append(make('pre', '', detail)); if (rest.length) box.append(make('h2', '', 'Other settings'));
    for (const [name, value] of rest) { const line = make('p', 'rest'); line.append(make('b', '', name), ' ', make('bdi', '', value)); box.append(line); }
    box.tabIndex = 0; box.addEventListener('scroll', read); no.textContent = 'Deny'; row.append(no, yes); requestAnimationFrame(read);
    return [title('Permission'), make('p', 'text', text), box, ...place(where), row, foot(waiting())];
  }
  const place = (where) => { if (!where) return []; const p = make('p', 'where'); p.append('in ', make('bdi', '', where)); return [p]; };
  const title = (head, count) => { const h = make('header'), name = make('b'); name.append(make('i', 'paw'), make('span', '', about.name)); h.append(name, make('span', '', head)); if (count) h.append(make('em', '', count)); return h; };
  const waiting = () => (done.more() ? `${done.more()} more waiting` : '');
  function foot(note) {
    const f = make('footer'), later = button('link', () => done.later()); later.textContent = 'Later';
    if (step > 0) { const back = button('link', () => { step--; draw(); heard = performance.now() + BETWEEN; }); back.textContent = 'Back'; f.append(back); }
    f.append(make('small', '', note), later); return f;
  }
  function draw() { type(false); hot = null; update = () => {}; root.firstElementChild.replaceChildren(...(about.kind === 'permission' ? permission(about) : question(about.steps[step]))); }

  return {
    /** Fills the card, still hidden, and returns the room it needs. He stands on its top, so the tallest question decides. */
    prepare(what, calls) {
      about = what; done = calls; picks = []; over = false; root.className = 'measure'; let tall = 0;
      for (step = (about.steps?.length ?? 1) - 1; step >= 0; step--) { draw(); tall = Math.max(tall, root.offsetHeight); }
      step = 0; draw(); return [root.offsetWidth, tall];
    },
    show({ left, top, foot: x }) { root.style.left = `${left}px`; root.style.top = `${top}px`; root.style.setProperty('--foot', `${x - left}px`); root.className = 'on'; shown = performance.now(); heard = shown + DEAF; inside = false; },
    room: () => [root.offsetWidth, root.offsetHeight],
    typing: () => typing,
    /** Somebody answered in Claude Code while you type here. The card stays until you leave the field, so that the rest of your words does not go to another window. */
    late() { over = true; update(); }, over: () => over && root.className === 'on',
    /** Folds the card up under his feet. */
    fold() { type(false); hot = about = null; if (root.className === 'on') root.className = 'off'; else root.className = ''; },
    open: () => root.className === 'on',
    has: (e) => !!e && root.className === 'on' && root.contains(e),
    /** The page does not hear the pointer while another window is active, so the app says what is under it. */
    hover(e) {
      // You came over it before you could see it, so it waits a little longer.
      const on = this.has(e), time = performance.now(); if (on && !inside && time < shown + DEAF) heard = Math.max(heard, time + DEAF); inside = on;
      const now = root.className === 'on' ? e?.closest?.('button') ?? null : null, b = now && root.contains(now) ? now : null; if (b === hot) return; hot?.classList.remove('hot'); hot = b; hot?.classList.add('hot');
    },
  };
}
