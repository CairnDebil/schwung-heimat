/* Heimat in the browser: the audio worklet. It runs the engine
 * (engine.js, loaded before this file) one block of 128 frames at a time,
 * between blocks lets the worker do its jobs, and every 40 ms sends the
 * page what the editor shows. Files the instrument writes go to the page,
 * which keeps the settings and patches and hands saved reels to the person.
 * MIT License, part of Heimat. */
class HeimatProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    const now = () => (globalThis.performance && performance.now ? performance.now() : Date.now());
    this.e = new HeimatEngine(new WebAssembly.Module(o.wasm), sampleRate, (p) => this.fileWritten(p), now);
    for (const f of o.files || []) this.e.putFile(f.path, new Uint8Array(f.bytes));
    this.e.create(o.defaults || "");
    this.n = 0;
    this.every = Math.max(1, Math.round(sampleRate * 0.04 / 128));
    this.loading = null;
    this.port.onmessage = (ev) => this.message(ev.data);
  }
  fileWritten(path) {
    if (/\.tmp$/.test(path)) return;
    const bytes = this.e.getFile(path);
    if (!bytes) return;
    this.port.postMessage({ t: "file", path, bytes }, [bytes.buffer]);
    if (path.indexOf("/saved/") === 0) this.e.emptyFile(path);      /* the page has it; keep the name only */
  }
  message(m) {
    const e = this.e;
    switch (m.t) {
      case "set": e.set(m.k, m.v); break;
      case "midi": e.midi(m.a, m.b, m.c); break;
      case "load":                                                   /* a file to play: into memory, then load it */
        if (this.loading) e.delFile(this.loading);
        if (e.putFile(m.path, new Uint8Array(m.bytes))) { this.loading = m.path; e.set("sample_path", m.path); }
        else this.port.postMessage({ t: "error", what: "memory" });
        break;
      case "put": e.putFile(m.path, new Uint8Array(m.bytes)); break;
      case "get": this.port.postMessage({ t: "got", id: m.id, v: e.get(m.k) }); break;
    }
  }
  process(inputs, outputs) {
    const e = this.e, out = outputs[0], frames = out[0] ? out[0].length : 128;
    const inp = inputs[0], buf = e.input(frames);
    if (inp && inp.length) {
      const l = inp[0], r = inp[1] || inp[0];
      for (let i = 0; i < frames; i++) {
        let a = l[i] * 32767, b = r[i] * 32767;
        buf[i * 2] = a > 32767 ? 32767 : a < -32768 ? -32768 : a;
        buf[i * 2 + 1] = b > 32767 ? 32767 : b < -32768 ? -32768 : b;
      }
    } else buf.fill(0);
    const o = e.render(frames);
    const L = out[0], R = out[1] || out[0];
    for (let i = 0; i < frames; i++) { L[i] = o[i * 2] / 32768; R[i] = o[i * 2 + 1] / 32768; }
    e.poll();
    if (this.loading && /state=[23]/.test(e.get("reel_info") || "")) { e.delFile(this.loading); this.loading = null; }
    if (++this.n >= this.every) {
      this.n = 0;
      this.port.postMessage({ t: "state", s: e.get("state"), r: e.get("mod_routes"), l: e.get("dsp_load") });
    }
    return true;
  }
}
registerProcessor("heimat", HeimatProcessor);
