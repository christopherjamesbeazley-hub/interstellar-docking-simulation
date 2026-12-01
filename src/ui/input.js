// Keyboard -> thruster command frame. Keys are digital; "fine" mode scales authority to 20 %.

import { normCode } from './settings.js';
import { neutralInput } from '../sim/simulation.js';

export class Input {
  constructor(settings) {
    this.settings = settings;
    this.down = new Set();
    this.damp = true; this.fine = false;
    this.enabled = false;
    this.onAction = () => {};
    this.capture = null; // rebinding callback
    addEventListener('keydown', (e) => {
      const code = normCode(e.code);
      if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(code); return; }
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && code !== 'Escape') return;
      const act = this.actionsFor(code);
      if (!act.length) return;
      if (this.enabled || act.includes('pause')) e.preventDefault(); // keeps Ctrl+S, Ctrl+D, Space-scroll etc. from firing
      if (e.repeat) return;
      this.down.add(code);
      for (const a of act) this.onAction(a);
    });
    addEventListener('keyup', (e) => { this.down.delete(normCode(e.code)); });
    addEventListener('blur', () => this.down.clear());
  }
  actionsFor(code) { const b = this.settings.bindings, out = []; for (const k in b) if (b[k][0] === code || b[k][1] === code) out.push(k); return out; }
  held(action) { const b = this.settings.bindings[action]; return (b[0] && this.down.has(b[0])) || (b[1] && this.down.has(b[1])) ? 1 : 0; }
  frame() {
    const i = neutralInput();
    if (!this.enabled) return i;
    const k = this.fine ? 0.2 : 1, inv = this.settings.invertPitch ? -1 : 1;
    i.tx = (this.held('right') - this.held('left')) * k;
    i.ty = (this.held('up') - this.held('down')) * k;
    i.tz = (this.held('forward') - this.held('backward')) * k;
    i.rx = (this.held('pitchUp') - this.held('pitchDown')) * k * inv;
    i.ry = (this.held('yawLeft') - this.held('yawRight')) * k;
    i.rz = (this.held('rollLeft') - this.held('rollRight')) * k;
    i.damp = this.damp;
    i.lock = !!this.held('lock');
    return i;
  }
}
