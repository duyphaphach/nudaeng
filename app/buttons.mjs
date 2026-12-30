// The three cookies beside him while the pointer is on him: a new chat, a reply, and hide.
const DRAW = { new: 'M5 19l1.1-4.3L15.4 5.4a2.1 2.1 0 0 1 3 3L9.2 17.8ZM13.3 7.5l3 3', reply: 'M9.5 5.5L4 11l5.5 5.5M4.5 11h9.3a5.7 5.7 0 0 1 5.7 5.7v1.8', hide: 'M5.5 9l6.5 6.5L18.5 9' };
/** He may only pass under the pointer, so they wait a moment. And they stay long enough for the way from him to them. All in milliseconds. */
const AFTER = 220, STAY = 550, DEAF = 200;
const SVG = 'http://www.w3.org/2000/svg';

/** `acts` has a function for every button, and `names` tells what is written beside it, asked each time they show. A button without a name is not there. */
export function buttons(root, acts, names) {
  let since = null, left = 0, shown = 0, hot = null, spot = [0, 0]; const label = document.createElement('b'), all = {};
  for (const [id, path] of Object.entries(DRAW)) {
    const b = document.createElement('button'), svg = document.createElementNS(SVG, 'svg'), line = document.createElementNS(SVG, 'path'); b.type = 'button'; svg.setAttribute('viewBox', '0 0 24 24'); line.setAttribute('d', path); svg.append(line); b.append(svg);
    b.addEventListener('click', (e) => { if (on() && performance.now() > shown + DEAF && !(e.detail > 1)) { hide(); acts[id](); } }); all[id] = b;
  }
  root.append(...Object.values(all), label);
  const on = () => root.classList.contains('on'), hide = () => { root.classList.remove('on'); since = null; light(null); };
  function light(b) { if (b === hot) return; hot?.classList.remove('hot'); hot = b; hot?.classList.add('hot'); label.textContent = hot?.getAttribute('aria-label') ?? ''; if (hot) label.style.top = `${hot.offsetTop + hot.offsetHeight / 2}px`; }
  return {
    on, hide, has: (e) => !!e && on() && root.contains(e), box: () => root.getBoundingClientRect(),
    /** The page does not hear the pointer while another window is active, so the app says what is under it. */
    hover(e) { light(on() && root.contains(e) ? e.closest('button') : null); },
    /** Once for every picture. `near`: the pointer is on him. `may`: he rests, so that they do not run away. `him` is where he is, [left, top, right, bottom], and `below` where his bubble ends. */
    update(near, may, him, below) {
      const now = performance.now(); if (near || hot) left = now;
      if (!may || (on() && now - left > STAY)) { if (on() || !may) hide(); return; }
      if (!on()) { if (!near) { since = null; return; } since ??= now; if (now - since < AFTER) return; for (const [id, b] of Object.entries(all)) { const name = names[id](); b.hidden = !name; if (name) b.setAttribute('aria-label', name); } }
      const w = root.offsetWidth, h = root.offsetHeight, way = him[0] + him[2] > innerWidth ? 'left' : 'right', x = way === 'left' ? him[0] - w - 7 : him[2] + 7, y = Math.max(4, Math.min(innerHeight - h - 6, Math.max((him[1] + him[3] - h) / 2, below)));
      // He breathes and swings things, so they only follow a real move, and never away from under the pointer.
      if (!on() || !hot && Math.hypot(x - spot[0], y - spot[1]) > 12) { spot = [x, y]; root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; root.dataset.way = way; }
      // They appear there, they do not fly in from the last place.
      if (!on()) { void root.offsetWidth; shown = now; root.classList.add('on'); }
    },
  };
}
