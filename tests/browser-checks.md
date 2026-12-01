## Browser checks

Run against the built application (`index.html` + `dist/docking.js`, opened from disk) in Google Chrome for Testing 153, headless, driven by Playwright with real keyboard and mouse events. WebGL ran on a software rasteriser, so these checks cover behaviour, not frame rate.

| Check | Result | Detail |
|---|---|---|
| Page loads and renders with no script errors | PASS | Menu, flight, replay and result screens inspected from screenshots |
| All five scenarios, run in the browser build | PASS | Same outcome codes as the headless suite |
| In-browser replay of each scenario | PASS | Re-simulation ended in a state identical to the recording in all five |
| Every required key drives the right axis | PASS | A/D lateral, W/S and R/F vertical, Shift/Ctrl forward/back, Q/E roll, arrows pitch/yaw; commands return to zero on release |
| Fine-control and rate-damping toggles | PASS | Fine mode scales commands to 20 % |
| Camera cycling (V) and direct selection (1 to 5) | PASS | Cockpit, chase, fly-by, port cam, latch cam |
| Mouse drag changes the camera and not the simulation | PASS | |
| Pause freezes simulated time | PASS | 0 s elapsed over 1 s paused |
| Rebinding a key, and using the new key | PASS | Bound Z to translate-left in the controls panel, then flew with it |
| Settings persist | PASS | Written to localStorage |
| Crash, result screen, save replay file | PASS | Replay file downloaded and parsed |
| Replay viewer: camera change, speed, seek forwards and backwards | PASS | |
| Replay divergence detection | PASS | A replay whose state had been tampered with mid-flight was flagged as diverging |
| Video export | PASS | MediaRecorder produced a valid 1280x720 VP9 WebM |
| Load a replay file from disk | PASS | |

### Not verified

- Frame rate and appearance on a real GPU. Nothing in the scene is heavy, but it has not been measured.
- Sound. The headless browser has no audio output, so the synthesised effects were not heard.
- Firefox and Safari. Only Chromium was run.
- The Fullscreen button's keyboard capture (Chromium Keyboard Lock), which needs a real window.
- A human flying it. The "Playability" checks above show the missions are completable with keyboard-style on/off inputs, which is not the same as a person finding the controls comfortable.
