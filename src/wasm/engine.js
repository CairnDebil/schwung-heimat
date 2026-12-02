/* Heimat in the browser: the engine, as the audio worklet (and the tests)
 * use it. The WebAssembly module is src/dsp/heimat.c built by
 * scripts/build_wasm.sh: the same instrument the Move runs.
 * MIT License, part of Heimat. */
(function (G) {
  "use strict";
  /* UTF-8 by hand: an AudioWorkletGlobalScope may have no TextEncoder */
  const enc = {
    encode(s) {
      const out = [];
      for (let i = 0; i < s.length; i++) {
        let c = s.codePointAt(i);
        if (c > 0xffff) i++;
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      }
      return Uint8Array.from(out);
    },
  };
  const dec = {
    decode(b) {
      const parts = [];
      let cps = [], i = 0;
      while (i < b.length) {
        let c = b[i++];
        if (c >= 0xf0) c = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
        else if (c >= 0xe0) c = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
        else if (c >= 0xc0) c = ((c & 31) << 6) | (b[i++] & 63);
        cps.push(c);
        if (cps.length === 4096) { parts.push(String.fromCodePoint.apply(null, cps)); cps = []; }
      }
      parts.push(String.fromCodePoint.apply(null, cps));
      return parts.join("");
    },
  };

  class HeimatEngine {
    /* module: a WebAssembly.Module; onFile(path): told of every file the
     * instrument writes (settings, patches, saved reels) */
    constructor(module, sampleRate, onFile, nowMs) {
      this.onFile = onFile || (() => {});
      const self = this;
      const inst = new WebAssembly.Instance(module, {
        env: {
          js_now_ms: nowMs || (() => Date.now()),
          js_file_written: (p, n) => { const path = self.str(p, n); self.written.push(path); },
        },
      });
      this.x = inst.exports;
      this.written = [];
      this.io = this.x.hm_io();
      this.inPtr = this.x.hm_in();
      this.outPtr = this.x.hm_out();
      this.h = 0;
      this.sr = sampleRate;
    }
    get mem() { return this.x.memory.buffer; }
    str(p, n) { return dec.decode(new Uint8Array(this.mem, p, n)); }
    putStr(ptr, s, max) {
      const b = enc.encode(s);
      const n = Math.min(b.length, max - 1);
      const m = new Uint8Array(this.mem, ptr, n + 1);
      m.set(b.subarray(0, n)); m[n] = 0;
      return n + 1;
    }
    /* "defaults" as JSON (sample_path to load first), before anything else */
    create(defaultsJson) {
      this.putStr(this.io, defaultsJson || "", 65536);
      this.h = this.x.hm_create(this.sr);
      this.flush();
      return this.h;
    }
    set(key, val) {
      const n = this.putStr(this.io, String(key), 256);
      this.putStr(this.io + n, String(val), 65536 - n);
      this.x.hm_set(this.h);
      this.flush();
    }
    get(key) {
      this.putStr(this.io, String(key), 256);
      const n = this.x.hm_get(this.h);
      return n < 0 ? null : this.str(this.io, Math.min(n, 65535));
    }
    midi(a, b, c) { this.x.hm_midi(this.h, a | 0, b | 0, c | 0, 3); }
    /* the input of the next block: interleaved 16-bit stereo */
    input(frames) { return new Int16Array(this.mem, this.inPtr, frames * 2); }
    render(frames) {
      this.x.hm_render(this.h, frames);
      return new Int16Array(this.mem, this.outPtr, frames * 2);
    }
    poll() { const r = this.x.hm_poll(this.h); this.flush(); return r; }
    flush() {
      while (this.written.length) this.onFile(this.written.shift());
    }
    cstr(s) {                                   /* a path in the engine's memory, for the file calls */
      const b = enc.encode(s);
      const p = this.x.hm_malloc(b.length + 1);
      new Uint8Array(this.mem, p, b.length + 1).set([...b, 0]);
      return p;
    }
    putFile(path, bytes) {
      const p = this.cstr(path);
      const d = this.x.hm_vfs_put(p, bytes.length);
      this.x.hm_free(p);
      if (!d) return false;
      new Uint8Array(this.mem, d, bytes.length).set(bytes);
      return true;
    }
    getFile(path) {
      const p = this.cstr(path), sz = this.x.hm_malloc(4);
      const d = this.x.hm_vfs_get(p, sz);
      const n = new Uint32Array(this.mem, sz, 1)[0];
      this.x.hm_free(p); this.x.hm_free(sz);
      return d ? new Uint8Array(this.mem, d, n).slice() : null;
    }
    emptyFile(path) { const p = this.cstr(path); this.x.hm_vfs_empty(p); this.x.hm_free(p); }
    delFile(path) { const p = this.cstr(path); this.x.hm_vfs_del(p); this.x.hm_free(p); }
  }
  G.HeimatEngine = HeimatEngine;
})(typeof globalThis !== "undefined" ? globalThis : this);
