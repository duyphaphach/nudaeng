# Models

A model is one folder here. `pet.json` in the main folder says which one the app shows. A folder with one picture, `idle.png`, is already a complete pet.

```
models/miso/
  idle.png        he stands and does nothing (the only picture he needs)
  sleep.png
  walk.png
  model.json      optional: his name and settings
  icon.png        optional: the app icon, 512 x 512. Without it the app uses his head from idle
```

## From a pile of pictures

```sh
npm run new -- Miso ~/Downloads/miso
```

This copies the pictures into `models/miso/`, chooses him in `pet.json`, and draws a board with every state. Your own files stay as they are. It also:

- matches file names to states, so `cat sleeping.png` becomes `sleep`
- joins numbered pictures, such as `walk1.png` and `walk2.png`, into one animation
- keeps other pictures of the same state as acts, see below. For a state that you name yourself it adds none
- takes away a plain background
- makes very large pictures smaller

Say the state yourself when a name does not tell it: `npm run new -- Miso ~/Downloads/miso idle=IMG_1.png sleep=IMG_4.png`. Use commas for the frames of one animation, `walk=a.png,b.png`, and `@6` for a strip of 6 frames, `walk=strip.png@6`.

## The states

The state is the file name. The last column is shown while there is no picture for it.

| State | Meaning | When | Without a picture |
| --- | --- | --- | --- |
| `idle` | Nothing to do | No session is working | needed |
| `walk` | Walking | Strolls when you leave him alone | `idle` |
| `read` | Reading | Now and then, when nothing happens | `idle` |
| `doze` | Falling asleep | You are away, then come back | `sleep` |
| `peek` | Peeking | Hides, then looks out | `idle` |
| `think` | Thinking | You sent a prompt | `idle` |
| `work` | Working | Claude edits files or runs commands | `idle` |
| `long-work` | Working for a long time | One task takes over 10 minutes | `work` |
| `many-sessions` | Building | 3 or more sessions are working | `work` |
| `question` | Has a question | Claude needs your answer | `idle` |
| `stalk` | Stalking | He creeps closer before he brings you a question | `walk` |
| `pounce` | Pouncing | He jumps to your pointer with the question | `held` |
| `one-helper` | One helper | 1 subagent is running | `work` |
| `many-helpers` | Many helpers | 2 or more subagents are running | `one-helper` |
| `search` | Searching | Claude searches files or the web | `work` |
| `clean-up` | Cleaning up | Claude compacts the conversation | `work` |
| `carry` | Carrying | Claude makes a new worktree | `walk` |
| `done` | Finished | Claude finished | `idle` |
| `error` | Hit an error | Claude stopped with an error | `idle` |
| `hungry` | Low on cookies | Your plan limit is almost used up | `idle` |
| `sleep` | Out of cookies | Your plan limit is used up | `idle` |
| `dizzy` | Dizzy | You shake him | `error` |
| `eat` | Eating | You give him a cookie | `idle` |
| `held` | Picked up | You drag him | `idle` |
| `edge-left` | Holds the left edge | Drag him to the left of the screen | `peek`, leaning in from the side |
| `edge-right` | Holds the right edge | Drag him to the right of the screen | `peek`, leaning in from the side |
| `edge-top` | Holds the top edge | Drag him to the top of the screen | `held`, upside down |
| `edge-bottom` | Holds the bottom edge | Drag him to the bottom of the screen | `held`, looking up from below |

`think`, `question`, `error` and `sleep` also get a small mark above his head while they have no picture. A picture for `edge-left` also serves the right edge, mirrored, and the other way round. Draw it so that the side at the edge touches the border of the picture.

## Acts: more than one picture for a state

An act is another way to show a state. Its file name is the state, a point, and a word of your own:

```
work.png            he works
work.piano.png      he works, but at a piano
work.spaghetti.png
```

He picks one at random when a state begins, shows all of them before he starts again, and changes when a state lasts long. When nothing happens he stays in `idle` most of the time and does an act of `idle` now and then. `doze`, `peek` and the four edges have no acts.

The word has letters, numbers, `-` and `_`. When you import, name an act the same way: `work.piano=IMG_3.png`. His lines are in `model.json`. An act without lines of its own says those of its state:

```json
{ "says": { "work": ["Type, type, type."], "work.piano": ["This one is in C sharp.", "Moonlight Refactoring."] } }
```

## The pictures

- **Kinds:** svg, png, webp, gif, apng, avif and jpg. Animated gif, webp, apng and svg play by themselves.
- **Size:** he is as tall as everything that is not clear in `idle`, so empty space around him does not matter. About 500 pixels tall is sharp on every screen.
- **Same canvas:** pictures with the same width and height as `idle` keep their place, so he does not jump between states. Other pictures stand on their lowest point.
- **Movement:** the app moves every picture: he breathes, walks, jumps and leans toward the pointer. Clicks beside him, also on clear parts of the picture, go to the window behind.

## model.json

Every setting is optional.

| Setting | Meaning | Default |
| --- | --- | --- |
| `title` | His name, also the name of the app | The folder name |
| `author` | Who made the pictures, and what others may do with them | |
| `size` | How tall he is. 1 is the normal height | `1` |
| `walks` | Where he looks in `walk` and `carry`: `"right"` or `"left"` | `"right"` |
| `head` | The share of his height that is head, for petting | `0.45` |
| `moves` | `false` stops the movement that the app adds | `true` |
| `pixelated` | `true` keeps pixel art sharp | `false` |
| `pictures` | More about single pictures, by state or act | |
| `says` | Lines that he says in a state or an act: `{ "work.piano": ["..."] }` | |
| `id` | The identity of the app on a computer. Keep it once you share the app | `io.github.desk-pet.<folder>` |

In `pictures`, a state is a file name, or `{ "file", "frames", "fps", "size", "moves" }`. `frames` is for a strip of pictures side by side. One file can serve several states:

```json
{
  "title": "Miso",
  "pictures": {
    "walk": { "file": "walk.png", "frames": 6, "fps": 12 },
    "search": "work.png",
    "sleep": { "size": 0.8 }
  }
}
```

A mistake stops the start with a message that says what is possible.

## The models here

| Folder | Made of | Use |
| --- | --- | --- |
| `oat` | 7 pictures | The example. Its own design, not Nudaeng |
| `nudaeng` | Code | An unofficial redraw of a character by namjag. Please do not reuse or sell it |
| `cocoa` | Nudaeng with four other parts | The same applies |

## Drawn by code

Nudaeng has no pictures. His parts are drawn by code, so his arms, ears and eyes move on their own. A model can take his body with other parts:

```json
{ "title": "Cocoa", "from": "nudaeng", "parts": { "fur": "cocoa", "ears": "pointed" } }
```

`nudaeng/model.mjs` lists the parts, and `nudaeng/parts.mjs` and `nudaeng/props.mjs` draw their variants. `nudaeng/acts.mjs` has his acts and costumes. A name that does not exist stops the start and lists the ones that do.

For a completely different body, name your own file in `model.json`, `"code": "model.mjs"`. It exports `make(settings)`, which returns:

| Key | Meaning |
| --- | --- |
| `title` | His name |
| `draw(state, t, hand)` | One moment, `t` seconds into the loop, as `{ move, picture }`: a transform and SVG code. `hand` says what the visitor does: `look`, `tilt`, `lean`, `stretch`, `out` (how far he leans out from an edge) and more |
| `seconds(state)` | How long the loop of a state is |
| `body` | Points in the drawing: `neck`, `feet`, `middle`, `tall`, `face`, `mouth`, and `touch` with the boxes for head and body |
| `edges` | For each edge: `line`, where the edge lies in the drawing, and `mouth(out)`, where his speech bubble points. If you like, `hide`: how far he goes when he hides |
| `shadow` | For `standing` and any state or act: `[x, radius]`, or `null` for none |
| `speed`, `crown`, `above`, `eating`, `swats` | Walking speed, the middle of his head, extra room for the bubble by state or act (`up` or `[across, up]`), seconds to eat, and whether he swings at the pointer in `error` |

These keys are optional:

| Key | Meaning |
| --- | --- |
| `acts` | For each state, the ways to show it with his lines: `{ work: { work: [], 'work.piano': ['...'] } }`. `draw` gets the name of the act |
| `looks` | The same for what he wears at an edge, by what Claude does. `draw` gets the name in `hand.wear` |
| `high` | The names in `looks` that have no room at the top edge |
| `posters` | The best moment of an act for the board, in seconds |

`hand.flip` says that he looks to the left. Words in a drawing need it, or they are mirrored.

All numbers use the same units: he is about 480 tall and his feet are at y = 531. `../pictures.mjs` is the shortest example.
