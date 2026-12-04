/* Heimat in the browser: the player, Heimat's face on a phone.
 *
 * It is the Move's surface for a hand: the reel always in view (touching a
 * knob shows its name and value there, as the Move's screen does), five tabs
 * for the Track buttons (pressed again: the next page of the family), eight
 * knobs for the encoders (drag up or down; Shift for fine steps; a double tap
 * puts a control back to its start), the modifiers (Shift; LFO 1, LFO 2 and
 * the Envelope held to route them), the transport, and thirty-two pads.
 * The menu holds the sound, the patches and the full editor.
 *
 * The parameter table, the pages and the readings come from the Move's own
 * UI (src/ui.js, the parts marked @player-shared), copied in by
 * scripts/gen_standalone.py. The engine is reached through
 * window.heimatStandalone (src/web/standalone.js). MIT License, part of Heimat. */
(function () {
  "use strict";
  let P = {}, S = {};                          /* the parameters, and the few live readings fmtParam uses */
  /*@@PLAYER_SHARED@@*/

  const $ = (id) => document.getElementById(id);
  const H = () => window.heimatStandalone;
  const MODS = ["LFO 1", "LFO 2", "ENV"];
  const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const SPLICE_COLORS = ["#d4ff3a", "#57c7ff", "#ff9a1f", "#b38cff", "#ffe14a", "#3affc8", "#ff3d9a", "#ff5a4a"];
  const TABS = [
    { name: "PLAY", pages: [["PLAY", PAGES.play], ["MICRO", PAGES.setup[0]], ["MICRO 2", PAGES.setup[1]]] },
    { name: "REEL", pages: [["REEL", PAGES.reel], ["TRIM", ["@tin", "@tout", "@tzoom", null, null, null, null, null]], ["SETUP 1", PAGES.setup[7]], ["SETUP 2", PAGES.setup[8]]] },
    { name: "REC", pages: [["REC", PAGES.rec], ["LOOP", PAGES.loop]] },
    { name: "FX", pages: [["EQ", PAGES.setup[2]], ["HEADS", PAGES.setup[3]], ["HEADS 2", PAGES.setup[4]], ["REVERB", PAGES.setup[5]], ["REVERB 2", PAGES.setup[6]]] },
    { name: "MOD", pages: [["MOD 1", PAGES.mod[0]], ["MOD 2", PAGES.mod[1]]] },
  ];
  const ui = { tab: 0, sub: [0, 0, 0, 0, 0], shift: false, hold: -1, holdUsed: false, touch: -1, readUntil: 0, msg: null, undoHold: null, tempLatched: false,
    zoom: 0, sens: 0.6, divN: 8, slotMode: "save", confirm: "", page: "PLAY",
    trim: null };                                /* {sp, lo, hi, a, b, zoom, focus}: the TRIM page at work */
  /* the TRIM page's knobs */
  const TVIRT = { "@tin": { lab: "IN", name: "Trim start" }, "@tout": { lab: "OUT", name: "Trim end" }, "@tzoom": { lab: "ZOOM", name: "Trim zoom" } };
  const L = { fr: 0, sr: 44100, ns: 0, sel: 0, mk: [], gp: [], pkMax: null, pkMin: null, pk: "", run: 0, rec: 0, arm: 0, rpos: 0, bpm: 120, pat: new Set(), routes: [] };
  const localEdit = {};                         /* key -> time: the knob wins over the engine's echo for a moment */

  /* ---------------------------------------------------- the engine */
  function set(k, v) { H().set(k, v); }
  function setP(key, value) {
    const d = PD[key];
    if (!d) return;
    if (d.t === "e") value = Math.max(0, Math.min(d.opts.length - 1, Math.round(value)));
    else if (d.t === "i") value = Math.max(d.min, Math.min(d.max, Math.round(value)));
    else value = Math.max(d.min, Math.min(d.max, value));
    if (P[key] === value) return;
    P[key] = value;
    localEdit[key] = Date.now();
    if (ui.undoHold) ui.undoHold.used = true;
    set(key, d.t === "f" ? value.toFixed(4) : String(value));
  }
  function csv(v) { return String(v || "").split(",").filter((x) => x !== "").map(Number); }
  function onState(s, routes) {
    const now = Date.now();
    for (const k in PD) if (s[k] !== undefined && !(localEdit[k] && now - localEdit[k] < 700)) P[k] = +s[k];
    S.gms = s.v_gms;
    L.fr = +s.v_fr || 0; L.sr = +s.v_sr || 44100; L.ns = +s.v_ns || 0; L.sel = +s.v_sel || 0;
    L.mk = csv(s.v_mk); L.gp = csv(s.v_gp); L.run = +s.v_run || 0; L.rec = +s.v_rec || 0; L.arm = +s.v_arm || 0; L.rpos = +s.v_rpos || 0;
    L.bpm = +s.v_bpm || P.bpm || 120;
    L.pat = new Set(csv(s.v_pat));
    if (s.v_pk !== L.pk) { L.pk = s.v_pk || ""; parsePeaks(L.pk); }
    if (typeof routes === "string" && !(localEdit["@routes"] && now - localEdit["@routes"] < 700)) {
      L.routes = routes.split(",").filter(Boolean).map((r) => { const [k, sr, a, b] = r.split(":"); return { k, s: +sr, a: +a, b: b === undefined ? (+sr < 2 ? 1 : 0) : +b }; });
    }
    render();
  }
  function parsePeaks(s) {
    const n = Math.floor(s.length / 4);
    L.pkMax = new Float32Array(n); L.pkMin = new Float32Array(n);
    for (let i = 0; i < n; i++) { L.pkMax[i] = (parseInt(s.substr(i * 4, 2), 16) - 128) / 127; L.pkMin[i] = (parseInt(s.substr(i * 4 + 2, 2), 16) - 128) / 127; }
  }

  /* ---------------------------------------------------- pages and knobs */
  function pageKeys() { return TABS[ui.tab].pages[ui.sub[ui.tab]][1]; }
  function spliceRange(i) {
    const edges = [0].concat(L.mk).concat([L.fr]);
    i = Math.max(0, Math.min(edges.length - 2, i));
    return [edges[i], edges[i + 1]];
  }
  function vdef(key) { return TVIRT[key] || VIRT[key]; }
  function label(key) { return key[0] === "@" ? vdef(key).lab : PD[key].lab; }
  function longName(key) { return key[0] === "@" ? vdef(key).name : PD[key].name; }
  function fmtTime(f) { const s = f / (L.sr || 44100); return s < 10 ? s.toFixed(2) + "s" : s.toFixed(1) + "s"; }
  function valueText(key) {
    if (key === "@splice") return L.ns ? "S" + String(L.sel + 1).padStart(2, "0") : "--";
    if (key === "@start") return fmtTime(spliceRange(L.sel)[0]);
    if (key === "@end") return fmtTime(spliceRange(L.sel)[1]);
    if (key === "@zoom") return "x" + (1 << ui.zoom);
    if (key === "@sens") return Math.round(ui.sens * 100) + "%";
    if (key === "@divide") return String(ui.divN);
    if (key === "@tin") return ui.trim ? "-" + fmtTime(ui.trim.a - ui.trim.lo) : "--";
    if (key === "@tout") return ui.trim ? "-" + fmtTime(ui.trim.hi - ui.trim.b) : "--";
    if (key === "@tzoom") return ui.trim ? "x" + (1 << ui.trim.zoom) : "--";
    return fmtParam(key);
  }
  function normOf(key) {
    if (key === "@splice") return L.ns > 1 ? L.sel / (L.ns - 1) : 0;
    if (key === "@start") return L.fr ? spliceRange(L.sel)[0] / L.fr : 0;
    if (key === "@end") return L.fr ? spliceRange(L.sel)[1] / L.fr : 0;
    if (key === "@zoom") return ui.zoom / 7;
    if (key === "@sens") return ui.sens;
    if (key === "@divide") return (ui.divN - 1) / 31;
    if (key === "@tin") return ui.trim ? (ui.trim.a - ui.trim.lo) / Math.max(1, ui.trim.hi - ui.trim.lo) : 0;
    if (key === "@tout") return ui.trim ? (ui.trim.b - ui.trim.lo) / Math.max(1, ui.trim.hi - ui.trim.lo) : 1;
    if (key === "@tzoom") return ui.trim ? ui.trim.zoom / 6 : 0;
    return Math.max(0, Math.min(1, norm(key)));
  }
  function routeOf(src, key) { return L.routes.find((r) => r.s === src && r.k === key); }
  function setRoute(src, key, amt) {
    amt = Math.max(-1, Math.min(1, Math.round(amt * 100) / 100));
    const i = L.routes.findIndex((r) => r.s === src && r.k === key);
    if (Math.abs(amt) < 0.005) { if (i >= 0) L.routes.splice(i, 1); }
    else if (i >= 0) L.routes[i].a = amt;
    else if (L.routes.length < 16) L.routes.push({ k: key, s: src, a: amt, b: src < 2 ? 1 : 0 });
    else { flash("16 ROUTES AT MOST", ""); return; }
    localEdit["@routes"] = Date.now();
    set("mod_set", src + " " + key + " " + amt.toFixed(2));
  }

  /* knob gestures: drag up or down (or right and left); Shift for fine; a
   * double tap puts the control back where it starts; with a modulator held,
   * the drag sets its depth and a tap swings it both ways or one way */
  let drag = null, lastTap = { i: -1, t: 0 };
  function knobDown(i, ev) {
    const key = pageKeys()[i];
    if (!key) return;
    ev.preventDefault();
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ }
    const d = PD[key];
    drag = { i, key, x: ev.clientX, y: ev.clientY, moved: false, n0: normOf(key), v0: P[key], steps: 0,
      r0: ui.hold >= 0 ? (routeOf(ui.hold, key) || { a: 0 }).a : 0, sel0: L.sel, pos0: null, div0: ui.divN, zoom0: ui.zoom, sens0: ui.sens,
      ta: ui.trim ? ui.trim.a : 0, tb: ui.trim ? ui.trim.b : 0, tz: ui.trim ? ui.trim.zoom : 0 };
    if (key === "@start" || key === "@end") {
      const idx = key === "@start" ? L.sel - 1 : L.sel;
      drag.mIdx = idx; drag.pos0 = idx >= 0 && idx < L.mk.length ? L.mk[idx] : null;
    }
    ui.touch = i; ui.readUntil = Infinity;
    if (d && d.t !== "f" && ui.hold >= 0) flash(MODS[ui.hold] + ": NOT FOR " + d.lab, "only smooth controls take a route");
    render();
  }
  function knobMove(i, ev) {
    if (!drag || drag.i !== i) return;
    const px = (drag.y - ev.clientY) + (ev.clientX - drag.x) * 0.6;
    if (!drag.moved && Math.abs(px) < 4) return;
    drag.moved = true;
    const key = drag.key, d = PD[key], fine = ui.shift ? 4 : 1;
    if (ui.hold >= 0) {
      ui.holdUsed = true;
      if (!d || d.t !== "f") return;
      setRoute(ui.hold, key, drag.r0 + px / (180 * fine));
      render(); return;
    }
    if (key[0] === "@" && key[1] === "t" && !ui.trim) return;
    if (key === "@splice") { const n = Math.round(px / 22); if (L.ns) set("sel_splice", ((drag.sel0 + n) % L.ns + L.ns) % L.ns); }
    else if (key === "@start" || key === "@end") {
      if (drag.pos0 === null) { flash(key === "@start" ? "REEL START" : "REEL END", "the reel's own edge does not move"); return; }
      const view = viewRange(), perPx = (view[1] - view[0]) / Math.max(1, wave.clientWidth || 300);
      const pos = Math.max(1, Math.round(drag.pos0 + px * perPx / fine));
      set("marker_move", drag.mIdx + "," + pos);
      L.mk[drag.mIdx] = pos;
    }
    else if (key === "@zoom") ui.zoom = Math.max(0, Math.min(7, drag.zoom0 + Math.round(px / 22)));
    else if (key === "@sens") ui.sens = Math.max(0, Math.min(1, drag.sens0 + px / (220 * fine)));
    else if (key === "@divide") ui.divN = Math.max(1, Math.min(32, drag.div0 + Math.round(px / 16)));
    else if ((key === "@tin" || key === "@tout") && ui.trim) {
      const v = trimView(), perPx = (v[1] - v[0]) / Math.max(1, wave.clientWidth || 300);
      if (key === "@tin") trimMove("a", drag.ta + px * perPx / fine); else trimMove("b", drag.tb + px * perPx / fine);
    }
    else if (key === "@tzoom" && ui.trim) ui.trim.zoom = Math.max(0, Math.min(6, drag.tz + Math.round(px / 22)));
    else if (d.t === "f") {
      const n = Math.max(0, Math.min(1, drag.n0 + px / (220 * fine)));
      setP(key, d.log ? d.min * Math.pow(d.max / d.min, n) : d.min + n * (d.max - d.min));
    } else if (d.t === "i" && d.max - d.min > 16) setP(key, drag.v0 + Math.round(px / (5 * fine)));
    else setP(key, drag.v0 + Math.round(px / 22));
    render();
  }
  function knobUp(i) {
    if (!drag || drag.i !== i) return;
    const key = drag.key, moved = drag.moved;
    drag = null;
    if (!moved) {
      if (ui.hold >= 0) {                          /* a tap with a modulator held: both ways / one way */
        const r = routeOf(ui.hold, key);
        ui.holdUsed = true;
        if (r) { r.b = r.b ? 0 : 1; localEdit["@routes"] = Date.now(); set("mod_pol", ui.hold + " " + key); flash(MODS[ui.hold] + " > " + longName(key), r.b ? "BOTH WAYS" : "ONE WAY"); }
        else flash(MODS[ui.hold] + ": NO ROUTE ON " + label(key), "turn the knob to make one");
      } else if (lastTap.i === i && Date.now() - lastTap.t < 320 && key[0] !== "@") {
        setP(key, DEFAULTS[key]);                  /* double tap: back to the start, as Delete + knob on the Move */
        flash(longName(key), "back to " + valueText(key));
        lastTap = { i: -1, t: 0 };
      } else lastTap = { i, t: Date.now() };
    } else if (key === "@divide") { set("markers_divide", ui.divN); flash("DIVIDED INTO " + ui.divN, ""); }
    ui.readUntil = Date.now() + 900;
    render();
  }

  /* ---------------------------------------------------- building the surface */
  const knobEls = [], padEls = [];
  let wave = null;
  function buildKnobs() {
    const g = $("plKnobs");
    for (let i = 0; i < 8; i++) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pl-k";
      b.innerHTML = '<span class="pl-k-l"></span><svg viewBox="0 0 62 56" aria-hidden="true">' +
        '<circle cx="31" cy="30" r="22" fill="none" stroke="#242424" stroke-width="5" stroke-dasharray="103.7 34.6" transform="rotate(135 31 30)"></circle>' +
        '<circle class="arc" cx="31" cy="30" r="22" fill="none" stroke="#d4ff3a" stroke-width="5" stroke-linecap="round" stroke-dasharray="0 200" transform="rotate(135 31 30)"></circle>' +
        '<circle cx="31" cy="30" r="15" fill="#141414" stroke="rgba(239,230,210,.25)"></circle>' +
        '<line class="ptr" x1="31" y1="30" x2="31" y2="18" stroke="#efe6d2" stroke-width="2.4" stroke-linecap="round"></line>' +
        '<circle class="mod" cx="53" cy="7" r="4" fill="#ff3d9a" visibility="hidden"></circle></svg><span class="pl-k-v"></span>';
      b.addEventListener("pointerdown", (e) => knobDown(i, e));
      b.addEventListener("pointermove", (e) => knobMove(i, e));
      b.addEventListener("pointerup", () => knobUp(i));
      b.addEventListener("pointercancel", () => knobUp(i));
      g.appendChild(b);
      knobEls.push({ b, l: b.querySelector(".pl-k-l"), v: b.querySelector(".pl-k-v"), arc: b.querySelector(".arc"), ptr: b.querySelector(".ptr"), mod: b.querySelector(".mod") });
    }
  }
  function buildTabs() {
    const t = $("plTabs");
    TABS.forEach((tab, ti) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "pl-tab"; b.setAttribute("role", "tab");
      b.innerHTML = "<span></span><span class=\"pl-dots\">" + tab.pages.map(() => "<i></i>").join("") + "</span>";
      b.querySelector("span").textContent = tab.name;
      b.addEventListener("click", () => {
        if (ui.tab === ti) ui.sub[ti] = (ui.sub[ti] + 1) % tab.pages.length;   /* pressed again: the next page */
        ui.tab = ti; ui.touch = -1;
        render();
      });
      t.appendChild(b);
    });
  }
  /* Pitch: a piano (two octaves, white keys below, black keys above);
   * Pitch 4ths: the rows a fourth apart. -1: a silent pad */
  function padNote(i) {
    const pm = P.pad_mode | 0;
    if (pm === 1) return (P.splice_base !== undefined ? P.splice_base : 36) + Math.floor(L.sel / 32) * 32 + i;
    if (pm === 0) { const k = pianoKey(i, P.root_note | 0); return k ? k.note : -1; }
    if (pm === 3) return fourthsNote(i, P.root_note | 0);
    return 36 + i;
  }
  const heldPads = new Map();                  /* pointerId -> {i, note} */
  function reelPads() { return TABS[ui.tab].pages[ui.sub[ui.tab]][0] === "REEL"; }
  function buildPads() {
    const g = $("plPads");
    for (let row = 3; row >= 0; row--) for (let col = 0; col < 8; col++) {
      const i = row * 8 + col, b = document.createElement("button");
      b.type = "button"; b.className = "pl-pad"; b.dataset.i = i;
      b.setAttribute("aria-label", "Pad " + (i + 1));
      g.appendChild(b);
    }
    for (let i = 0; i < 32; i++) padEls[i] = g.querySelector('[data-i="' + i + '"]');
    g.addEventListener("pointerdown", (ev) => {
      const b = ev.target.closest(".pl-pad");
      if (!b || !H().running) return;
      ev.preventDefault();
      try { b.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ }
      const i = +b.dataset.i;
      if (reelPads()) {                           /* on REEL the pads pick splices and play them while held */
        const idx = Math.floor(L.sel / 32) * 32 + i;
        if (idx < L.ns) { set("sel_splice", idx); set("play_latch", 1); L.sel = idx; }
        heldPads.set(ev.pointerId, { i, note: -1 });
      } else {
        const n0 = padNote(i);
        if (n0 < 0) return;                                  /* a gap in the piano */
        const note = Math.max(0, Math.min(127, n0));
        heldPads.set(ev.pointerId, { i, note });
        H().midi(0x90, note, 100);
      }
      if (ui.undoHold) ui.undoHold.used = true;
      renderPads();
    });
    const up = (ev) => {
      const h = heldPads.get(ev.pointerId);
      if (!h) return;
      heldPads.delete(ev.pointerId);
      if (h.note < 0) { if (![...heldPads.values()].some((x) => x.note < 0)) set("play_latch", 0); }
      else H().midi(0x80, h.note, 0);
      renderPads();
    };
    g.addEventListener("pointerup", up);
    g.addEventListener("pointercancel", up);
    g.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /* ---------------------------------------------------- the bar */
  function wireBar() {
    const sh = $("plShift");
    let shDown = 0, shPrev = false;
    sh.addEventListener("pointerdown", (e) => { e.preventDefault(); shDown = Date.now(); shPrev = ui.shift; ui.shift = true; render(); });
    sh.addEventListener("pointerup", () => { ui.shift = Date.now() - shDown < 300 ? !shPrev : false; render(); });   /* tap: latch; hold: while held */
    document.querySelectorAll(".pl-mod").forEach((b) => {
      const src = +b.dataset.src;
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } ui.hold = src; ui.holdUsed = false; render(); });
      const up = () => {
        if (ui.hold !== src) return;
        if (!ui.holdUsed) flash(MODS[src], "hold it and turn a knob to route it");
        ui.hold = -1; render();
      };
      b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
    });
    $("plPlay").addEventListener("click", () => { const on = L.run ? 0 : 1; set("play_latch", on); L.run = on; render(); });
    const rec = $("plRecB");
    rec.addEventListener("pointerdown", (e) => { e.preventDefault(); set(ui.shift ? "rec_toggle_new" : "rec_toggle", "key"); if (ui.shift) { ui.shift = false; render(); } });
    rec.addEventListener("pointerup", () => set("rec_key_up", 1));          /* Trim Key Noise counts from the release: a tap on the glass is heard too */
    rec.addEventListener("pointercancel", () => set("rec_key_up", 1));
    $("plMark").addEventListener("click", () => {
      if (ui.shift) { set("marker_del_cur", 1); flash("SPLICES JOINED", ""); ui.shift = false; render(); return; }
      if (L.fr < 2) { flash("NO REEL YET", "load or record a sound"); return; }
      set("marker_add", "play"); flash("MARKER", "at the playhead");
    });
    const und = $("plUndo");
    und.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (ui.hold >= 0) { set("mod_clear", ui.hold); L.routes = L.routes.filter((r) => r.s !== ui.hold); localEdit["@routes"] = Date.now(); ui.holdUsed = true; flash(MODS[ui.hold] + " ROUTES CLEARED", ""); return; }
      if (ui.shift) {                               /* Shift + Undo: TEMP stays on until Undo again */
        ui.tempLatched = !ui.tempLatched; ui.shift = false;
        set("temp", ui.tempLatched ? "begin" : "end");
        flash(ui.tempLatched ? "TEMP ON" : "TEMP: ALL BACK", ui.tempLatched ? "Undo puts everything back" : "");
        render(); return;
      }
      if (ui.tempLatched) { ui.tempLatched = false; set("temp", "end"); flash("TEMP: ALL BACK", ""); render(); return; }
      ui.undoHold = { used: false }; set("temp", "begin"); render();
    });
    const undUp = () => {
      if (!ui.undoHold) return;
      const used = ui.undoHold.used;
      ui.undoHold = null;
      if (used) { set("temp", "end"); flash("TEMP: ALL BACK", "everything you changed while holding"); }
      else { set("temp", "cancel"); set("undo", 1); flash("UNDO", ""); }
      render();
    };
    und.addEventListener("pointerup", undUp); und.addEventListener("pointercancel", undUp);
    $("plPadMode").addEventListener("click", () => setP("pad_mode", ((P.pad_mode | 0) + 1) % 3) || render());
    $("plOctDown").addEventListener("click", () => { setP("octave_transpose", (P.octave_transpose | 0) - 1); render(); });
    $("plOctUp").addEventListener("click", () => { setP("octave_transpose", (P.octave_transpose | 0) + 1); render(); });
  }

  /* ---------------------------------------------------- the reel */
  function viewRange() {
    if (!L.fr) return [0, 1];
    if (!ui.zoom) return [0, L.fr];
    const [a, b] = spliceRange(L.sel), mid = (a + b) / 2, w = L.fr / (1 << ui.zoom);
    const lo = Math.max(0, Math.min(L.fr - w, mid - w / 2));
    return [lo, lo + w];
  }
  /* close views ask the engine for peaks of just that stretch */
  const zpk = { a: -1, b: -1, max: null, min: null, busy: false, want: null };
  function zoomPeaks(a, b) {
    a = Math.max(0, Math.floor(a)); b = Math.min(L.fr, Math.ceil(b));
    if (zpk.a === a && zpk.b === b && zpk.max) return zpk;
    zpk.want = [a, b];
    if (!zpk.busy) {
      zpk.busy = true;
      const [wa, wb] = zpk.want;
      set("view", wa + "," + wb);
      H().get("view_peaks").then((v) => {
        zpk.busy = false;
        if (v) { const n = Math.floor(v.length / 4); zpk.max = new Float32Array(n); zpk.min = new Float32Array(n);
          for (let i = 0; i < n; i++) { zpk.max[i] = (parseInt(v.substr(i * 4, 2), 16) - 128) / 127; zpk.min[i] = (parseInt(v.substr(i * 4 + 2, 2), 16) - 128) / 127; }
          zpk.a = wa; zpk.b = wb; }
        if (zpk.want && (zpk.want[0] !== zpk.a || zpk.want[1] !== zpk.b)) zoomPeaks(zpk.want[0], zpk.want[1]);
        drawReel();
      });
    }
    return null;
  }
  function drawReel() {
    const name = ui.page;
    if (ui.tab === 3) { if (name === "EQ") drawEqView(); else if (name.indexOf("HEADS") === 0) drawHeadsView(); else drawReverbView(); return; }
    const c = wave, r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(r.width * dpr)), Hh = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, Hh);
    if (!L.fr || !L.pkMax) {
      g.fillStyle = "rgba(239,230,210,.55)"; g.font = (13 * dpr) + "px 'Courier Prime', monospace"; g.textAlign = "center";
      g.fillText(H() && H().running ? "Empty reel: load a sound from the menu, or record" : "", W / 2, Hh / 2 + 4 * dpr);
      return;
    }
    const T = ui.trim;
    const [va, vb] = T ? trimView() : viewRange(), xOf = (f) => (f - va) / (vb - va) * W, mid = Hh / 2, amp = Hh / 2 - 4 * dpr;
    const [sa, sb] = spliceRange(L.sel);
    if (!T) { g.fillStyle = "rgba(212,255,58,.08)"; g.fillRect(xOf(sa), 0, xOf(sb) - xOf(sa), Hh); }
    const whole = va <= 0 && vb >= L.fr;
    const zp = whole ? null : zoomPeaks(va, vb);
    const step = Math.max(1, Math.round(dpr));
    for (let x = 0; x < W; x += step) {
      const f = va + (x / W) * (vb - va);
      if (f < 0 || f >= L.fr) continue;
      let mx, mn;
      if (zp) { const k = Math.min(zp.max.length - 1, Math.floor((f - zp.a) / (zp.b - zp.a) * zp.max.length)); mx = zp.max[k]; mn = zp.min[k]; }
      else { const n = L.pkMax.length, k = Math.min(n - 1, Math.floor(f / L.fr * n)); mx = L.pkMax[k]; mn = L.pkMin[k]; }
      const kept = !T || (f >= T.a && f <= T.b);
      g.fillStyle = kept ? "rgba(239,230,210,.62)" : "rgba(239,230,210,.16)";
      g.fillRect(x, mid - mx * amp, step, Math.max(1, (mx - mn) * amp));
    }
    g.fillStyle = "#ff3d9a";
    for (const m of L.mk) { const x = xOf(m); if (x >= 0 && x <= W) g.fillRect(x - dpr * 0.75, 0, 1.5 * dpr, Hh); }
    if (T) {                                                       /* the two handles */
      for (const [pos, which] of [[T.a, "a"], [T.b, "b"]]) {
        const x = xOf(pos), hot = T.focus === which;
        g.fillStyle = hot ? "#d4ff3a" : "#efe6d2";
        g.fillRect(x - 1.5 * dpr, 0, 3 * dpr, Hh);
        const tw = 16 * dpr, th = 22 * dpr, tx = which === "a" ? x : x - tw;
        g.fillRect(tx, (Hh - th) / 2, tw, th);
        g.fillStyle = "#060606";
        for (let k = -1; k <= 1; k++) g.fillRect(tx + tw / 2 - 4 * dpr, Hh / 2 + k * 4 * dpr - dpr / 2, 8 * dpr, dpr);
      }
      return;
    }
    g.fillStyle = "#d4ff3a";
    L.gp.forEach((p, k) => { const x = xOf(p); if (x >= 0 && x <= W) g.fillRect(x - dpr, 6 * dpr + (k * 13 % Math.max(1, Hh - 22 * dpr)), 3 * dpr, 10 * dpr); });
    if (L.rec) { g.fillStyle = "#ff3d9a"; const x = xOf(L.rpos); g.fillRect(x - dpr, 0, 2 * dpr, Hh); }
  }

  /* ---------------------------------------------------- messages over the reel */
  /* ---------------------------------------------------- TRIM: the selected splice, two handles */
  const TRIM_MIN = 512;
  function trimStart() {
    if (!L.fr || !L.ns || L.rec) { ui.trim = null; return; }
    const [lo, hi] = spliceRange(L.sel);
    if (hi - lo < TRIM_MIN * 2) { ui.trim = null; flash("SPLICE TOO SHORT", "nothing to trim"); return; }
    ui.trim = { sp: L.sel, lo, hi, a: lo, b: hi, zoom: 0, focus: "a" };
    set("trim_set", lo + "," + hi);
  }
  function trimMove(which, pos) {
    const t = ui.trim;
    pos = Math.round(pos);
    if (which === "a") t.a = Math.max(t.lo, Math.min(t.b - TRIM_MIN, pos));
    else t.b = Math.min(t.hi, Math.max(t.a + TRIM_MIN, pos));
    t.focus = which;
    set("trim_set", t.a + "," + t.b);
  }
  function trimEnd(cut) {
    if (!ui.trim) return;
    const t = ui.trim;
    ui.trim = null;
    if (cut && (t.a > t.lo || t.b < t.hi)) { set("trim_set", t.a + "," + t.b); set("trim_apply", 1); flash("CUT", "Undo brings it back"); }
    else set("trim_cancel", 1);
  }
  function trimView() {
    const t = ui.trim, w = (t.hi - t.lo) * 1.06 / (1 << t.zoom), c = t.zoom ? (t.focus === "a" ? t.a : t.b) : (t.lo + t.hi) / 2;
    let a = c - w / 2;
    a = Math.max(Math.min(t.lo - (t.hi - t.lo) * 0.03, c - w / 2), Math.min(a, t.hi + (t.hi - t.lo) * 0.03 - w));
    return [a, a + w];
  }
  /* the page that is open; leaving TRIM without cutting puts the splice back */
  function pageChanged() {
    const name = TABS[ui.tab].pages[ui.sub[ui.tab]][0];
    if (name === ui.page) return;
    if (ui.page === "TRIM") trimEnd(false);
    ui.page = name;
    if (name === "TRIM") trimStart();
  }

  /* ---------------------------------------------------- what the FX pages show instead of the reel */
  function fxCanvas() {
    const c = wave, r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(r.width * dpr)), Hh = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, W, Hh);
    return { g, W, Hh, dpr, font: (px, w) => (w || 400) + " " + Math.round(px * dpr) + "px 'Courier Prime', monospace" };
  }
  const C = { silk: "#efe6d2", dim: "rgba(239,230,210,.45)", faint: "rgba(239,230,210,.14)", acid: "#d4ff3a", mag: "#ff3d9a", azure: "#57c7ff" };
  function fmtHz(f) { return f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1) + "k" : String(Math.round(f)); }
  function fmtSec(t) { return t === Infinity ? "∞" : t < 1 ? Math.round(t * 1000) + "ms" : t.toFixed(t < 10 ? 1 : 0) + "s"; }
  function drawEqView() {
    const { g, W, Hh, dpr, font } = fxCanvas();
    const l = 6 * dpr, r = W - 6 * dpr, top = 6 * dpr, bot = Hh - 16 * dpr, mid = (top + bot) / 2, ky = (bot - top) / 2 / 16;
    const xf = (f) => l + (r - l) * Math.log(f / 30) / Math.log(16000 / 30);
    g.strokeStyle = C.faint; g.lineWidth = dpr; g.fillStyle = C.dim; g.font = font(10); g.textAlign = "center";
    for (const f of [100, 1000, 10000]) { const x = xf(f); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); g.fillText(fmtHz(f), x, Hh - 4 * dpr); }
    g.beginPath(); g.moveTo(l, mid); g.lineTo(r, mid); g.stroke();
    g.textAlign = "left"; g.fillText("+15", l, top + 9 * dpr); g.fillText("-15", l, bot - 2 * dpr);
    g.beginPath();
    for (let x = l; x <= r; x += dpr) { const f = 30 * Math.pow(16000 / 30, (x - l) / (r - l)), y = mid - Math.max(-16, Math.min(16, eqDb(f))) * ky; if (x === l) g.moveTo(x, y); else g.lineTo(x, y); }
    g.strokeStyle = C.acid; g.lineWidth = 2 * dpr; g.stroke();
    g.lineTo(r, mid); g.lineTo(l, mid); g.closePath(); g.fillStyle = "rgba(212,255,58,.10)"; g.fill();
    const nodes = [["LOW", 180, P.eq_low], ["MID " + fmtHz(P.eq_freq), P.eq_freq, P.eq_mid], ["HIGH", 5000, P.eq_high]];
    g.font = font(10, 700);
    nodes.forEach(([n, f, db], k) => {
      const x = xf(f), y = mid - eqDb(f) * ky;
      g.fillStyle = C.silk; g.beginPath(); g.arc(x, y, 4 * dpr, 0, Math.PI * 2); g.fill();
      g.textAlign = k === 0 ? "left" : k === 2 ? "right" : "center";
      const ty = db >= 0 ? y + 15 * dpr : y - 8 * dpr;
      g.fillText(n + " " + (db > 0 ? "+" : "") + db.toFixed(1), Math.max(l, Math.min(r, x)), Math.max(top + 9 * dpr, Math.min(bot - 2 * dpr, ty)));
    });
  }
  function drawHeadsView() {
    const { g, W, Hh, dpr, font } = fxCanvas();
    const hs = headTimes(), fb = Math.max(0, Math.min(0.98, P.hd_fdbk)), span = Math.max(...hs.map((x) => x.t)) * 3.2;
    const l = 22 * dpr, r = W - 8 * dpr, lanes = [Hh * 0.33, Hh * 0.66], xt = (t) => l + (r - l) * t / span;
    g.font = font(10); g.fillStyle = C.dim; g.textAlign = "left";
    g.fillText("L", 6 * dpr, lanes[0] + 4 * dpr); g.fillText("R", 6 * dpr, lanes[1] + 4 * dpr);
    g.strokeStyle = C.faint; g.lineWidth = dpr;
    lanes.forEach((y) => { g.beginPath(); g.moveTo(l, y); g.lineTo(r, y); g.stroke(); });
    g.fillStyle = C.silk; lanes.forEach((y) => g.fillRect(l - dpr, y - 8 * dpr, 3 * dpr, 16 * dpr));     /* the sound comes in */
    const on = P.hd_mix > 0.001 || P.hd_freeze;
    for (const h of hs) {                                         /* each head, then its echoes fading by the feedback */
      const y = lanes[h.c];
      for (let k = 1, amp = 1; k < 12 && h.t * k <= span; k++, amp *= fb) {
        if (k > 1 && amp < 0.04) break;
        const x = xt(h.t * k), hh = 14 * dpr * (k === 1 ? 1 : 0.35 + 0.65 * amp);
        g.globalAlpha = on ? (k === 1 ? 1 : 0.25 + 0.6 * amp) : 0.3;
        g.fillStyle = h.rev ? C.mag : C.acid;
        if (h.rev && k === 1) { g.beginPath(); g.moveTo(x + 4 * dpr, y - hh / 2); g.lineTo(x - 4 * dpr, y); g.lineTo(x + 4 * dpr, y + hh / 2); g.closePath(); g.fill(); }
        else g.fillRect(x - (k === 1 ? 2 : 1) * dpr, y - hh / 2, (k === 1 ? 4 : 2) * dpr, hh);
      }
    }
    g.globalAlpha = 1;
    g.fillStyle = C.dim; g.font = font(10); g.textAlign = "right";
    g.fillText(fmtSec(span), r, Hh - 4 * dpr);
    g.textAlign = "left";
    const st = P.hd_freeze ? "FROZEN" : on ? PD.hd_route.opts[P.hd_route | 0] + " · " + PD.hd_mode.opts[P.hd_mode | 0] + " · " + PD.hd_wear.opts[P.hd_wear | 0] : "MIX 0: OFF";
    g.fillText(st + "   " + fmtSec(hs[0].t), l, 11 * dpr);
  }
  function drawReverbView() {
    const { g, W, Hh, dpr, font } = fxCanvas();
    const base = Hh - 14 * dpr, top = 14 * dpr, l = 8 * dpr, r = W - 8 * dpr;
    const preW = (r - l) * 0.22 * Math.log(P.rev_predelay / 7) / Math.log(500 / 7);
    const sz = (base - top) * (0.25 + 0.75 * Math.sqrt(Math.max(0, P.rev_size)));
    g.fillStyle = C.silk; g.fillRect(l, base - 22 * dpr, 3 * dpr, 22 * dpr);                     /* the sound */
    g.strokeStyle = C.dim; g.setLineDash([3 * dpr, 3 * dpr]); g.lineWidth = dpr;
    g.beginPath(); g.moveTo(l + 6 * dpr, base); g.lineTo(l + 6 * dpr + preW, base); g.stroke(); g.setLineDash([]);
    const xs = l + 8 * dpr + preW;
    g.strokeStyle = C.azure; g.lineWidth = 1.5 * dpr; g.strokeRect(xs, base - sz, sz * 1.2, sz);    /* the space */
    const T = revDecaySec(), x2 = xs + sz * 1.2 + 2 * dpr, depth = P.rev_depth;
    g.beginPath(); g.moveTo(x2, base);
    for (let x = x2; x <= r; x += dpr) {                                                            /* the tail */
      const t = (x - x2) / (r - x2) * 6, lv = T === Infinity ? 0.85 : Math.pow(10, -3 * t / T);
      const wob = 1 + 0.12 * Math.abs(depth) * Math.sin(x / (dpr * (6 + 30 * (1 - P.rev_speed))));
      g.lineTo(x, base - (base - top) * 0.85 * lv * wob);
    }
    g.lineTo(r, base); g.closePath();
    g.fillStyle = depth > 0.85 ? "rgba(255,61,154,.28)" : "rgba(87,199,255,.22)"; g.fill();
    g.globalAlpha = Math.max(0.15, P.rev_mix); g.strokeStyle = depth > 0.85 ? C.mag : C.azure; g.stroke(); g.globalAlpha = 1;
    g.font = font(10, 700); g.fillStyle = C.silk; g.textAlign = "left";
    g.fillText(revSpace() + "  " + fmtSec(T) + "  " + revDepthName() + (P.rev_reverse ? "  REVERSE" : ""), l, 11 * dpr);
    g.font = font(10); g.fillStyle = C.dim;
    g.fillText("PRE " + Math.round(P.rev_predelay) + "ms", l + 6 * dpr, Hh - 3 * dpr);
    g.textAlign = "right"; g.fillText("MIX " + Math.round(P.rev_mix * 100) + "%", r, Hh - 3 * dpr);
  }

  function flash(title, hint, color) { ui.msg = { title, hint, color: color || "#d4ff3a", until: Date.now() + 1300 }; render(); }

  /* ---------------------------------------------------- render */
  function render() {
    if (!knobEls.length) return;
    pageChanged();
    const keys = pageKeys(), now = Date.now();
    /* top */
    $("plSpl").textContent = L.ns ? "S" + String(L.sel + 1).padStart(2, "0") + "/" + String(L.ns).padStart(2, "0") : "S--/--";
    $("plBpm").textContent = Math.round(L.bpm) + " BPM";
    $("plRec").hidden = !L.rec;
    /* tabs and pages */
    [...$("plTabs").children].forEach((b, ti) => {
      b.setAttribute("aria-selected", ti === ui.tab ? "true" : "false");
      [...b.querySelectorAll(".pl-dots i")].forEach((d, n) => d.classList.toggle("on", n === ui.sub[ti]));
    });
    const subs = $("plSubs"), pages = TABS[ui.tab].pages;
    if (subs.dataset.tab !== String(ui.tab)) {
      subs.dataset.tab = ui.tab; subs.innerHTML = "";
      pages.forEach((pg, n) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "pl-sub"; b.textContent = pg[0];
        b.addEventListener("click", () => { ui.sub[ui.tab] = n; ui.touch = -1; render(); });
        subs.appendChild(b);
      });
    }
    [...subs.children].forEach((b, n) => b.setAttribute("aria-pressed", n === ui.sub[ui.tab] ? "true" : "false"));
    /* knobs */
    for (let i = 0; i < 8; i++) {
      const k = knobEls[i], key = keys[i];
      k.b.classList.toggle("none", !key);
      if (!key) continue;
      const route = ui.hold >= 0 ? routeOf(ui.hold, key) : null;
      const shown = ui.hold >= 0 ? Math.abs(route ? route.a : 0) : normOf(key);
      const a = (135 + 270 * normOf(key)) * Math.PI / 180;
      k.l.textContent = label(key);
      k.v.textContent = ui.hold >= 0 ? (PD[key] && PD[key].t === "f" ? ((route && route.a > 0) ? "+" : "") + Math.round((route ? route.a : 0) * 100) + "%" : "—") : valueText(key);
      k.arc.setAttribute("stroke-dasharray", (103.7 * shown).toFixed(1) + " 200");
      k.arc.setAttribute("stroke", ui.hold >= 0 ? "#ff3d9a" : "#d4ff3a");
      k.ptr.setAttribute("x2", (31 + 12 * Math.cos(a)).toFixed(1));
      k.ptr.setAttribute("y2", (30 + 12 * Math.sin(a)).toFixed(1));
      k.mod.setAttribute("visibility", L.routes.some((r) => r.k === key) ? "visible" : "hidden");
      k.b.classList.toggle("on", ui.touch === i && (drag || now < ui.readUntil));
      k.b.setAttribute("aria-label", longName(key) + " " + valueText(key));
    }
    /* the readout over the reel */
    const rd = $("plRead");
    let show = false, t = "", h = "", v = "", col = "#d4ff3a";
    if (ui.touch >= 0 && keys[ui.touch] && (drag || now < ui.readUntil)) {
      const key = keys[ui.touch];
      show = true;
      if (ui.hold >= 0) {
        const r = routeOf(ui.hold, key);
        t = MODS[ui.hold] + " > " + longName(key); v = ((r && r.a > 0) ? "+" : "") + Math.round((r ? r.a : 0) * 100) + "%";
        h = r ? (r.b ? "both ways" : "one way") + "; tap: the other" : "turn to route it"; col = "#ff3d9a";
      } else { t = longName(key); v = valueText(key); h = ui.shift ? "Shift: fine steps" : "drag; double tap: back to start"; }
    } else if (ui.hold >= 0) { show = true; t = MODS[ui.hold] + " held"; h = "turn a knob: depth; Undo: clear its routes"; col = "#ff3d9a"; }
    else if (ui.msg && now < ui.msg.until) { show = true; t = ui.msg.title; h = ui.msg.hint; v = ""; col = ui.msg.color; }
    rd.hidden = !show;                                          /* in the top bar: the reel stays in view */
    $("plTop").classList.toggle("reading", show);
    if (show) { $("plReadT").textContent = t; $("plReadH").textContent = h; $("plReadV").textContent = v; rd.style.setProperty("--rc", col); }
    $("plTrimBar").hidden = !ui.trim;
    $("plReel").classList.toggle("trimming", !!ui.trim);
    /* the bar */
    $("plShift").setAttribute("aria-pressed", ui.shift ? "true" : "false");
    document.querySelectorAll(".pl-mod").forEach((b) => b.classList.toggle("on", +b.dataset.src === ui.hold));
    $("plPlay").setAttribute("aria-pressed", L.run ? "true" : "false");
    const rb = $("plRecB");
    rb.setAttribute("aria-pressed", L.rec ? "true" : "false");
    rb.classList.toggle("armed", !!L.arm && !L.rec);
    $("plUndo").classList.toggle("hot", !!ui.undoHold || ui.tempLatched);
    /* pad bar */
    const pm = P.pad_mode | 0;
    $("plPadMode").textContent = "PADS " + (reelPads() ? "SPLICE" : PD.pad_mode.opts[pm] || "");
    const pitch = (pm === 0 || pm === 3) && !reelPads();
    ["plOctDown", "plOct", "plOctUp"].forEach((id) => { $(id).style.visibility = pitch ? "visible" : "hidden"; });
    const root = (pm === 0 ? (P.root_note | 0) - (((P.root_note | 0) % 12) + 12) % 12 : (P.root_note | 0)) + 12 * (P.octave_transpose | 0);
    $("plOct").textContent = NOTE[((root % 12) + 12) % 12] + (Math.floor(root / 12) - 1);
    renderPads();
    drawReel();
  }
  function renderPads() {
    const pm = reelPads() ? 1 : P.pad_mode | 0, bank = Math.floor(L.sel / 32), held = new Set([...heldPads.values()].map((h) => h.i));
    for (let i = 0; i < 32; i++) {
      const b = padEls[i];
      let ring = "", fill = "";
      if (pm === 1) {
        const idx = bank * 32 + i;
        if (idx < L.ns) { ring = idx === L.sel ? "#efe6d2" : SPLICE_COLORS[idx % SPLICE_COLORS.length]; fill = idx === L.sel ? "#2a2822" : "#171717"; }
      } else if (pm === 3) {
        const r = ((padNote(i) - (P.root_note | 0)) % 12 + 12) % 12;
        if (r === 0) { ring = "#d4ff3a"; fill = "#1d2410"; } else if (r === 7) { ring = "#57c7ff"; fill = "#0f1c24"; }
      }
      const key = pm === 0 ? pianoKey(i, P.root_note | 0) : null;
      b.classList.toggle("pk-w", !!key && !key.black);             /* the piano: white keys light, black keys dark */
      b.classList.toggle("pk-b", !!key && key.black);
      b.classList.toggle("pk-gap", pm === 0 && !key);
      b.style.setProperty("--pc", ring || "rgba(239,230,210,.14)");
      b.style.setProperty("--pf", fill || "#141414");
      b.classList.toggle("lit", !!fill);
      b.classList.toggle("on", held.has(i));
    }
  }

  /* ---------------------------------------------------- the menu */
  function confirmTwice(id, what) {
    if (ui.confirm === id) { ui.confirm = ""; return true; }
    ui.confirm = id;
    document.querySelectorAll(".pl-sheet .confirm").forEach((x) => x.classList.remove("confirm"));
    const el = document.getElementById(id) || document.querySelector('[data-slot="' + id + '"]');
    if (el) el.classList.add("confirm");
    H().say(what);
    return false;
  }
  function renderSlots() {
    const g = $("plSlots");
    if (!g.children.length) {
      const mk = (n, txt, wide) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "pl-slot" + (wide ? " wide" : ""); b.dataset.slot = "slot" + n; b.textContent = txt;
        b.addEventListener("click", () => slotTap(n));
        g.appendChild(b);
      };
      mk(0, "Before Init", true);
      for (let n = 1; n <= 16; n++) mk(n, String(n).padStart(2, "0"));
    }
    [...g.children].forEach((b, k) => {
      const n = k;                                    /* 0 = Before Init, then 1..16 */
      b.classList.toggle("full", L.pat.has(n));
      b.classList.remove("confirm");
      b.disabled = ui.slotMode === "save" && n === 0;
    });
    $("plPSave").setAttribute("aria-pressed", ui.slotMode === "save" ? "true" : "false");
    $("plPLoad").setAttribute("aria-pressed", ui.slotMode === "load" ? "true" : "false");
  }
  function slotTap(n) {
    if (ui.slotMode === "save") {
      if (L.pat.has(n) && !confirmTwice("slot" + n, "Slot " + n + " holds a patch: tap again to replace it")) return;
      set("patch_save", n); L.pat.add(n); H().say("Patch saved in slot " + n);
    } else {
      if (!L.pat.has(n)) { H().say((n ? "Slot " + n : "Before Init") + " is empty"); return; }
      set("patch_load", n); H().say(n ? "Patch " + n + " loaded" : "The sound before Init is back");
      closeMenu();
    }
    renderSlots();
  }
  function openMenu() {
    ui.confirm = "";
    document.querySelectorAll(".pl-sheet .confirm").forEach((x) => x.classList.remove("confirm"));
    $("plMenu").hidden = false; $("plMenuBtn").setAttribute("aria-expanded", "true");
    $("plMic").setAttribute("aria-pressed", H().micOn ? "true" : "false");
    $("plMic").textContent = H().micOn ? "Input: on" : "Input: off";
    const l = String(H().dspLoad || "").split(" ");
    $("plLoad").textContent = l[0] ? "DSP " + Math.round(+l[0] * 100) + "%" : "";
    renderSlots();
  }
  function closeMenu() { $("plMenu").hidden = true; $("plMenuBtn").setAttribute("aria-expanded", "false"); }
  function wireMenu() {
    $("plMenuBtn").addEventListener("click", openMenu);
    $("plMenuX").addEventListener("click", closeMenu);
    $("plMenu").addEventListener("click", (e) => { if (e.target === $("plMenu")) closeMenu(); });
    const fl = $("plFile");
    $("plOpen").addEventListener("click", () => fl.click());
    fl.addEventListener("change", () => { H().loadFile(fl.files[0]); fl.value = ""; closeMenu(); });
    $("plMic").addEventListener("click", async () => {
      const on = await H().toggleMic();
      $("plMic").setAttribute("aria-pressed", on ? "true" : "false");
      $("plMic").textContent = on ? "Input: on" : "Input: off";
    });
    $("plSave").addEventListener("click", () => { set("save_reel", "auto"); H().say("Saving the reel"); closeMenu(); });
    $("plAuto").addEventListener("click", () => { set("detect_markers", ui.sens.toFixed(2)); H().say("Listening for hits"); closeMenu(); });
    $("plNormS").addEventListener("click", () => { set("normalize", "splice"); H().say("Splice raised to -1 dB (Undo brings it back)"); closeMenu(); });
    $("plNormR").addEventListener("click", () => { set("normalize", "reel"); H().say("Reel raised to -1 dB (Undo brings it back)"); closeMenu(); });
    $("plNew").addEventListener("click", () => { if (!confirmTwice("plNew", "Tap again: a new empty reel (Undo brings this one back)")) return; set("sample_path", ""); H().say("New empty reel"); closeMenu(); });
    $("plClear").addEventListener("click", () => { if (!confirmTwice("plClear", "Tap again to clear every marker")) return; set("markers_clear", 1); H().say("Markers cleared"); closeMenu(); });
    $("plPSave").addEventListener("click", () => { ui.slotMode = "save"; ui.confirm = ""; renderSlots(); });
    $("plPLoad").addEventListener("click", () => { ui.slotMode = "load"; ui.confirm = ""; renderSlots(); });
    $("plInit").addEventListener("click", () => {
      if (!confirmTwice("plInit", "Tap again: every control back to the start; this sound goes to Before Init")) return;
      set("init", 1); L.routes = []; localEdit["@routes"] = Date.now(); L.pat.add(0);
      for (const k in DEFAULTS) if (PD[k] && !GLOBAL.has(k)) { P[k] = DEFAULTS[k]; localEdit[k] = Date.now(); }
      H().say("Init: the sound before is in Before Init"); closeMenu(); render();
    });
    $("plExport").addEventListener("click", () => { H().exportPatches(); closeMenu(); });
    const pf = $("plPatFile");
    $("plImport").addEventListener("click", () => pf.click());
    pf.addEventListener("change", () => { H().importPatches(pf.files[0]); pf.value = ""; });
    $("plEditor").addEventListener("click", () => {
      closeMenu();
      document.body.classList.add("peditor"); $("plBack").hidden = false;
      window.scrollTo(0, 0);
      window.dispatchEvent(new Event("resize"));            /* the editor's drawings take their size now */
    });
    $("plBack").addEventListener("click", () => { document.body.classList.remove("peditor"); $("plBack").hidden = true; render(); });
  }
  /* the controls a patch leaves alone (the DSP's param_is_global) */
  const GLOBAL = new Set(["splice_source", "divide", "splice_base", "sos", "in_gain", "rec_source", "rec_sync", "clock_source",
    "bpm", "mute", "save_48k", "fx_rec", "rec_length", "rec_after", "rec_trim", "in_gate", "hd_freeze", "volume"]);

  /* ---------------------------------------------------- start */
  function wire() {
    P = Object.assign({}, DEFAULTS);
    wave = $("plWave");
    buildTabs(); buildKnobs(); buildPads(); wireBar(); wireMenu();
    let tdrag = null;                                         /* TRIM: drag a handle */
    wave.addEventListener("pointerdown", (e) => {
      if (!ui.trim) return;
      const r = wave.getBoundingClientRect(), [va, vb] = trimView(), xOf = (f) => (f - va) / (vb - va) * r.width;
      const x = e.clientX - r.left, da = Math.abs(x - xOf(ui.trim.a)), db = Math.abs(x - xOf(ui.trim.b));
      const which = Math.min(da, db) > 40 ? (x < (xOf(ui.trim.a) + xOf(ui.trim.b)) / 2 ? "a" : "b") : (da <= db ? "a" : "b");
      e.preventDefault();
      try { wave.setPointerCapture(e.pointerId); } catch (x2) { /* fine */ }
      tdrag = { which, id: e.pointerId };
      trimMove(which, va + x / r.width * (vb - va)); render();
    });
    wave.addEventListener("pointermove", (e) => {
      if (!tdrag || !ui.trim || e.pointerId !== tdrag.id) return;
      const r = wave.getBoundingClientRect(), [va, vb] = trimView();
      trimMove(tdrag.which, va + (e.clientX - r.left) / r.width * (vb - va)); render();
    });
    const tup = () => { tdrag = null; };
    wave.addEventListener("pointerup", tup); wave.addEventListener("pointercancel", tup);
    $("plTrimCut").addEventListener("click", () => { trimEnd(true); ui.sub[1] = 0; render(); });
    $("plTrimCancel").addEventListener("click", () => { trimEnd(false); ui.sub[1] = 0; render(); });
    wave.addEventListener("click", (e) => {                 /* tap a splice to select it */
      if (!L.fr || !L.ns || ui.trim || ui.tab === 3) return;
      const r = wave.getBoundingClientRect(), [va, vb] = viewRange();
      const f = va + (e.clientX - r.left) / r.width * (vb - va);
      const idx = L.mk.filter((m) => m <= f).length;
      set("sel_splice", Math.min(L.ns - 1, idx)); L.sel = Math.min(L.ns - 1, idx); render();
    });
    H().onState(onState);
    window.addEventListener("resize", () => drawReel());
    setInterval(() => { if (ui.readUntil && Date.now() > ui.readUntil && !drag) { ui.readUntil = 0; ui.touch = -1; render(); } else if (ui.msg && Date.now() > ui.msg.until) { ui.msg = null; render(); } }, 120);
    render();
    window.heimatPlayer = { ui, L, get P() { return P; }, render, padNote, pageKeys, TABS };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();
