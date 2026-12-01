# Physics model

The simulation is a simplified but self-consistent rigid-body model. It lives in `src/sim/` and has no rendering code in it; the browser and the test suite run the same class.

## Frames and state

- **World frame**: inertial, origin at the station's centre of mass. +Z is the station's spin axis and docking axis (the port faces +Z). +Y points away from the planet.
- **Station**: a prescribed rotator. It spins about +Z at a constant rate and is treated as infinitely massive, so nothing the ship does moves it. Because the port is on the spin axis, its centre does not move; only its roll angle changes.
- **Ship body frame**: +X right, +Y up, -Z forward. The docking probe is on the nose at z = -5 m.
- **Ship state**: position and velocity of the centre of mass (world), orientation quaternion, angular velocity (body), propellant mass.

## Dynamics

Fixed timestep of 1/120 s. No randomness.

**Translation.** Thrust is fixed to the body, so its direction rotates with the ship:

    a = R(q) * F_body / m          m = dry mass + propellant
    v += a dt ;  p += v dt         (semi-implicit Euler)

There is no drag term of any kind. A ship left alone moves in a straight line forever.

**Rotation.** Euler's equations in principal axes, integrated with RK4, followed by an exact rotation by the mean body rate:

    I w' = tau - w x (I w)         I = diag(62000, 62000, 15000) kg m^2

The `w x (I w)` term is why a ship that is rolling fast responds to a pitch input by precessing sideways. There is no rotational damping; a rate persists until thrust removes it.

**Propellant.** Each thruster set burns `mdot = thrust / (Isp * g0)` with Isp = 220 s. Translation uses 1250 N per axis. Rotation uses couples of 5000 N m (pitch, yaw) and 2500 N m (roll); their propellant cost is computed from the lever arms (4.0 m and 1.8 m). When the tanks are empty the thrusters stop.

**Rate damping (optional assist, key T).** The flight computer fires the pitch and yaw thrusters to null transverse body rates when you are not commanding those axes. It is thrust, it costs propellant, and it never touches roll. It is the only "damping" in free flight.

## Vehicle numbers

| | |
|---|---|
| Dry mass / propellant | 8200 kg / 200 kg |
| Translational acceleration | about 0.15 m/s^2 (0.03 in fine mode) |
| Roll acceleration | 9.5 deg/s^2 |
| Pitch, yaw acceleration | 4.6 deg/s^2 |
| Total delta-v | about 52 m/s |

## Measured quantities

All are computed at the docking interfaces, not the centres of mass.

- **Distance**: probe tip to port centre. *Axial gap* is the component along the docking axis; *lateral offset* is the remainder.
- **Relative linear velocity**: velocity of the probe tip, `v + w x r_nose`, relative to the port centre. *Closing rate* is its axial part, *lateral rate* the rest.
- **Relative angular velocity**: ship angular velocity minus station angular velocity. Its component along the docking axis is the *spin-rate difference*; the remainder is the *pitch/yaw rate*.
- **Alignment error**: angle between the ship's docking axis and the port's.
- **Roll index error**: roll angle between the ship's index marks and the nearest of the station's. The interface has three guide petals, so a valid index recurs every 120 degrees.

## Docking

**Contact.** When the probe reaches the capture latches (axial gap 0.15 m, inside the 1.6 m ring footprint), the state is tested once against the capture envelope:

| Quantity | Limit (standard) |
|---|---|
| Closing rate | 0.30 m/s |
| Lateral rate | 0.12 m/s |
| Lateral offset | 0.20 m |
| Alignment error | 5 deg |
| Roll index error | 6 deg |
| Spin-rate difference | 1.5 deg/s |
| Pitch/yaw rate | 1.5 deg/s |

All seven must hold. If any fails, the attempt ends and the worst violation (measured as a multiple of its limit) is reported as the cause. The roll index is not tested when the spin rates disagree, because the index is then sweeping past and has no meaning. The Settings screen scales every limit by 0.6, 1 or 1.6.

**Stage 1, soft capture.** The probe latches. The capture mechanism is modelled as a critically damped spring acting on the relative pose in the station's rotating frame (natural frequency 2.2 rad/s laterally and in rotation, 1.3 rad/s axially) while the probe retracts and draws the rings together. The ring faces cannot interpenetrate. This is the one place real damping exists, and it is a mechanism, not the vacuum. Thrusters are inhibited.

**Stage 2, hard lock.** Once residual motion is below 4 mm, 4 mm/s, 0.2 deg and 0.1 deg/s the rings are seated and the hard-lock command is accepted (key L, or automatic if selected). Twelve hooks drive in six staggered pairs over 6 s. Only then is the result DOCKED.

## Collision

The ship's hull is a union of 12 spheres. The station is a set of signed-distance shapes in its rotating frame: hub cylinder, docking collar, habitat ring (a torus arc with 72 degrees torn away), three spokes and a broken stub, aft mast, two solar arrays. Five debris fragments drift in straight lines in the inertial frame. Each step the ship's spheres are transformed into the station frame and tested. Any hull contact ends the attempt. The reported impact speed accounts for the structure's own rotational velocity, so a spoke sweeping into a stationary ship is a collision.

Warnings: **collision** when clearance is under 2.5 m or time to impact is under 9 s (suppressed inside the docking corridor, where proximity is intended); **closure rate** when the stopping distance at full braking, with a 40 % margin, exceeds the remaining gap.

## Where this differs from real orbital mechanics

1. **No orbital dynamics by default.** The world frame is treated as inertial. Really, both vehicles are in orbit, and relative motion follows the Clohessy-Wiltshire equations: a ship "above" the station drifts backward, a forward burn raises the orbit. Over a few minutes inside 200 m the effect is millimetres per second, which is why it is off by default. **Settings > Orbital relative-motion terms** switches the CW terms on (radial +Y, along-track +Z, mean motion 0.00113 rad/s); the test suite checks that mode against the analytic solution.
2. **Even in CW mode the station's spin axis is held fixed in the orbital frame.** A free gyroscope would hold it fixed in inertial space, turning once per orbit relative to the local frame.
3. **The station is infinitely massive and spins perfectly.** No nutation, no wobble from the damage, no reaction to the docking impulse, no change in spin when the ship's mass joins it.
4. **Idealised thrusters.** Pure force and pure torque on demand: no thrust build-up or tail-off, no minimum impulse, no cross-coupling between translation and rotation, no plume impingement on the station. The visible plumes are chosen to match the commanded force and torque but do not feed back into the physics. Throttle levels other than 0, 20 % and 100 % (used by the guidance script) stand in for pulse-width modulation.
5. **Constant inertia.** Mass falls as propellant burns; the inertia tensor and centre of mass do not.
6. **Contact is a gate, not a contact simulation.** A real probe-and-drogue slides, bounces and can capture after a poor first touch. Here the first arrival at the latches decides it, and any hull contact ends the attempt regardless of speed.
7. **Capture dynamics are a kinematic spring model**, not a multi-body simulation of a real attenuation system.
8. **Tolerances are in the spirit of real docking standards but looser**, so the game is playable from a keyboard. Real limits on closing rate and angular rate are several times tighter.
9. **No environment.** No gravity gradient torque, atmospheric drag, solar pressure, lighting changes through the orbit, or sensor noise. Telemetry is exact.
10. **Debris** moves in straight lines and does not collide with the station.

## Determinism and replay

The input frame (six axes, two flags) is recorded each time it changes, stamped with the physics step and time. State snapshots are stored at 10 Hz. Replaying feeds the inputs to a fresh simulation, which reproduces the attempt exactly on the same JavaScript engine. Different engines may differ in the last bit of `sin`/`cos`, so a replay recorded in one browser and viewed in another can drift; the viewer re-simulates on load, compares against the stored snapshots, and tells you which case you are in.
