/* Heimat in the browser, without a Move: this script runs the instrument in
 * an audio worklet and stands in for the Move's remote connection, so the
 * editor below works unchanged. It adds what the Move's hardware gave: a
 * start button (browsers only make sound after a tap), thirty-two pads, a
 * way to load a sound, the microphone, and a place for settings, patches and
 * reels (this browser's storage). Saved reels come to the person as WAV files.
 *
 * Built into docs/play/index.html by scripts/gen_standalone.py, with the
 * engine (build/wasm/heimat.wasm, from src/dsp/heimat.c) and the worklet
 * (src/wasm/engine.js + processor.js). MIT License, part of Heimat. */
(function () {
  "use strict";
  window.HEIMAT_STANDALONE = true;
  const PREFIX = "overtake_dsp:";
  const listeners = [];
  let node = null, ctx = null, started = false, micStream = null, micSrc = null;
  let lastState = null;

  /* ---------------------------------------------------- the remote, here */
  window.schwungRemote = {
    setParam(key, val) {
      const k = String(key).indexOf(PREFIX) === 0 ? String(key).slice(PREFIX.length) : String(key);
      send({ t: "set", k, v: String(val) });
    },
    onParamChange(cb) { listeners.push(cb); },
    resubscribe() {},
  };
  const queue = [];
  function send(m, transfer) {
    if (node) node.port.postMessage(m, transfer || []);
    else if (m.t !== "midi") queue.push(m);
  }
  function deliver(stateJson, routes) {
    let s;
    try { s = JSON.parse(stateJson); } catch (e) { return; }
    lastState = s;
    const out = {};
    for (const k in s) {                        /* as schwung-manager explodes a "state" snapshot */
      const v = s[k];
      if (typeof v === "string") out[PREFIX + k] = v;
      else if (typeof v === "number") out[PREFIX + k] = String(v);
      else if (typeof v === "boolean") out[PREFIX + k] = v ? "1" : "0";
    }
    if (routes !== null && routes !== undefined) out[PREFIX + "mod_routes"] = routes;
    for (const cb of listeners) { try { cb(out); } catch (e) { console.error(e); } }
    padsFollow(s);
  }

  /* ---------------------------------------------------- storage */
  const DB = { db: null };
  function dbOpen() {
    return new Promise((res) => {
      try {
        const rq = indexedDB.open("heimat", 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore("files");
        rq.onsuccess = () => { DB.db = rq.result; res(true); };
        rq.onerror = () => res(false);
      } catch (e) { res(false); }
    });
  }
  function dbPut(key, val) {
    try { if (DB.db) DB.db.transaction("files", "readwrite").objectStore("files").put(val, key); } catch (e) { /* memory only */ }
  }
  function dbDel(key) {
    try { if (DB.db) DB.db.transaction("files", "readwrite").objectStore("files").delete(key); } catch (e) { /* ignore */ }
  }
  function dbAll() {
    return new Promise((res) => {
      if (!DB.db) { res([]); return; }
      try {
        const out = [], rq = DB.db.transaction("files").objectStore("files").openCursor();
        rq.onsuccess = () => { const c = rq.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); };
        rq.onerror = () => res(out);
      } catch (e) { res([]); }
    });
  }
  /* reels: the last two loaded or saved, so the session comes back */
  function keepReel(path, bytes) {
    dbPut(path, { reel: 1, t: Date.now(), bytes });
    dbAll().then((all) => {
      const reels = all.filter(([, v]) => v && v.reel).sort((a, b) => b[1].t - a[1].t);
      reels.slice(2).forEach(([k]) => dbDel(k));
    });
  }

  /* ---------------------------------------------------- files from the engine */
  function fileFromEngine(path, bytes) {
    if (path.indexOf("/data/") === 0) { dbPut(path, { bytes }); return; }
    if (path.indexOf("/saved/") === 0) {
      keepReel(path, bytes);
      offerFile(path.slice(path.lastIndexOf("/") + 1), bytes, "audio/wav");
    }
  }

  /* ---------------------------------------------------- start */
  function b64ToBytes(b64) {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function start() {
    if (started) return;
    started = true;
    const btn = document.getElementById("sStart");
    btn.disabled = true; btn.textContent = "Starting";
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC({ latencyHint: "interactive" });
      setSession("playback");
      ctx.resume();
      const ok = await dbOpen();
      const stored = ok ? await dbAll() : [];
      const files = [];
      let statePath = "";
      for (const [k, v] of stored) {
        if (!v || !v.bytes) continue;
        if (k.indexOf("/data/") === 0) {
          files.push({ path: k, bytes: v.bytes.buffer ? v.bytes.buffer.slice(0) : v.bytes });
          if (k === "/data/state.json") { try { statePath = JSON.parse(new TextDecoder().decode(v.bytes)).sample_path || ""; } catch (e) { /* none */ } }
        }
      }
      const reel = stored.find(([k, v]) => v && v.reel && k === statePath);
      if (reel) files.push({ path: reel[0], bytes: reel[1].bytes.buffer ? reel[1].bytes.buffer.slice(0) : reel[1].bytes });
      const code = document.getElementById("heimat-worklet").textContent;
      try { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "application/javascript" }))); }
      catch (e) {                                /* some pages refuse blob: scripts; a data: URL is the other way in */
        await ctx.audioWorklet.addModule("data:application/javascript;base64," + btoa(unescape(encodeURIComponent(code))));
      }
      const wasm = b64ToBytes(document.getElementById("heimat-wasm").textContent.trim());
      node = new AudioWorkletNode(ctx, "heimat", {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit",
        processorOptions: { wasm: wasm.buffer, files, defaults: "" },
      });
      node.port.onmessage = (ev) => {
        const m = ev.data;
        if (m.t === "state") { deliver(m.s, m.r); loadNow(m.l); }
        else if (m.t === "file") fileFromEngine(m.path, new Uint8Array(m.bytes));
        else if (m.t === "error") say("Not enough memory for that sound");
        else if (m.t === "got" && pending[m.id]) { pending[m.id](m.v); delete pending[m.id]; }
      };
      node.onprocessorerror = () => say("The audio engine stopped: reload the page");
      node.connect(ctx.destination);
      while (queue.length) node.port.postMessage(queue.shift());
      document.getElementById("sStart").closest(".sgate").hidden = true;
      document.body.classList.add("splaying");
      if (!reel && !statePath) say("Load a sound, or record one with the microphone");
      document.addEventListener("visibilitychange", () => { if (!document.hidden && ctx.state !== "running") ctx.resume(); });
    } catch (e) {
      console.error(e);
      started = false;
      btn.disabled = false; btn.textContent = "Start";
      document.getElementById("sGateMsg").textContent = "This browser could not start the audio engine (" + (e && e.message ? e.message : e) + "). Heimat needs a recent Safari, Chrome or Firefox.";
    }
  }
  const pending = {};
  let reqId = 0;
  function ask(k) { return new Promise((res) => { const id = ++reqId; pending[id] = res; send({ t: "get", id, k }); }); }
  function setSession(type) {
    try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { /* older Safari */ }
  }
  function loadNow(l) {
    const el = document.getElementById("sLoad");
    if (!el || !l) return;
    const v = String(l).split(" ");
    el.textContent = "DSP " + Math.round(+v[0] * 100) + "%";
  }

  /* ---------------------------------------------------- loading a sound */
  async function loadFile(file) {
    if (!file) return;
    say("Loading " + file.name);
    const buf = new Uint8Array(await file.arrayBuffer());
    const isWav = buf.length > 12 && String.fromCharCode(...buf.subarray(0, 4)) === "RIFF" && String.fromCharCode(...buf.subarray(8, 12)) === "WAVE";
    let bytes = buf, name = file.name.replace(/[^A-Za-z0-9._ -]/g, "_");
    if (!isWav) {
      try {
        const audio = await ctx.decodeAudioData(buf.buffer.slice(0));
        bytes = encodeWav(audio);
        name = name.replace(/\.[^.]*$/, "") + ".wav";
      } catch (e) { say("This file cannot be read as sound"); return; }
    }
    const path = "/in/" + name;
    keepReel(path, bytes);
    const copy = bytes.slice();
    send({ t: "load", path, bytes: copy.buffer }, [copy.buffer]);
  }
  /* a decoded sound as a 32-bit float WAV, at most 2.9 minutes */
  function encodeWav(a) {
    const ch = Math.min(2, a.numberOfChannels), n = Math.min(a.length, Math.floor(a.sampleRate * 174));
    const data = n * ch * 4, b = new ArrayBuffer(44 + data), v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + data, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, ch, true); v.setUint32(24, a.sampleRate, true);
    v.setUint32(28, a.sampleRate * ch * 4, true); v.setUint16(32, ch * 4, true); v.setUint16(34, 32, true);
    w(36, "data"); v.setUint32(40, data, true);
    const chans = []; for (let c = 0; c < ch; c++) chans.push(a.getChannelData(c));
    const f = new Float32Array(b, 44, n * ch);
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) f[i * ch + c] = chans[c][i];
    return new Uint8Array(b);
  }

  /* ---------------------------------------------------- the microphone */
  const IN_CLAUDE = !!(window.claude && window.claude.use);   /* published inside claude.ai: no microphone there */
  async function toggleMic() {
    const b = document.getElementById("sMic");
    if (IN_CLAUDE && !micStream) { say("No microphone inside claude.ai: open Heimat from its own site to record"); return; }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      if (micSrc) micSrc.disconnect();
      micStream = null; micSrc = null;
      setSession("playback");
      b.setAttribute("aria-pressed", "false");
      say("Input off");
      return;
    }
    try {
      setSession("play-and-record");
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      micSrc = ctx.createMediaStreamSource(micStream);
      micSrc.connect(node);
      b.setAttribute("aria-pressed", "true");
      say("Input on: use headphones, or the speaker feeds the microphone");
    } catch (e) {
      setSession("playback");
      micStream = null;
      say("The microphone is not allowed here");
    }
  }

  /* ---------------------------------------------------- handing files over */
  let offered = null;
  function offerFile(name, bytes, type) {
    offered = { name, bytes, type };
    const s = document.getElementById("sOffer");
    document.getElementById("sOfferName").textContent = name;
    s.hidden = false;
  }
  /* inside claude.ai the page saves through the host, which takes a zip but not a WAV */
  let dl = null;
  if (window.claude && window.claude.use) window.claude.use("downloads").then((d) => { dl = d; }).catch(() => {});
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function zipOne(name, data) {                 /* one file, stored as it is */
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) crc = CRC[(crc ^ data[i]) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const nm = new TextEncoder().encode(name), n = data.length;
    const lh = new DataView(new ArrayBuffer(30)), ch = new DataView(new ArrayBuffer(46)), end = new DataView(new ArrayBuffer(22));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint32(14, crc, true); lh.setUint32(18, n, true); lh.setUint32(22, n, true); lh.setUint16(26, nm.length, true);
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint32(16, crc, true); ch.setUint32(20, n, true); ch.setUint32(24, n, true); ch.setUint16(28, nm.length, true);
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + nm.length, true); end.setUint32(16, 30 + nm.length + n, true);
    const out = new Uint8Array(30 + nm.length + n + 46 + nm.length + 22);
    let o = 0;
    out.set(new Uint8Array(lh.buffer), o); o += 30; out.set(nm, o); o += nm.length; out.set(data, o); o += n;
    out.set(new Uint8Array(ch.buffer), o); o += 46; out.set(nm, o); o += nm.length; out.set(new Uint8Array(end.buffer), o);
    return out;
  }
  async function takeOffered() {
    if (!offered) return;
    if (dl) {
      const wav = /\.wav$/i.test(offered.name);
      try {
        await dl.save({ filename: wav ? offered.name.replace(/\.wav$/i, ".zip") : offered.name, data: wav ? zipOne(offered.name, offered.bytes) : offered.bytes });
        closeOffer();
      } catch (e) { if (!e || e.code !== "declined") say("Could not save the file here"); }
      return;
    }
    const file = new File([offered.bytes], offered.name, { type: offered.type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); closeOffer(); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = offered.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    closeOffer();
  }
  function closeOffer() { document.getElementById("sOffer").hidden = true; offered = null; }

  /* ---------------------------------------------------- patches out and in */
  async function exportPatches() {
    const all = await dbAll();
    const slots = {};
    for (const [k, v] of all) {
      const m = /^\/data\/patches\/(\d\d)\.json$/.exec(k);
      if (m && v && v.bytes) { try { slots[m[1]] = JSON.parse(new TextDecoder().decode(v.bytes)); } catch (e) { /* skip */ } }
    }
    if (!Object.keys(slots).length) { say("No patches saved yet"); return; }
    const text = JSON.stringify({ heimat_patches: 1, slots }, null, 1);
    offerFile("heimat-patches.json", new TextEncoder().encode(text), "application/json");
  }
  async function importPatches(file) {
    if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      const slots = j.heimat_patches ? j.slots : (j.patch ? { "01": j } : null);
      if (!slots) throw new Error("not patches");
      let n = 0;
      for (const k in slots) {
        const slot = Math.max(0, Math.min(16, parseInt(k, 10) || 0));
        const path = "/data/patches/" + String(slot).padStart(2, "0") + ".json";
        const bytes = new TextEncoder().encode(JSON.stringify(slots[k]));
        dbPut(path, { bytes });
        const c = bytes.slice();
        send({ t: "put", path, bytes: c.buffer }, [c.buffer]);
        n++;
      }
      send({ t: "set", k: "patch_rescan", v: "1" });
      say(n + (n === 1 ? " patch" : " patches") + " imported");
    } catch (e) { say("That file holds no Heimat patches"); }
  }

  /* ---------------------------------------------------- the pads */
  const SPLICE_COLORS = ["#ff3d9a", "#ff9a1f", "#d4ff3a", "#3affc8", "#57c7ff", "#b38cff"];
  const held = new Map();                       /* pointerId -> {i, note} */
  let P = null;
  function param(k, def) { return lastState && lastState[k] !== undefined ? +lastState[k] : def; }
  function padNote(i) {
    const pm = param("pad_mode", 0) | 0;
    const sel = param("v_sel", 0) | 0;
    if (pm === 1) return param("splice_base", 36) + Math.floor(sel / 32) * 32 + i;
    if (pm === 0) return (param("root_note", 60) | 0) + (Math.floor(i / 8) - 1) * 5 + (i % 8);
    return 36 + i;
  }
  function midi(a, b, c) { if (node) node.port.postMessage({ t: "midi", a, b, c }); }
  function buildPads() {
    const g = document.getElementById("sPads");
    for (let row = 3; row >= 0; row--) for (let col = 0; col < 8; col++) {
      const i = row * 8 + col, b = document.createElement("button");
      b.type = "button"; b.className = "spad"; b.dataset.i = i;
      b.setAttribute("aria-label", "Pad " + (i + 1));
      g.appendChild(b);
    }
    P = [...g.children].sort((a, b) => a.dataset.i - b.dataset.i);
    const down = (ev) => {
      const b = ev.target.closest(".spad");
      if (!b || !node) return;
      ev.preventDefault();
      try { b.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ }
      const i = +b.dataset.i, note = Math.max(0, Math.min(127, padNote(i)));
      held.set(ev.pointerId, { i, note });
      midi(0x90, note, 100);
      b.classList.add("on");
    };
    const up = (ev) => {
      const h = held.get(ev.pointerId);
      if (!h) return;
      held.delete(ev.pointerId);
      midi(0x80, h.note, 0);
      if (![...held.values()].some((x) => x.i === h.i)) P[h.i].classList.remove("on");
    };
    g.addEventListener("pointerdown", down);
    g.addEventListener("pointerup", up);
    g.addEventListener("pointercancel", up);
    g.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  let padKey = "";
  function padsFollow(s) {
    if (!P) return;
    const pm = s.pad_mode | 0, ns = s.v_ns | 0, sel = s.v_sel | 0, root = s.root_note | 0;
    const key = pm + ":" + ns + ":" + sel + ":" + root + ":" + (s.splice_base | 0);
    if (key === padKey) return;
    padKey = key;
    const bank = Math.floor(sel / 32);
    for (let i = 0; i < 32; i++) {
      let c = "";
      if (pm === 1) { const idx = bank * 32 + i; c = idx < ns ? (idx === sel ? "#efe6d2" : SPLICE_COLORS[idx % SPLICE_COLORS.length]) : ""; }
      else if (pm === 0) { const r = ((padNote(i) - root) % 12 + 12) % 12; c = r === 0 ? "#d4ff3a" : r === 7 ? "#57c7ff" : ""; }
      P[i].style.setProperty("--pc", c || "transparent");
      P[i].classList.toggle("lit", !!c);
    }
    document.getElementById("sMode").textContent = ["Pitch", "Splice", "Drone"][pm] || "";
  }

  /* ---------------------------------------------------- messages */
  let sayT = 0;
  function say(t) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = t; el.classList.add("on");
    clearTimeout(sayT); sayT = setTimeout(() => el.classList.remove("on"), 2600);
  }

  /* ---------------------------------------------------- wiring */
  function wire() {
    buildPads();
    document.getElementById("sStart").addEventListener("click", start);
    const fl = document.getElementById("sFile");
    document.getElementById("sOpen").addEventListener("click", () => fl.click());
    fl.addEventListener("change", () => { loadFile(fl.files[0]); fl.value = ""; });
    document.getElementById("sMic").addEventListener("click", toggleMic);
    document.getElementById("sOfferGo").addEventListener("click", takeOffered);
    document.getElementById("sOfferX").addEventListener("click", closeOffer);
    document.getElementById("sPatOut").addEventListener("click", exportPatches);
    const pi = document.getElementById("sPatFile");
    document.getElementById("sPatIn").addEventListener("click", () => pi.click());
    pi.addEventListener("change", () => { importPatches(pi.files[0]); pi.value = ""; });
    document.getElementById("sMore").addEventListener("click", () => {
      const m = document.getElementById("sMenu"); m.hidden = !m.hidden;
      document.getElementById("sMore").setAttribute("aria-expanded", m.hidden ? "false" : "true");
    });
    const fold = document.getElementById("sFold");
    fold.addEventListener("click", () => {
      const d = document.getElementById("sDeck"), f = d.classList.toggle("folded");
      fold.setAttribute("aria-expanded", f ? "false" : "true");
      fold.textContent = f ? "Pads" : "Hide";
    });
    const save = document.getElementById("bSave");
    if (save) save.title = "Save the reel as a WAV file";
    /* computers with MIDI (not Safari): any connected controller plays Heimat */
    if (navigator.requestMIDIAccess) {
      document.getElementById("sStart").addEventListener("click", () => {
        navigator.requestMIDIAccess().then((acc) => {
          const hook = (inp) => { inp.onmidimessage = (e) => { const d = e.data; if (d && d.length) midi(d[0], d[1] || 0, d[2] || 0); }; };
          acc.inputs.forEach(hook);
          acc.onstatechange = (e) => { if (e.port.type === "input" && e.port.state === "connected") hook(e.port); };
        }).catch(() => { /* no MIDI: the pads */ });
      }, { once: true });
    }
    window.heimatStandalone = { start, loadFile, get state() { return lastState; }, get running() { return !!node; }, padNote, importPatches, exportPatches };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();
