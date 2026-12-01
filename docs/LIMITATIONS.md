# Remaining limitations

## Simulation

- No orbital mechanics unless the Clohessy-Wiltshire option is switched on, and that option is a linearised model with the station's spin axis held fixed in the orbital frame. See `PHYSICS.md` for the full list of departures from reality.
- The station is an immovable, perfectly steady rotator. It does not wobble, and docking does not change its spin.
- Contact is decided at one instant. There is no bounce, no second try after a soft touch, and any hull contact ends the attempt however gentle.
- The ship's collision hull is 12 spheres, so it is slightly fatter than the drawn model in places. The station's docking collar is drawn 0.2 m slimmer than its collision cylinder for most of its length.
- Thrusters are ideal. The plumes you see are illustrative and do not push on the station.
- Capture tolerances are looser than real docking standards.
- The rate-damping assist covers pitch and yaw only. There is no attitude hold and no translation hold.

## Application

- Keyboard and mouse only. No touch controls or gamepad support, and the HUD is not laid out for phones.
- The browser keeps some Ctrl shortcuts. Ctrl+W cannot be blocked outside fullscreen; the page asks before closing and offers C as an alternative.
- One replay is held in memory (the last attempt). Save it to a file to keep it.
- Replays are exact only on the JavaScript engine that recorded them. Across browsers they can drift; the viewer detects and reports this.
- Video export depends on the browser's MediaRecorder. It records the 3D view with a telemetry strip, not the full HUD, at whatever frame rate the machine sustains. Format is WebM in Chromium and Firefox.
- The planet, lighting and effects are procedural and fairly simple. There is no orbital day/night cycle, and shadows only cover the area around the station.
- Sound is a small synthesised set (thruster hiss, alarms, latch thuds).
- If the machine cannot keep up with 120 physics steps per second, simulated time slows rather than skipping.
- The guidance script flies the verification scenarios only. It is not offered as an in-flight autopilot.

## Verification gaps

- Tested in headless Chromium with software rendering. Not run on a real GPU, in Firefox or Safari, or with audio.
- Not flown by a person. Completability with keyboard-style inputs is shown by a scripted "key pilot" in the test suite at 0, 6, 18 and 60 deg/s.
