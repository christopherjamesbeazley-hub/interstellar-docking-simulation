// Persistent player settings and key bindings.

export const ACTIONS = [
  ['left', 'Translate left'], ['right', 'Translate right'],
  ['up', 'Translate up'], ['down', 'Translate down'],
  ['forward', 'Translate forward'], ['backward', 'Translate backward'],
  ['rollLeft', 'Roll left (counter-clockwise)'], ['rollRight', 'Roll right (clockwise)'],
  ['pitchUp', 'Pitch nose up'], ['pitchDown', 'Pitch nose down'],
  ['yawLeft', 'Yaw nose left'], ['yawRight', 'Yaw nose right'],
  ['lock', 'Engage hard lock'], ['damp', 'Toggle rate damping'],
  ['fine', 'Toggle fine control (20 %)'], ['camera', 'Next camera'],
  ['aids', 'Toggle docking aids'], ['pause', 'Pause / menu'],
];

// Required layout: WASD lateral, R/F vertical, Shift/Ctrl forward/back, Q/E roll.
// W/S and R/F both drive the vertical thrusters; arrows add pitch and yaw for full 6-DOF.
export const DEFAULT_BINDINGS = {
  left: ['KeyA', ''], right: ['KeyD', ''],
  up: ['KeyR', 'KeyW'], down: ['KeyF', 'KeyS'],
  forward: ['Shift', 'Space'], backward: ['Control', 'KeyC'],
  rollLeft: ['KeyQ', ''], rollRight: ['KeyE', ''],
  pitchUp: ['ArrowUp', 'Numpad8'], pitchDown: ['ArrowDown', 'Numpad2'],
  yawLeft: ['ArrowLeft', 'Numpad4'], yawRight: ['ArrowRight', 'Numpad6'],
  lock: ['KeyL', 'Enter'], damp: ['KeyT', ''], fine: ['KeyG', ''], camera: ['KeyV', ''],
  aids: ['KeyB', ''], pause: ['Escape', 'KeyP'],
};

const DEFAULTS = {
  tolScale: 1, autoHardLock: false, cw: false, startDamp: true, aids: true, cuts: true,
  invertPitch: false, invertMouseY: false, mouseSens: 1, shake: 1, volume: 0.5, quality: 'high',
};
const KEY = 'project-docking-settings-v1';

export function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { s = {}; }
  const out = { ...DEFAULTS, ...s };
  out.bindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
  if (s.bindings) for (const k in out.bindings) if (Array.isArray(s.bindings[k])) out.bindings[k] = [s.bindings[k][0] || '', s.bindings[k][1] || ''];
  return out;
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage unavailable: settings last for this session only */ } }

export function normCode(code) {
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Control';
  return code;
}
export function keyLabel(code) {
  if (!code) return '—';
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace('Arrow', '').replace('Control', 'Ctrl').replace('Numpad', 'Num ').replace('Escape', 'Esc')
    .replace(/^Left$/, '←').replace(/^Right$/, '→').replace(/^Up$/, '↑').replace(/^Down$/, '↓');
}
