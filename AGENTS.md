# AGENTS.md

## Cursor Cloud specific instructions

Drone Hunter is a **single-service, client-only** browser game: **Vite + Three.js** (vanilla ES
modules, no backend, no database). All state persists in `localStorage`. There is nothing to run
besides the Vite dev server.

### Commands (see `package.json` scripts)

- Dev server: `npm run dev` — serves at `http://localhost:5173/` (port/`open` set in `vite.config.js`).
- Production build: `npm run build`; preview a build with `npm run preview`.
- There is **no lint config and no test suite** in this repo — `npm run build` is the only automated
  check (it fully transforms every module, so a green build catches import/syntax errors).

`vite.config.js` sets `open: true`. In the headless cloud VM there is no default browser to open, so
Vite just logs a harmless message and keeps serving — ignore it and open the URL yourself.

### GUI / WebGL testing caveat (important, non-obvious)

The game renders with `THREE.WebGLRenderer`, so it needs a WebGL context. The cloud VM has **no GPU**,
so Chrome falls back to SwiftShader software rendering. Two gotchas:

1. Chrome 148 no longer auto-enables the software WebGL fallback for the interactive desktop browser
   used by computer-use. If WebGL fails with "A WebGL context could not be created", the launch
   wrappers `/usr/local/bin/chrome` and `/usr/local/bin/google-chrome` need the
   `--enable-unsafe-swiftshader` flag (alongside the existing `--use-gl=angle
   --use-angle=swiftshader-webgl`). These are system files reset on each fresh VM, so re-apply with:
   `sudo sed -i 's/--use-angle=swiftshader-webgl /&--enable-unsafe-swiftshader /' /usr/local/bin/chrome /usr/local/bin/google-chrome`
   then fully close and relaunch Chrome so the flag takes effect. (Headless `--headless=new` Chrome
   already permits the fallback and does not need this.)
2. Software WebGL renders this voxel scene at only **~0.6 FPS**. The game is fully functional but the
   3.2s launch countdown needs ~64 frames, so it takes **~100 seconds of real time** before the
   `racing` phase starts, and full-course play is impractical. To verify gameplay, either wait it out
   or drive the app programmatically via the Chrome DevTools Protocol (dispatch `KeyboardEvent`s with
   `code: 'KeyW'` on `window`, then poll the `#hud-time` / `#hud-speed` / `#hud-gates` HUD elements).
   Time advancing + speed rising while W is held is proof the flight loop works.

### Game flow (for driving a test)

`menu → briefing → countdown → racing → finished`. UI: click **Start Mission** (`[data-go="briefing"]`)
→ **Begin Countdown** (`#btn-launch`). Controls are keyboard-only on `window`: W/S forward-back,
A/D turn, Space climb, Shift descend, Esc abort. The `game` instance in `src/main.js` is
module-scoped (not on `window`), so drive it through the DOM/keyboard rather than a global.
