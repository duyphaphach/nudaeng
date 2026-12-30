# Nudaeng

A small dog that lives on your desktop, on macOS, Windows and Linux. He shows what your running Claude Code sessions do, brings you Claude's questions, holds on to the edges of the screen, and reacts when you play with him.

**[Download him for macOS, Windows or Linux](../../releases/latest)** · [Answer Claude from him](#answer-claude-from-him) · [Make your own pet](#make-your-own-pet)

He does not do the same thing every time. Most states have more ways to show them, called acts, each with its own lines. He picks one at random when a state begins, and another one when it lasts long. At an edge of the screen he puts on a costume instead. These are all of them:

![Free time](out/nudaeng/board-free-time.webp)
![At work](out/nudaeng/board-at-work.webp)
![How it went](out/nudaeng/board-how-it-went.webp)
![Play with him](out/nudaeng/board-play-with-him.webp)
![At an edge of the screen](out/nudaeng/board-at-an-edge-of-the-screen.webp)

This is an unofficial fan project. The character Nudaeng (누댕이) belongs to namjag, who has no part in this repository. Please do not reuse or sell the drawings of him.

## Get Nudaeng

Download the newest version from [Releases](../../releases/latest):

| System | File | First start |
| --- | --- | --- |
| macOS 12 or later | `.dmg` | The app is not signed by Apple. Try to open it once, then go to System Settings > Privacy & Security and click **Open Anyway** |
| Windows 10 or 11 | `-setup.exe` | The app is not signed by Microsoft. Click **More info**, then **Run anyway** |
| Ubuntu 22.04, Debian 12 or later | `.deb` | Install it with `sudo apt install ./Nudaeng_*.deb`, then open Nudaeng from your apps |
| Fedora | `.rpm` | Install it with `sudo dnf install ./Nudaeng-*.rpm`, then open Nudaeng from your apps |
| Another Linux from 2024 or later | `.AppImage` | Put it in a folder of your own, make it executable with `chmod +x`, and open it |

Right-click him, or click his face in the menu bar or the taskbar corner, for his size, the edges, every state, and **Quit**. Choose a state again to see another act. He does not start by himself when you log in.

On Linux he needs an Intel or AMD computer (x86-64) and a desktop with a compositor, which GNOME, KDE and Xfce have. GNOME shows his face in the bar only with the AppIndicator extension, which Ubuntu has. Right-click him instead when it is missing. Without a graphics card, for example in a virtual machine, he needs half a processor core on Ubuntu 22.04 and Debian 12, and about a tenth on newer systems.

## His buttons

Rest the pointer on him, and three cookies show beside him:

| Button | What it does |
| --- | --- |
| Pencil | Opens a new chat with Claude in VS Code, in the window you used last |
| Arrow | Opens the chat that waits for you, or the one that finished last, so that you can reply. Its name shows when you point at the arrow |
| Down | He hides at the edge and says nothing. He looks out again when Claude needs you, or when you click him |

The first two need VS Code with the Claude extension. The first time, VS Code asks if the extension may open the link. You write the reply in the chat itself, because Claude Code does not treat text from another program as yours. The arrow is not there when all your chats run in a terminal or in the desktop app.

## How he knows what Claude does

He only reads the files that Claude Code itself keeps in its folder, `~/.claude` or `CLAUDE_CONFIG_DIR`. There is nothing to set up for this, and nothing leaves your computer.

| What | Where |
| --- | --- |
| Which sessions work, wait for you, or are idle, and their names | `sessions/<process>.json` |
| The last tool, helpers, errors, interruptions and compaction | `projects/<project>/<session>.jsonl` |

When you click the arrow, he also reads which windows VS Code has open, in `User/globalStorage/storage.json` in its settings folder, so that the chat opens in its own window.

He needs a recent Claude Code that writes a `status` for every session. These files are not an official interface, so a later version of Claude Code can change them. On Windows he does not see sessions that run inside WSL.

Two limits: "Low on cookies" never starts by itself, because nothing records how much of the plan is left. "Cleaning up" shows only after a conversation was compacted.

## Answer Claude from him

Right-click him and turn on **Answer Claude from here**. When Claude asks a question or needs a permission, he waits for a short pause in your work, but never more than about 4 seconds. Then he comes to the screen you work on and lands beside your pointer with a card. Click an answer, and he carries it back.

Most Linux desktops use Wayland now, which hides the pointer from every app while it is over another window. There he looks at the place where he saw it last, and lands there with the card. In a session with X11 he always finds you.

| On the card | What it does |
| --- | --- |
| An option, or your own words | Answers the question. He takes the keyboard only while you type in the field |
| **Allow once**, **Deny** | Answers a permission. The card shows every detail and the folder. A long command must be scrolled to its end first. "Always allow" stays in Claude Code |
| **Later** | He goes back and waits. Click him to see the card again |

Claude Code shows the same question as always, and the first answer counts. **Hunt for my answers** in the same menu stops the jumps: then he waves until you click him.

It works with Claude Code in VS Code, the desktop app and the terminal, on the same computer. It does not work with Claude Code on the web or over SSH, and it leaves scripts such as `claude -p` alone. Two things stay in Claude Code: a plan that needs your approval, and a question that Claude asks in plain text. For plain text he waves and says the question.

The menu adds one entry under `hooks.PermissionRequest` in the `settings.json` of Claude Code, and removes it again. If you move or delete him, turn it off first. The entry starts the app for a moment, and that copy talks to him on your own computer only. Both sides prove that they know a secret word that only your account can read, so other people on the same computer can neither see nor answer your questions. When he does not run, you answer in Claude Code as before.

## Make your own pet

You need pictures, not code. One picture is enough. Up to 28 states can have their own, and a state with several pictures shows one of them at random.

1. Fork or download this project, and run `npm install`. You need [Node](https://nodejs.org) 22, and [Rust](https://rustup.rs) for the desktop app. macOS also needs the Xcode command line tools, Windows the Visual Studio C++ build tools, and Linux [these packages](https://v2.tauri.app/start/prerequisites/#linux).
2. Put your pictures in a folder.
3. Ask your coding agent, for example Claude Code, in the project folder:

   > Make a new pet called Miso from the pictures in ~/Downloads/miso and start it.

   Or do the same yourself:

   ```sh
   npm run new -- Miso ~/Downloads/miso
   npm start
   ```

The app takes his name and his face as its icon. [models/README.md](models/README.md) has the list of states and every setting. `models/oat` is an example made of seven pictures.

**To share him:** `npm run build` makes the installer for the system you are on. Or let GitHub build both: turn on Actions in your fork, push your model, then push a tag such as `v1.0.0`. The downloads appear on the Releases page of your fork. Only the chosen model is in the app.

## Commands

| Command | What it does |
| --- | --- |
| `npm run new -- <Name> <folder>` | Makes a model from pictures and chooses it |
| `npm start` | Puts the chosen model on your desktop. He stays when you close the terminal |
| `npm run page` | Makes a page to play with him in a browser, and the board. No Rust needed |
| `npm run build` | Makes the app and the installer |
| `npm run dev` | Runs him while you work on the code. He stops with the command |
| `npm test` | Tests the behavior, every model, and what he makes of Claude's sessions |
| `npm run pictures` | Draws every state and act as a GIF, and the moving boards at the top of this page. With `-- --boards` it draws only the boards. Needs `rsvg-convert` (Homebrew package `librsvg`) and `ffmpeg` |

Add `-- --model=oat` to use another model for once. To change it for good, change the name in `pet.json`.

## Files

| File | What it does |
| --- | --- |
| `pet.json` | Which model the app shows |
| `models/` | The models, one folder each |
| `states.mjs` | The states with their names, and what stands in for a missing picture |
| `pictures.mjs` | Makes a moving pet from pictures |
| `play.mjs` | Behavior: which act he does, walking, dragging, petting, edges, reactions. The same for every model |
| `claude.mjs` | Turns Claude's sessions into a state and a line to say |
| `draw.mjs` | Tools for time, bending paths and outlines, for models drawn by code |
| `app/host.mjs`, `app/index.html` | The page inside the app: pointer, speech bubble, menu, and the hunt for your answers |
| `app/ask.mjs`, `app/card.mjs` | What a question from Claude means, where the card goes, and the card |
| `app/buttons.mjs` | The three buttons beside him |
| `app/src/main.rs` | The window, the pointer and the menu of the system |
| `app/src/claude.rs` | Reads Claude's sessions |
| `app/src/ask.rs`, `app/src/link.rs` | Carries questions and answers, and adds the entry to Claude's settings |
| `app/src/editor.rs` | Opens a chat in VS Code, in the right window |
| `app/src/system.rs` | What macOS, Windows and Linux do in different ways |
| `tools/` | The commands |
| `test/` | The tests, with two that play with him on a real desktop: `desktop.ps1` on Windows and `desktop.mjs` on Linux |

Only `app/src/` knows on which system he runs. Everything else is the same code on every system.
