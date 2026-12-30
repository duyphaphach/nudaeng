// Makes a model from pictures alone. One picture is enough: he breathes, walks and jumps by moving the whole picture, and a mark shows what a missing picture would have shown.
// All numbers are in the same units as a model drawn by code: he is 480 units tall, stands at y = 531 and turns around x = 190.
import { TAU, clamp, keys, n, smooth, wave } from './draw.mjs';
import { STATES, stateOf } from './states.mjs';

const TALL = 480, FEET = 531, MIDDLE = 190, MIDDLE_ON_EDGE = 200;

/** How the whole picture moves: `turn` in degrees, `up` and `side` in units, `stretch` as a share of his height. Every loop fits in 4.8 seconds. */
const breath = (t, size = 1) => ({ stretch: 0.012 * size * wave(t, 2.4) });
const MOVES = {
  idle: (t) => ({ ...breath(t), turn: 1.2 * wave(t, 4.8) }),
  walk: (t) => ({ up: 16 * Math.abs(wave(t, 1.2)), turn: 4 * wave(t, 1.2) }),
  read: (t) => ({ ...breath(t), turn: 1.5 * wave(t, 4.8) }),
  doze: (t) => ({ stretch: keys(t, [[1.4, 0], [3.3, -0.05], [3.8, -0.05], [3.9, 0.03], [4.5, 0]]), turn: keys(t, [[1.4, 0], [1.95, 7], [2.1, 2], [2.6, 10], [2.78, 4], [3.3, 12], [3.8, 12], [3.88, -4], [4.5, 0]]), up: keys(t, [[3.8, 0], [3.95, 34], [4.15, 0]]) }),
  peek: (t) => ({ ...breath(t), turn: 5 * wave(t, 4.8) }),
  think: (t) => ({ ...breath(t), turn: 4 * wave(t, 4.8) }),
  work: (t) => ({ stretch: 0.012 * wave(t, 0.6), turn: 0.8 * wave(t, 1.2) }),
  'long-work': (t) => ({ side: 2.5 * wave(t, 0.1) * keys(t, [[2.3, 0], [2.6, 1], [3.5, 1], [3.7, 0]]), stretch: keys(t, [[2.3, 0], [2.6, -0.03], [3.5, -0.03], [3.7, 0.02], [4.6, 0]]) }),
  'many-sessions': (t) => ({ stretch: 0.03 * wave(t, 0.8), turn: 2 * wave(t, 1.6) }),
  question: (t) => ({ ...breath(t), turn: 6 * wave(t, 0.8), up: 10 * Math.abs(wave(t, 1.6)) }),
  stalk: (t) => { const ready = keys(t, [[0.75, 0], [0.95, 1], [1.5, 1], [1.6, 0]]); return { stretch: -0.13 - 0.07 * ready, turn: 10 + 3 * ready * wave(t, 0.16), up: 8 * (1 - ready) * Math.abs(wave(t, 0.8)), side: 5 * ready * wave(t, 0.16) }; },
  pounce: (t) => { const fly = keys(t, [[0.2, 0], [0.36, 1], [0.84, 1], [0.98, 0]]), high = clamp((t - 0.3) / 0.6); return { stretch: 0.1 * fly - 0.14 * (1 - fly), turn: 8, up: 120 * high * (1 - high) }; },
  'one-helper': (t) => ({ stretch: 0.02 * wave(t, 0.6), turn: 6 * wave(t, 1.2) }),
  'many-helpers': (t) => ({ up: 12 * Math.abs(wave(t, 0.8)), turn: 5 * wave(t, 1.6) }),
  search: (t) => ({ turn: 9 + 3 * wave(t, 0.4), side: 10 * wave(t, 2.4) }),
  'clean-up': (t) => ({ turn: 7 * wave(t, 1.2), side: 14 * wave(t, 1.2) }),
  carry: (t) => ({ up: 10 * Math.abs(wave(t, 1.2)), turn: 3 * wave(t, 1.2) }),
  done: (t) => { const u = (t % 0.6) / 0.6, air = clamp((u - 0.18) / 0.64), high = 4 * air * (1 - air), land = u < 0.18 ? Math.sin((u / 0.18) * Math.PI) : 0; return { up: 70 * high, stretch: 0.05 * high - 0.09 * land }; },
  error: (t) => ({ side: 7 * wave(t, 0.3) * keys(t, [[0.1, 0], [0.3, 1], [0.9, 1], [1.2, 0]]), turn: 2 * wave(t, 2.4) }),
  hungry: (t) => ({ stretch: -0.03 + 0.012 * wave(t, 2.4), turn: 3 * wave(t, 4.8) }),
  sleep: (t) => ({ stretch: -0.03 + 0.025 * wave(t, 2.4), turn: 3 }),
  dizzy: (t) => ({ turn: 10 * wave(t, 2.4), side: 12 * wave(t, 2.4, 0.25) }),
  eat: (t) => ({ stretch: 0.02 * wave(t, 0.3) }),
  held: () => ({ stretch: 0.04 }),
};

/** One picture in the page. A strip of frames moves by itself, so the page never has to load it again. */
function image({ href, width, height, frames = 1, fps = 10, pixelated }) {
  const steps = Array.from({ length: frames }, (_, i) => `${-i * width} 0`).join(';'), whole = `<image href="${href}" width="${width * frames}" height="${height}" preserveAspectRatio="none"${pixelated ? ' style="image-rendering:pixelated"' : ''}>`;
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" overflow="hidden">${frames > 1 ? `${whole}<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="${steps}" dur="${n(frames / fps)}s" repeatCount="indefinite"/>` : whole}</image></svg>`;
}

/** `pictures` has, for every state and act, { href, width, height, box, frames, fps, size, moves }. tools/load.mjs reads them from the folder. `box` is the part that is not clear: left, top, right, bottom. */
export function make({ title, pictures, says = {}, size = 1, head = 0.45, walks = 'right', moves = true, pixelated = false }) {
  const { idle } = pictures, tall = TALL * size, unit = tall / (idle.box[3] - idle.box[1]), wide = unit * (idle.box[2] - idle.box[0]);
  const shown = (name) => { let at = pictures[name] ? name : stateOf(name); while (!pictures[at] && at) at = STATES[at]?.instead; return at ?? 'idle'; };
  /** Pictures on a canvas of the same size keep their place on it. Any other picture stands on its own lowest point. */
  const place = (p) => { const scale = unit * (p.size ?? 1), [left, , right, bottom] = p.width === idle.width && p.height === idle.height ? idle.box : p.box; return { scale, x: MIDDLE - scale * (left + right) / 2, y: FEET - scale * bottom }; };
  const put = (p, flip = false, { scale, x, y } = place(p)) => `<g transform="${flip ? `translate(${2 * MIDDLE} 0) scale(-1 1) ` : ''}translate(${n(x)} ${n(y)}) scale(${scale.toFixed(5)})">${image({ pixelated, ...p })}</g>`;
  const balloon = (text) => { const x = MIDDLE + 0.36 * wide, y = FEET - tall - 6; return `<circle cx="${n(x)}" cy="${n(y)}" r="38" fill="#fff" stroke="#120d08" stroke-width="6"/><text x="${n(x)}" y="${n(y + 18)}" font-family="ui-rounded, system-ui, sans-serif" font-weight="700" font-size="52" text-anchor="middle" fill="#120d08">${text}</text>`; };
  const move = (x, y, turn, across, along) => `translate(${n(x)} ${n(y)}) rotate(${n(turn)}) scale(${across.toFixed(4)} ${along.toFixed(4)}) translate(${-MIDDLE} ${-FEET})`;
  const ready = Object.fromEntries(Object.entries(pictures).map(([name, p]) => [name, put(p, walks === 'left' && ['walk', 'carry'].includes(stateOf(name)))]));
  /** The pictures of every state that has its own, with what he says for each. */
  const acts = {}; for (const name of Object.keys(pictures)) (acts[stateOf(name)] ??= {})[name] = says[name] ?? says[stateOf(name)] ?? [];
  for (const name of Object.keys(says)) acts[name.split('.')[0]] ??= { [name]: says[name] };

  /** His own picture for an edge touches the edge. Without one he leans in from the side, hangs upside down from the top, and looks up from the bottom. */
  function onEdge(side, t, hand) {
    const out = hand.out ?? smooth(0.5 + 0.5 * wave(t, 4.8)), other = { left: 'right', right: 'left' }[side], way = side === 'left' ? 1 : -1, along = 1 + 0.012 * wave(t, 2.4);
    const own = pictures[`edge-${side}`] ?? pictures[`edge-${other}`], flip = !pictures[`edge-${side}`];
    if (own) {
      const scale = unit * (own.size ?? 1), [left, top, right, bottom] = own.box, at = { left: [-left * scale, FEET - bottom * scale], right: [-right * scale, FEET - bottom * scale], top: [MIDDLE_ON_EDGE - scale * (left + right) / 2, -top * scale], bottom: [MIDDLE_ON_EDGE - scale * (left + right) / 2, FEET - bottom * scale] }[flip ? other : side];
      const x = { left: 0, right: 0 }[side] ?? MIDDLE_ON_EDGE, y = side === 'top' ? 0 : FEET;
      return { move: `translate(${x} ${y}) scale(${flip ? -1 : 1} ${along.toFixed(4)}) translate(${-x} ${-y})`, picture: `<g transform="translate(${n(at[0])} ${n(at[1])}) scale(${scale.toFixed(5)})">${image({ pixelated, ...own })}</g>` };
    }
    const picture = ready[shown(side === 'top' || side === 'bottom' ? 'held' : 'peek')];
    if (side === 'top') return { move: move(MIDDLE_ON_EDGE, 0, (3 + 5 * out) * wave(t, 2.4), 1, -along), picture };
    if (side === 'bottom') return { move: move(MIDDLE_ON_EDGE, FEET + (1 - share.bottom(out)) * tall, 4 * out * wave(t, 1.6), 1, along), picture };
    return { move: move(way * (share.side(out) - 0.5) * wide, FEET, way * (5 + 5 * out), 1, along), picture };
  }
  /** How much of him shows at an edge, from his rest until he leans out. */
  const share = { side: (out) => 0.66 + 0.24 * out, bottom: (out) => 0.45 + 0.35 * out };
  const ownEdge = (side) => pictures[`edge-${side}`] ?? pictures[`edge-${{ left: 'right', right: 'left' }[side]}`], across = (side, out) => (ownEdge(side) ? unit * (ownEdge(side).size ?? 1) * (ownEdge(side).box[2] - ownEdge(side).box[0]) : share.side(out) * wide), high = (side) => unit * (ownEdge(side).size ?? 1) * (ownEdge(side).box[3] - ownEdge(side).box[1]);

  return {
    title, acts, speed: 166, crown: MIDDLE, above: Object.fromEntries(['done', ...Object.keys(acts.done ?? {})].map((name) => [name, 70])), swats: false, eating: 2.4, seconds: () => 4.8,
    shadow: { standing: [MIDDLE, 0.36 * wide] },
    body: { neck: [MIDDLE, FEET - 0.86 * tall], feet: FEET, middle: MIDDLE, tall, face: [MIDDLE, FEET - 0.75 * tall], mouth: [MIDDLE, FEET - 0.62 * tall], touch: { standing: [[MIDDLE - wide / 2, MIDDLE + wide / 2, FEET - tall - 12, FEET - tall * (1 - head)], [MIDDLE - wide / 2, MIDDLE + wide / 2, FEET - tall * (1 - head), FEET]] } },
    edges: {
      left: { line: 0, hide: 0.68 * across('left', 0.1), mouth: (out) => [0.8 * across('left', out), FEET - 0.9 * tall] }, right: { line: 0, hide: 0.68 * across('right', 0.1), mouth: (out) => [-0.8 * across('right', out), FEET - 0.9 * tall] },
      top: { line: 0, mouth: () => [MIDDLE_ON_EDGE, (ownEdge('top') ? high('top') : tall) + 14] }, bottom: { line: FEET, mouth: (out) => [MIDDLE_ON_EDGE, FEET - (ownEdge('bottom') ? high('bottom') : share.bottom(out) * tall)] },
    },
    draw(name, t, hand = {}) {
      if (name.startsWith('edge-')) return onEdge(name.slice(5), t, hand);
      // He wakes up at the end of falling asleep, so his eyes are open again.
      const from = name === 'doze' && t > 3.8 ? 'idle' : shown(name), still = moves && (pictures[from].moves ?? true), { turn = 0, up = 0, side = 0, stretch = 0 } = still ? MOVES[stateOf(name)](t) : {};
      const spin = hand.woozy === undefined ? 0 : 12 * Math.sin(TAU * hand.woozy), long = stretch + (hand.stretch ?? 0), mark = from !== name && STATES[stateOf(name)].mark;
      return { move: move(MIDDLE + side, FEET - up, turn + spin + 0.5 * (hand.tilt ?? 0) + 0.3 * (hand.lean ?? 0), 1 - 0.6 * long + (hand.belly ?? 0) * 0.4, 1 + long), picture: ready[from] + (mark ? balloon(mark) : '') };
    },
  };
}
