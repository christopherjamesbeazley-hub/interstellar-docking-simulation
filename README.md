# PROJECT: DOCKING

A playable spacecraft docking simulator in the browser. You fly the tender *Petrel* to *Calder Station*, which is damaged and spinning about its docking axis. Approach, null your drift, match the spin, align the rings, soft-capture, then drive the hard-lock hooks.

Ship, station, planet and sounds are original and generated in code. No film assets, models or music are used.

## Run it

**Double-click `index.html`.** It opens in your browser and runs from disk: no install, no server, no internet connection.

Use a current Chrome or Edge on a computer with a keyboard and mouse. Firefox should work but has not been tested.

If your browser refuses to run pages from disk, serve the folder instead (needs Node.js):

```
npm run serve        then open http://localhost:8080
```

## How to fly

| Keys | Action |
|---|---|
| A / D | Translate left / right |
| W / S, or R / F | Translate up / down |
| Shift / Ctrl (or Space / C) | Translate forward / backward |
| Q / E | Roll left / right |
| Arrow keys | Pitch and yaw |
| L or Enter | Engage hard lock (after soft capture) |
| T | Rate damping on/off (pitch and yaw only) |
| G | Fine control (20 % thrust) |
| V, or 1 to 5 | Change camera |
| B | Docking aids on/off |
| Esc or P | Pause |
| Mouse drag / wheel / double-click | Look or orbit / zoom / recentre |

W/S and R/F both drive the vertical thrusters: the brief asks for WASD lateral and R/F vertical, and the arrows were added for pitch and yaw. Every key can be changed under **Controls**.

Thrusters are fixed to the ship. Once you are rolling with the station, "left" sweeps around with you. That is the hard part, and it is real.

The centre display is your main instrument:

- **Ring with cross-ticks**: where the port is relative to your nose. Fly toward it. The line growing out of it is your drift over the next 10 s: make it vanish.
- **Amber X**: where your nose needs to point. Centre it with the arrow keys.
- **Triangles on the outer ring**: the station's three roll index marks. Match the spin (the arc at the top shrinks to nothing), then walk the triangles onto the yellow ticks.
- **Tape on the left**: closing rate. The green band is the capture limit.

Capture happens only if, at the moment the probe reaches the latches, every item in the **Docking readiness** panel is green.

A first flight: choose TRAINING (nothing spins), leave rate damping on, and keep the closing rate under 0.3 m/s for the last few metres.

Two cautions about Ctrl: the browser keeps some Ctrl shortcuts for itself, and Ctrl+W closes the tab. The page asks before closing mid-flight, C works as a second "backward" key, and in Chrome or Edge the Fullscreen button hands those shortcuts to the game. On Windows, tapping Shift five times triggers the Sticky Keys prompt; dismiss it once, or use Space.

## Replays and video

Every attempt is recorded. From the result screen choose **Watch replay** to see it from any camera, change speed, and scrub. **Save replay file** writes a small JSON file that **Load replay file** on the menu reads back.

In the replay viewer, **Record video** captures the replay to a WebM file in your Downloads folder. If your browser cannot do that, the viewer says so; because a replay is re-simulated identically every time, you can record it with any screen recorder (Windows: Win+Alt+R).

## Verification scenarios

**Verification scenarios** on the menu lists the five required test cases. Each is flown by a guidance script through the same thruster inputs you have; four have one deliberate fault. `docs/TEST_REPORT.md` has the results.

## What is in this folder

```
index.html, styles.css   the page
dist/docking.js          the built application (Three.js bundled in)
src/sim/                 physics: no rendering code, runs under Node as well
  config.js              masses, thrust, tolerances
  simulation.js          rigid-body dynamics, contact logic, capture mechanism, telemetry
  geometry.js            station collision shapes
  autopilot.js           guidance script for the scenarios
  scenarios.js           missions and test scenarios
  replay.js              recorder, playback, verification
  results.js             outcome explanations
src/render/              Three.js scene, models, cameras
src/ui/                  HUD, input, settings, audio, video export
src/main.js              game loop and screens
tests/run-tests.mjs      headless test suite; writes docs/TEST_REPORT.md
docs/PHYSICS.md          the physics model and where it departs from real orbital mechanics
docs/TEST_REPORT.md      test results
docs/LIMITATIONS.md      what is missing or simplified
```

## Rebuilding and testing (optional, needs Node.js 18+)

```
npm install
npm test          runs the suite and rewrites docs/TEST_REPORT.md
npm run build     rebuilds dist/docking.js from src/
```

Three.js (MIT licence) is the only runtime dependency. esbuild is used to bundle.
