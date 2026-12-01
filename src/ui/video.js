// Video export: composites the WebGL frame and a telemetry strip onto a 2D canvas and records
// it with MediaRecorder. Feature-detected; where unavailable the replay viewer explains how to
// capture the (deterministic) replay with a screen recorder instead.

export class VideoExporter {
  constructor() {
    this.rec = null; this.chunks = [];
    this.mime = '';
    if (typeof MediaRecorder !== 'undefined' && HTMLCanvasElement.prototype.captureStream) {
      for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']) if (MediaRecorder.isTypeSupported(m)) { this.mime = m; break; }
    }
  }
  get supported() { return !!this.mime; }
  get active() { return !!this.rec; }
  start(src) {
    const c = (this.canvas = document.createElement('canvas'));
    const scale = Math.min(1, 1280 / src.width);
    c.width = Math.round((src.width * scale) / 2) * 2; c.height = Math.round((src.height * scale) / 2) * 2;
    this.g = c.getContext('2d');
    this.chunks = [];
    this.rec = new MediaRecorder(c.captureStream(30), { mimeType: this.mime, videoBitsPerSecond: 8e6 });
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(500);
  }
  /** Call right after the WebGL render, inside the same animation frame. */
  frame(src, lines) {
    if (!this.rec) return;
    const g = this.g, w = this.canvas.width, h = this.canvas.height;
    g.drawImage(src, 0, 0, w, h);
    const fs = Math.max(12, Math.round(h / 42));
    g.font = `600 ${fs}px Consolas, monospace`; g.textBaseline = 'top';
    g.fillStyle = 'rgba(4,8,14,0.6)'; g.fillRect(0, 0, w, fs * 1.9);
    g.fillStyle = '#7fe3ff'; g.fillText(lines[0], fs * 0.6, fs * 0.45);
    if (lines[1]) { g.fillStyle = 'rgba(4,8,14,0.6)'; g.fillRect(0, h - fs * 1.9, w, fs * 1.9); g.fillStyle = '#dfeaf2'; g.fillText(lines[1], fs * 0.6, h - fs * 1.45); }
  }
  stop(name) {
    return new Promise((res) => {
      if (!this.rec) return res(false);
      const rec = this.rec; this.rec = null;
      rec.onstop = () => {
        const ext = this.mime.includes('mp4') ? 'mp4' : 'webm';
        download(new Blob(this.chunks, { type: this.mime.split(';')[0] }), `${name}.${ext}`);
        res(true);
      };
      rec.stop();
    });
  }
}

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
