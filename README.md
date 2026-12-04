# Heimat — tape and microsound instrument for Schwung

Heimat is an open-source tape and microsound instrument for
[Schwung](https://github.com/charlesvestal/schwung) on Ableton Move. A sound — a
WAV file or something you record — becomes a **reel**; the reel is cut into
**splices**; a splice is played back as a stream of **genes**, grains whose size,
start, overlap, envelope, speed, timing and pitch you shape in real time. It moves
freely between the time scales of sound: the reel and the splice (phrases,
seconds), the sound object, and the micro scale of grains a few milliseconds long.

**Manual:** `docs/index.html`, published with GitHub Pages (see *Manual and
editor demo online* below). **Browser editor:** every parameter, the reel and
the genes live in schwung-manager's Remote UI. **Without a Move** (new in
0.16): `docs/play/` is Heimat itself, playing in a browser — on a phone too.

Heimat is an overtake module: a standalone instrument with its own screen and
pages that takes over the whole Move surface. It records from the Move input,
lets you place splice markers by hand, follows a clock and saves reels.

Up to 0.8 it was called *Heimat Solo*, and the same engine also built a second
module, *Heimat*, for a Signal Chain slot. From 0.9 the track module is
suspended (its sources and how to bring it back are in `attic/track-module`)
and the instrument is simply Heimat. It keeps its module id `heimat-solo`, so
it installs over Heimat Solo and keeps your settings and reels.

## The engine

* **Reel**: a WAV file (PCM 8/16/24/32 or float32, mono or stereo, any sample
  rate, resampled to the Move rate on load), or an empty reel to record into. Up to
  2.9 minutes. Loading and saving run on a worker thread, so the audio never stops.
* **Splices**: the WAV's cue markers (files from samplers and editors that write
  markers load with their splices), equal divisions, transients detected
  automatically, or markers placed by hand. Undo covers marker edits and
  new-splice recordings.
* **Genes**:
  * **Gene-Size** — 0 plays the whole splice; turning up shrinks the gene from
    the splice (at most 4 s) down to half a millisecond. The first half of the
    knob covers genes you hear as sounds (down to about 130 ms), the second
    half the grains (10 ms at three quarters). It is a time, so it does not
    change with speed.
  * **Slide** — where in the splice the genes start.
  * **Morph** — the overlap of successive genes: gaps of silence, then a seamless
    1/1 loop, then up to three overlapping genes, then a fourth with random
    pitch-up chords (ratios set on the Chords page) and pan.
  * **Vari-Speed** — speed and direction; the centre stops playback, ±0.5 is the
    original speed.
  * **Organize** — which splice plays, spread evenly over the knob; it changes at
    the end of the gene or at once.
* **Micro** (new in 0.3, all neutral at their defaults):
  * **Envelope** — the shape of every gene: *Edge* (flat with a short anti-click
    fade), *Tukey* (raised-cosine taper), *Gauss*, *Triangle*, *Expodec* (sharp
    attack, exponential decay) and *Rexpodec* (the reverse). Expodec and Rexpodec
    are not time-symmetric, so they sound different backwards. With the
    smooth shapes (Tukey, Gauss, Triangle) each gene fades in and out over
    half its length, so for the same Morph the genes come twice as often and
    up to eight sound at once.
  * **Scatter** — moves the cloud from synchronous to asynchronous: the interval
    between genes becomes irregular and their start points wander around Slide,
    from sequential reading to random reading of the splice.
  * **Spread** — a random transposition for each gene within ± the set number of
    semitones: the frequency band of the cloud.
  * **Spread Intervals** — *Free* detunes by any amount; *Semitones* keeps whole
    semitones; *Octaves*, *Fifths* (fourths and fifths), *Major* and *Minor* let each
    gene jump only to those intervals, up or down, or stay at unison. Spread sets
    the widest jump allowed, so Octaves needs Spread at 12 before anything moves.
  * **Gene Reverse** — the chance that each gene plays against the tape: at 0
    every gene follows Vari-Speed, at 50% forwards and backwards mix evenly, at
    100% all of them run the other way. It is decided when a gene starts.
  * **Width** — a random stereo position for each gene.
  * **Pattern** + **Pattern Seed** (new in 0.10) — repeatable chance. With
    Pattern on, the random choices of each gene (Scatter, Spread, Gene Reverse,
    Width, the spacing, the Morph chord tones) repeat every 2 to 32 genes, so a
    cloud turns into a phrase that comes round again; the Seed (1 – 999) picks
    another phrase. Each new attack starts the phrase from its first gene. Off,
    chance runs free as before.
  * **Selective** + **Threshold** — play only the genes that are louder (*Loud*) or
    quieter (*Quiet*) than the threshold; the skipped genes keep their place in
    time as silence.
* **Modulators** (new in 0.11, three sources since 0.15): *LFO 1* and *LFO 2*,
  each with its own shape (sine, triangle, ramp up, ramp down, square, *Steps* —
  a new random value each cycle — and *Glide* — the same, gliding from one
  value to the next), its own rate (0.02 – 20 Hz, or synced from 4 bars to
  1/16) and its own restart on the pads; and the *Envelope* (attack and decay,
  or held while a pad is down, or looping; started by the pads, the clock or
  both). They move any continuous control on top of where its knob stands. Up
  to 16 routes, each with a depth from -100% to +100% of the control's range.
  The knob itself never moves: what you set is what is saved, and the routes
  are saved with the session. Each route swings both ways around the knob or
  pushes one way (new in 0.14; the LFOs start both ways, the Envelope one way),
  and each modulated cell shows a tick where the modulation has taken its
  control right now. *Restart Mods On Clock* (MOD 2) starts both LFOs from the
  top when the clock starts.
* **Patches** (new in 0.15, Menu): *Save patch* keeps the sound in one of 16
  slots — every control and route, but not the reel, the recording settings
  (SOS, input gain and source, sync, length, key trim, gate, record through
  FX, 48 kHz), the clock, the volume, Mute or Freeze, which belong to the
  session. *Load patch* brings it back. *Init patch* sets every control of the
  sound to where it starts and clears the routes; what played before goes to
  slot 0, *Before Init*, so a slip is one Load away. Patches are files in
  Heimat's data folder (`patches/01.json` …), so they survive updates.
* **DJ filter** (new in 0.14, PLAY knob 6): one knob, last before the output.
  To the left a low-pass from 20 kHz down to 40 Hz, to the right a high-pass
  from 20 Hz up to 10 kHz, nothing in the middle; the resonance grows as it
  closes. It is a continuous control, so modulators can move it.
* **TEMP** (new in 0.14): hold Undo and change anything; let go and every
  knob, choice and route is back where it was. Shift + Undo keeps it on until
  Undo again. A plain tap of Undo still undoes.
* **Effects** (all off at their defaults): a three-band **EQ** (low shelf at
  180 Hz, a mid band you can tune from 100 Hz to 8 kHz, high shelf at 5 kHz,
  ±15 dB each), the **Heads** (below) and a **Reverb** (new in 0.8, below). They
  run in series, EQ → Heads → Reverb, after the playback / input mix and before
  the volume. With *Record Through FX*
  the effects are printed into what you record, which turns
  Sound-on-Sound into an echo and reverb accumulator; otherwise recordings stay
  dry and the effects are only in the output. A flat EQ and a mix at zero cost no
  CPU.
* **Heads** (new in 0.6, off at its default): a loop of tape with up to four
  playback heads per side, between the EQ and the reverb. *Time* is a note
  value from two bars to 1/128 at Heimat's tempo; *Heads* sets one to four per
  side; *Spacing* spreads them from a tight, strummed cluster to wide intervals
  (and detunes right against left); *Feedback* goes from one repeat to endless;
  *Reverse* turns heads around one by one (1L, 1R, 2L ...). *Wear* is what each
  pass through the feedback does to the sound, with its amount: Dark (4-pole
  low-pass), Thin (4-pole high-pass), Crush (bits and sample rate), Warm
  (saturation), Fold (wavefolder), Fuzz (hard clipping). *Mode*: Fade
  (cross-fades to a new time), Glide (the time bends like tape), Rise and Fall
  (every repeat an octave up or down). *Routing*: Own, Cross (left/right),
  Chain (the heads of a side in series), Wander (in series, crossing sides).
  *Freeze* loops what is on the tape; *Clear heads* silences it at once (it
  marks the tape as erased instead of wiping memory on the audio thread). Each
  head has 11.9 s of tape; head times stop at 5.9 s, so that backwards heads
  have room. The HEADS and HEADS 2 pages (Shift + Track 3), *Clear heads* in the
  menu.
* **Reverb** (new in 0.8, off at its default): *Size* from a box to a sky on
  one knob (every distance scales at once, so turning it glides between spaces;
  bigger spaces ring longer at the same Decay); *Pre-Delay* 7 – 500 ms,
  independent of Size, with *Reverse* playing it backwards in pieces of its own
  length; *Decay* from about 0.1 s to a minute, holding forever at the top;
  *Absorb* first adds diffusion, then damping inside the loop; *Depth* and
  *Speed* move the space from within: to the left a chorus of eight phases, to
  the right each line wanders on its own, at the far right an octave above the
  tail is fed back in (shimmer), 0.05 – 200 Hz; *Tilt* sets the tone after
  everything, from dark to bright. An eight-line feedback delay network with
  four diffusers, designed for Heimat.
* **Input through the effects** (0.6): with an empty reel the input and
  the effect tails now go on through the effects, so you can play into Heimat
  Heimat before recording anything (with Sound on Sound below the top).
* **Recording**: *into a new splice* at the end of the reel, or *over the
  current splice* (time-lag accumulation: the write point wraps round the splice).
  The source is the Sound-on-Sound mix of input and playback, or the input only.
  *Input Gain* (REC page) runs from -12 to +36 dB without steps (new in 0.17;
  sessions from before keep their step as dB). A loud input is rounded off
  gently above -6 dBFS instead of clipping.
* **Normalize** (new in 0.17, Menu): *Normalize splice* raises the selected
  splice, *Normalize reel* the whole reel, to a peak of -1 dBFS (the gain
  eases in and out over 5 ms at the splice's edges); Undo brings it back.
* **Looper tape** (new in 0.10, LOOP page): *Record Length* stops a new-splice
  recording by itself after 1, 2, 4, 8 or 16 bars at Heimat's tempo (Free:
  when you stop it). *After Recording*: *Play* the new splice, or *Overdub* —
  recording goes straight on over the loop just closed, until you stop it (this
  also holds when you stop a free-length recording yourself). The overdub head
  writes at the speed of time, independent of playback (the Vari-Speed head
  of 0.10–0.14 was removed in 0.15).
* **Trimming** (new in 0.12; in the browser player too since 0.17, with
  handles to drag): *Trim splice* (Menu, or Shift + Capture) keeps
  only part of the selected splice: knob 1 moves the start, knob 2 the end,
  knob 3 zooms on the last point moved, the jog nudges it. While you trim, the
  genes play only what will stay. Jog click or Capture cuts (with a short fade
  at each cut), Back leaves everything as it was, Undo brings the cut back. The
  rest of the reel moves up and its markers with it; in Divide mode the
  divisions become markers.
* **Trim Key Noise** (new in 0.12, LOOP page): the click of the buttons you
  press to start and stop is not kept. 50 – 500 ms at the start of a recording
  are skipped and the same at the end are taken off a new splice; on an
  overdub, the last ones get back what was there before. Only when you press:
  a start or stop on a clock tick (Record Sync) or at the end of a Record
  Length is left alone.
* **Input Gate** (new in 0.13, LOOP page, default -60 dB): below the
  threshold the input fades, 40 dB down 6 dB under it, after a short hold,
  so the hiss of the microphone or of a quiet line does not ring on in the
  reverb and the heads. Off, -70, -60, -50, -40 dB.
* **Clock**: internal BPM, Move's transport, or MIDI clock, divided from 1/16 to a
  bar. A tick steps to the next gene (*Gene Shift*) or makes the start point glide
  through the splice (*Time Stretch*); *Auto* uses Gene Shift up to Morph 2/1 and
  Time Stretch above. *Record Sync* starts and stops recording on the next tick.
* **Save**: the reel is written as a 32-bit float stereo WAV with cue markers into
  `UserLibrary/Samples/Heimat/`, at the Move rate or at 48 kHz, atomically (temp
  file, then rename).
* **Heimat remembers its settings** (and the last reel file) between sessions, in
  `/data/UserData/schwung/heimat/state.json`, two seconds after the last change.

## Reading the cloud

The MICRO page shows what the engine is producing, so you can steer by ear and
by number:

* **Gene duration** in milliseconds, tagged *CLICK* below 2 ms (a click whose
  colour still changes with the material), *GRAIN* up to 40 ms (the source loses
  its identity) and *SOUND* above (the source stays recognisable).
* **Density** in genes per second, tagged *RHYTHM* (below 15), *FLUTTER* (15–25),
  *FLOW* (25–50), *TEXTURE* (50–100) and *MASS* (above 100).
* **Fill factor** — density × duration: *SPARSE* below 0.5 (more silence than
  sound), *COVERED* around 1, *PACKED* above (overlapping genes). Morph is, in
  effect, a fill-factor control.

These thresholds follow Curtis Roads' observations on granular textures (see
References); they are guides for listening, not hard limits.

## The surface

The screen is laid out like a hardware panel: the splice window (`S03/08`), two
direction windows with the Morph state between them, and one cell per encoder
underneath. The 16 step LEDs show the splices in colour (the selected one white)
and the left / right arrows light as reverse / forward windows.

| Control | Action |
|---|---|
| **Track 1** | PLAY, again MICRO, again MICRO 2 (the sound of the genes) |
| **Track 2** | REEL (marker editing), again SETUP 1, again SETUP 2 (the reel and the instrument) |
| **Track 3** | REC / CLOCK, again LOOP (recording) |
| **Track 4** | EQ, then HEADS, HEADS 2, REVERB, REVERB 2 (the effects) |
| **Shift + Track 4** | Straight to the REVERB page (again: EQ) |
| **Shift + Track 1** | MOD 1 (LFO 1, LFO 2), again: MOD 2 (Envelope) |
| **Hold Track 1–3 + turn a knob** | Route LFO 1, LFO 2 or the Envelope to that knob's control: the depth shows as a percentage while you turn (Shift for fine steps), back to 0 removes it. Modulated cells carry a flag on their left edge. The page changes only if you let go without turning |
| **Hold Track 1–3 + Delete** | Remove every route of that modulator |
| **Hold Track 1–3 + touch a knob** (without turning) | That route swings both ways around the knob, or pushes one way only |
| **Hold Undo** | TEMP: change anything (knobs, pads, routes), let go and it all comes back. A plain tap of Undo still undoes |
| **Shift + Undo** | TEMP stays on until you press Undo again |
| **Hold Delete + turn or touch a knob** | That control goes back to its starting value; held alone, Delete clears nothing |
| **Shift + Track 3** | Straight to the HEADS page |
| **Knobs 1–8** | The eight cells of the page. Turn or touch: name and value appear in place of the cells; Shift for fine steps |
| **Record** | Record over the current splice; again to stop. With Trim Key Noise on, the trim counts from when you let go of the key |
| **Shift + Record**, **Sample** | Record into a new splice |
| **Capture** | Drop a splice marker at the playhead (PLAY) or at the cursor (REEL) |
| **Shift + Capture** | TRIM the selected splice (knob 1 start, knob 2 end, knob 3 zoom; jog click or Capture cuts, Back cancels) |
| **Jog** | REEL: move the cursor (Shift = fine); click adds a marker. Elsewhere: choose the splice |
| **Delete** | Tap: delete the marker under the cursor, or join the current splice with the next. Shift + hold 2 s: new empty reel. (Clear all markers is in the Menu) |
| **Undo** | Tap: undo the last marker edit, new-splice recording or trim. Hold: TEMP |
| **Copy** | Auto-splice on transients (sensitivity on the REEL page) |
| **Steps 1–16** | Select a splice (banks of 16 follow the selection) |
| **Pads** | Follow Pad Mode. *Pitch* (new in 0.17) is a piano of two octaves: in each pair of rows the lower row holds the white keys from C to C (lit light), the row above the black keys between them (lit dark), the other pads off; the bottom left pad is the C of the Root Note's octave. *Pitch 4ths* is the layout of before, rows a fourth apart. *Splice* and *Drone* as before. On the REEL page a pad plays its splice while held |
| **Left / Right** | Previous / next splice. **Up / Down**: octave (Pitch) or splice bank |
| **Play** | Play gate on / off |
| **Loop** | Clock on / off. **Shift + Loop** cycles the source: Internal, Move, MIDI |
| **Mute** | Mute the output |
| **Menu** | Load WAV · New empty reel · Save reel · Save patch · Load patch · Init patch (click twice) · Auto-splice · Clear all markers · Undo · Clear heads · Trim splice · Normalize splice · Normalize reel · About / DSP load (version, Heimat's share of each audio block, blocks over time) |
| **Shift + Back** | Leave Heimat |

REEL page knobs: **SPLC** (splice), **STRT / END** (move the markers around the
selected splice), **ZOOM**, **SENS** (transient sensitivity), **DIV** (divide into
N equal splices, applied when you stop turning), plus Gene-Size and Slide.

MICRO page knobs: **ENV**, **SCAT**, **SPRD**, **WIDE**, **THR**, **SEL**, **INTV**
(Spread Intervals) and **GREV** (Gene Reverse); Gene-Size and Morph stay on PLAY.
MICRO 2: **PATT** (Pattern), **SEED**, then Scatter, Spread, Intervals, Gene
Reverse, Width and the envelope again, with one box per gene of the cycle.

MOD 1: **SHP**, **RATE**, **SYNC**, **RST** for LFO 1, then the same for LFO
2, with each source drawn as a moving trace and the number of controls it
drives. MOD 2: **ATK**, **DCY**, **MODE**, **TRIG** (Envelope) and **MRST**
(Restart Mods On Clock).

LOOP (Track 3 twice): **LEN** (Record Length), **AFTR** (After Recording),
**KEYS** (Trim Key Noise), **SYNC**, **SOS**, **SRC** (Record Source), **BPM** and
**GATE** (Input Gate), with the bars filling while you record.

SETUP 1 (Track 2 twice) and SETUP 2 (three times): pads, play gate, notes,
splice source, Divide, the Morph chord, 48 kHz saving, Mute and Volume.

Each effect has its own page. EQ (Track 4): **LOW**, **MID**, **FREQ**,
**HIGH**, then **MIX** (to the heads), **REV** (to the reverb), **RFX** (record
through FX) and **VOL**, with the EQ curve. HEADS and HEADS 2 follow. REVERB
(**Shift + Track 4**, or Track 4 four times): **REV** (mix), **SIZE**, **PRE**,
**DCAY**, **ABSB**, **DPTH**, **SPD**, **TILT**, with the space drawn above.
REVERB 2: **RVRS**, **PRE**, **SIZE**, **DCAY**, **ABSB**, **TILT**, **REV**,
**RFX**.

Encoders: a slow turn moves a control by 1/400 of its range per click (Shift:
1/2000), turning fast multiplies that by up to 4; choices and small whole
numbers move one step every two clicks, so they do not skip; BPM and notes move
one per click.

Turning or touching a knob replaces the cells at the bottom of the screen with
that parameter's name, value and a wide bar for as long as you turn (or keep
the finger on it), then the cells come back. The waveform is never covered;
messages and the Delete-hold confirmation use the same strip.

### Schwung's own effects

Heimat's effects are built in, but you can also use the audio effects already
installed in Schwung:

Heimat's output joins the Move mix before **Master FX**, so the effects you
load in Schwung's Master FX (up to eight in a row) process Heimat too, together
with the rest of the Move.

Heimat does not load other modules' effects inside itself. Schwung already hosts
effects in Master FX, and a module that loaded other
modules' code would depend on their internals and on host details that can
change between Schwung versions; using Schwung's own FX positions is the stable
way.

## Pad modes

* **Pitch** (default): notes set the playback speed at 1 V/octave around *Root
  Note*; the key is the Play gate. Monophonic, last note wins, legato.
* **Splice**: each pad selects and plays one splice.
* **Drone**: plays continuously; any pad restarts it from the Slide point.

**Play Gate**: *Classic* lets the gene in progress finish after the key is
released, *Momentary* stops with the key, *Trigger Loop* restarts at every key and
never stops.

## Browser editor

Heimat ships a `web_ui.html` that schwung-manager shows in its Remote UI
(`http://move.local:7700`, *Remote UI*), under the **Tool** tab while Heimat
runs. The pop-out
button opens it in a window of its own, also on a phone.

* Changes in the browser reach the Move at once, and knobs turned on the Move
  move in the browser.
* Heimat also sends the live view: the whole reel with its splice marks,
  the genes as they read, the record head, the in and out levels and the
  cloud readings (gene length, density, fill factor). Click a splice to select
  it, drag a mark to move it, double-click to add or remove one. Play, Record,
  New splice, Undo, Save, Auto-splice, Divide now and Clear markers are there
  too.
* The Modulators panel draws each LFO as one cycle of its shape, with a
  cursor where it is now, and the Envelope as its attack and decay with its
  level. Routes are added, set and removed there too.
* Patches: pick a slot under Play, then Save patch, Load patch or Init patch
  (replacing a full slot and Init ask for a second click).
* The EQ curve is the exact response of the three filters; drag its points.
  The reverb shows its pre-delay, first reflections and tail, and what Depth does to it.
* Knobs: drag up and down (Shift for fine), mouse wheel, arrow keys, Home and
  End; double-click resets.
* The look: a black panel with cream silkscreen and line drawings, typed notes
  taped on it, the reel drawn as a spiral. Acid green is what is alive (genes,
  values), magenta the cuts and recording. The name HEIMAT is set in Monoton
  (SIL Open Font License), whose letters are made of parallel lines like the
  tracks of a tape; labels in Syne, notes in Courier Prime. The fonts load from
  Google Fonts; without a connection the page falls back to system fonts.

How it talks to the Move: the page uses Schwung's `schwung-remote-api.js` and
reads and writes `overtake_dsp:<key>`. For the Tool tab Heimat answers `module_id`, `rui_poll`
(`rev:on:tick:bpm`, the rev moving about 25 times a second while something
sounds, still otherwise) and `state`: a flat JSON object with the parameters,
then `rev` and the live keys starting with `v_` (`v_pk` is a 256-column
overview of the reel, `v_mk` and `v_gp` are comma lists of markers and gene
positions). The editor needs a recent Schwung with Remote UI module panels and
the Tool tab; it was built against Schwung 1.9.

Opened outside Schwung (for example from the manual's site) the editor runs
as a demo on a made-up reel.

## Heimat in the browser, without a Move

New in 0.16. `docs/play/index.html` is one self-contained page that plays
Heimat: the same engine (`src/dsp/heimat.c`) built as WebAssembly, run by an
audio worklet, with the browser editor as its face. Published with GitHub
Pages it lives at <https://cairndebil.github.io/schwung-heimat/play/>; it
works in Safari on iPhone and iPad (iOS 15 or later), and in Chrome, Edge and
Firefox on a computer.

The page opens on the **player** (new in 0.16.1), the Move's surface for a
hand, in portrait or landscape:

* **The reel** stays in view at the top: splices, markers, the genes, the
  record head. Tap a splice to select it. Touching a knob shows its name and
  value large in the top bar, so the reel stays in view (0.17). On the FX
  pages the reel's place shows the effect: the EQ curve with its three bands
  and the frequencies, the heads on the tape with their echoes fading by the
  feedback (reversed heads in magenta), the reverb's pre-delay, space and
  tail.
* **TRIM** (REEL tab, second page; 0.17): the selected splice with two handles
  to drag (or knobs IN, OUT and ZOOM). While you trim you hear only what will
  stay; *Cut* cuts, *Cancel* or leaving the page keeps everything; Undo brings
  a cut back.
* **Five tabs** stand for the Track buttons: PLAY (PLAY, MICRO, MICRO 2),
  REEL (REEL, SETUP 1, SETUP 2), REC (REC, LOOP), FX (EQ, HEADS, HEADS 2,
  REVERB, REVERB 2) and MOD (MOD 1, MOD 2). Tap the open tab again for its
  next page, as on the Move, or pick a page by name below the tabs.
* **Eight knobs**, the encoders, with the Move's pages and labels: drag up or
  down (or sideways). *Shift* gives fine steps; a double tap puts the control
  back where it starts.
* **The bar**: *Shift* (tap to latch, hold for a moment), *LFO1*, *LFO2* and
  *ENV* (hold one and turn a knob: that modulator's depth, the percentage on
  the reel; hold and tap a knob: both ways or one way; hold and tap Undo: clear
  its routes), *Play*, *Record* (Shift: into a new splice; Trim Key Noise
  counts from the release, a tap on the glass is heard too), *Marker* (Shift:
  join with the next splice) and *Undo* (hold it while changing things: they
  come back when you let go; Shift + Undo keeps TEMP on).
* **Thirty-two pads**, four rows of eight in the Move's layout and colours,
  following Pad Mode (the *PADS* button cycles Pitch, Splice, Drone and 4ths;
  − and + change the octave). Pitch is a piano: white keys light, black keys
  dark. On the REEL page they pick splices and play them while
  held, as on the Move. Several fingers at once.
* **The menu** (☰): load a sound (a WAV keeps its cue markers as splices;
  anything else the browser can open — AIFF, MP3, M4A, CAF, FLAC — is decoded;
  up to 2.9 minutes), Normalize splice or reel, the input (microphone or interface: use headphones),
  save the reel (Save to Files on an iPhone, a download on a computer),
  auto-splice, a new empty reel, clear markers, the patches (16 slots and
  Before Init, Save or Load, Init with a second tap, export and import as one
  JSON file) and **the full editor**, every control at once; a button brings
  you back to the player.
* **Start**: browsers only make sound after a tap. On an iPhone Heimat plays
  with the silent switch on too, on recent versions of iOS; if you hear
  nothing, check the volume and the switch.
* **Settings, patches and reels** stay in this browser (IndexedDB): reopen the
  page and the last reel and sound come back. Patch files use the same format
  as on the Move.
* A MIDI controller plays it where the browser has Web MIDI (Chrome, Edge;
  not Safari).

What the Move's hardware did is missing: there is no clock from the Move
(Clock Source *Internal* or *Off*), and no 128×64 screen (the editor shows
everything). The audio is processed in blocks of 128 frames at the
browser's rate (48 kHz on an iPhone; loaded files are resampled).

How it is built: `scripts/build_wasm.sh` compiles the engine with clang for
`wasm32` (no Emscripten): `src/wasm/libc.c` is the small C library it needs,
with a file system in memory that the page fills and reads. On the Move the
worker jobs (loading, saving, trimming) run on a thread; here the worklet
runs them between blocks (`heimat_wasm_poll`), so loading a long file can
leave a short gap in the sound. `src/wasm/engine.js` and `processor.js` are
the worklet; `src/web/standalone.{js,css,html}` stand in for the Move's
remote connection and add the start, the files, the storage and the
microphone; `src/web/player.{js,css,html}` is the player. The player takes the
parameter table, the pages and the readings from the Move's own UI: the
parts of `src/ui.js` marked `@player-shared` are copied in, so a page or a
label changed for the Move changes on the phone too.
`scripts/gen_standalone.py` puts it all into `docs/play/index.html`.

## Beta

Version 0.17.0 brings the piano on the pads, the input gain without steps up
to +36 dB, Normalize, and in the player the effects drawn in the reel's
place, TRIM with handles and the readout above the reel. 0.16.1 gave Heimat
in the browser a face made for the phone, the player; 0.16.0 added Heimat in the browser (`docs/play`), without a Move; on
the Move nothing changes but a new `patch_rescan` command. Version 0.15.0
followed the first beta of 0.14: the pages grouped by Track
(Track 1 the genes, Track 2 the reel and setup, Track 3 recording, Track 4
the effects), two LFOs and the Envelope in place of Wave, Random and Follow,
patches with Init, Trim Key Noise counted from the release of the key, Delete
held alone no longer clearing markers, and the editor drawing each LFO as its
shape. 0.14.0 brought the basic gestures for playing live: TEMP on Undo,
Delete + knob back to the start value, a polarity for each route, the live
value on modulated cells and a DJ filter. 0.13.0 cleaned up the noise of the effects: the reverb's modulation
bends pitch smoothly and never faster than about 1%, the shimmer feeds back
only the band that sings, the Wear of the heads never lifts the loop's own
noise, and an Input Gate keeps the hiss of the input out of the effects.
0.12.1 tidied the editor (trim controls under the reel, a cleaner
Reverb panel). 0.12.0 added trimming: a splice can be cut to the part you want, and
the noise of the buttons at the start and end of a recording can be left out.
0.11.0 added four modulators (Wave, Random, Follow, Envelope), routed
by holding a Track button and turning a knob. 0.10.0 added Pattern (repeatable chance for the genes) and the looper
tape (fixed lengths, overdub straight after, a write head at Vari-Speed).
0.9.0 made Heimat Solo simply Heimat and suspended the track-slot module. 0.8.0
brought what the first beta on real
Moves asked for: calmer encoders, a Gene-Size curve with more room for long
genes, each effect on its own page, the old delay removed and a new reverb. [BETA.md](BETA.md) is the test sheet (in Italian:
[BETA.it.md](BETA.it.md)); report what you find with the *Beta report*
issue form. [CHANGELOG.md](CHANGELOG.md) lists what changed in each version.

Parameter keys are frozen: none is renamed or removed and no choice loses
options, so saved sessions keep working
(`tests/fixtures/params_0.15.0.txt`, checked by the tests). The exceptions:
in 0.8.0 the six `dly_*` keys of the old delay were retired, and in 0.15.0 the
nine keys of Random, Follow and the Vari-Speed overdub head
(`tests/fixtures/retired_0.15.0.txt`); in older sessions they are simply
ignored, and routes from Wave and Envelope carry over to LFO 1 and the
Envelope. A saved state from
an older version opens with its own values, and controls it does not know start
at their default. The saved state carries `"state_format": 1`.

## Install

The ready-made packages are on the
[releases page](https://github.com/CairnDebil/schwung-heimat/releases):
download `heimat-solo-module.tar.gz` (the file keeps its old name, so it
updates an installed Heimat Solo) and add it in Schwung Manager as below. To
build it yourself instead:

Requirements: a Move with Schwung (1.7.3 or later), and Docker (or an
`aarch64-linux-gnu-` toolchain) to build.

```bash
bash scripts/build.sh      # -> dist/heimat-solo-module.tar.gz
bash scripts/install.sh    # SSH to move.local
```

Or install the tarball from Schwung Manager (`http://move.local:7700`,
*Modules*, custom module). Restart the Move afterwards: Heimat opens from
Schwung's module menu like other takeover modules. If you had the old
track-slot Heimat installed, it stays in the sound generators until you remove
it.

For the input, use headphones or a line-in cable: with the built-in speakers on
  the microphone hears the speakers, and Schwung may mute the input to avoid
  feedback.

## Design notes and estimates

Choices made by ear rather than measured: the knob positions of the Morph stages
and the length of the gaps, the Vari-Speed curve below the original speed, the
envelope constants (Gauss width, the −40 dB end of Expodec), the overlap level
compensation (1/√n), the transient detector, how far Time Stretch moves per tick,
the range of Scatter (± half the splice, ± the spacing), the effect ranges and
curves (shelf frequencies, reverb line lengths, the Size, Decay, Absorb,
Speed and Tilt curves, the depth of the chorus and of the wandering), the EQ picture (an approximation, not the exact response), and the screen font (the
layout assumes 8-pixel text rows, as in other takeover modules).

Not included: control-voltage style outputs and audio-rate phase modulation.

## Manual and editor demo online

`docs/` is a static site: `index.html` is the manual, `editor.html` a copy of
the editor that runs as a demo, `play/` Heimat in the browser. On GitHub: *Settings*, *Pages*, *Deploy from a
branch*, branch `main`, folder `/docs`. The manual is then online at
<https://cairndebil.github.io/schwung-heimat/> and the editor demo at
<https://cairndebil.github.io/schwung-heimat/editor.html>, Heimat to play at
<https://cairndebil.github.io/schwung-heimat/play/>.

`scripts/gen_web.py` keeps both in step with the engine: it reads the parameter
table from `src/dsp/heimat.c`, writes it into the editor and into the manual's
parameter reference, and copies the editor to `docs/editor.html`. The build
runs it; the tests check that nothing is out of date.

## Test

```bash
bash scripts/test.sh               # SAN=1 for AddressSanitizer + UBSan, SCREENS=1 for PNG screenshots
```

On GitHub every push runs all of this, also with the sanitizers, and builds the
module for ARM64 (`.github/workflows/ci.yml`); the tarballs are kept as a
download of the run. A tag `vX.Y.Z` publishes a release with the notes from
CHANGELOG.md, as a pre-release while the version starts with 0.

* **DSP**: loader formats and markers, resampling,
  pitch, Vari-Speed, Organize, Splice mode, Slide, Gene-Size, Morph stages, play
  modes, reel swaps under load, loading without stalling the audio, recording into
  a new splice and undo, recording over a splice from the input, empty-reel
  recording and input gain, Sound-on-Sound, clock-synced recording, manual markers,
  waveform peaks, saving and re-reading WAVs with markers (also at 48 kHz),
  transient detection, Gene Shift and Time Stretch from all three clocks, the
  2.9-minute limit, settings restored in a new session, and the Micro tools:
  envelope shapes and their symmetry, Scatter in time and position, Spread,
  Width, selective granulation, and the duration / density / fill-factor figures
  checked against the audio; the effects: bit-exact output when they are back at
  zero, the three EQ bands measured on noise, the reverb (pre-delay timing,
  later and longer answers from a bigger Size, Decay holding forever at the
  top, Tilt, shimmer adding the octave above, everything at maximum staying
  bounded, Reverse), reverb tail length, damping and stereo, stability with everything at maximum, and recording through the
  effects; the browser link (flat `state`, `rui_poll` still
  when idle and moving while it plays, live keys ignored when a state is
  applied); the heads: timing of two heads, Chain against Own, backwards
  heads (an attack comes back as a swell), Rise and Fall measured an octave
  away, Freeze holding the tape and ignoring new input, Clear, every wear and
  routing at full feedback without NaN or runaway, cost at full load, and
  stopping at Mix 0. The EQ test now runs fixed noise straight through the
  effects, so it is exact. Gene Reverse (the share of backward genes at 0, 50
  and 100%, and that they really read backwards) and Spread Intervals (only the
  allowed intervals, and by ear: a 440 Hz reel in Octaves sounds at 220, 440
  and 880 Hz with nothing in between). Compatibility: the frozen keys of 0.7.0 (minus the retired delay) and 0.8.0,
  sessions saved by 0.5.0, 0.6.0 and 0.7.0 (`tests/fixtures/`), states from a
  later version with unknown keys. The load meter.
  Checks on wall-clock time only report, without failing, on CI machines (`CI`
  set), with sanitizers, or with `HEIMAT_LAX_TIMING=1`.
* **Heimat in the browser**: the WebAssembly engine in Node
  (`tests/wasm_test.mjs`: starting, loading a WAV with its cues from the file
  system in memory, playing, effects and routes, recording from the input,
  saving a reel and numbering the next, patches and settings written and read
  back by a new engine, 48 kHz, time per block), and `docs/play` in Chromium
  with a fake microphone (`tests/play_test.mjs`: Start, loading from the
  menu, a held pad sounding and its colour, knobs dragged and reset with a
  double tap, the tabs and pages, an LFO held and routed with its percentage
  on the reel, Play, Marker, Undo and TEMP, saving and downloading the reel,
  the input, patches, Init, the full editor and back, everything back after
  a reload, and the layout on an iPhone in Safari and full screen, an iPhone
  SE, landscape and a computer). Needs clang with the `wasm32` target
  and `wasm-ld` (packages `clang` and `lld`); without them the engine is not
  rebuilt.
* **Browser editor and manual** (Playwright with Chromium; skipped without
  it): the editor as a demo and as Heimat in the Tool tab fed with the `state`
  that the real DSP produced; knobs by mouse and
  keyboard, choices, the EQ points, splice selection and marker dragging on the
  reel, transport and the two-click Clear markers, updates coming back from
  the Move, a phone-sized screen with no sideways scrolling, the light theme;
  the manual's generated table, page tabs, control map and genes lab.
* **UI** (Node 18+): the real `src/ui.js` against a fake host — pages, knobs,
  touch, pads in each mode, transport, markers, Delete hold, menu, file browser,
  save message, LEDs, the MICRO page, the EQ and REVERB pages, the encoders, the knob readout (never over
  the waveform, gone shortly after the last turn), the About / DSP load screen
  and its version against `module.json`, exit. `docs/screens/` holds the screenshots.

## References

* Curtis Roads, *Microsound*, MIT Press, 2001 — time scales of music, grain
  envelopes, synchronous and asynchronous granulation, density and fill factor,
  micromontage, granulation of sampled sound.

## Licence

MIT — see `LICENSE` and `NOTICE`. Heimat is and will stay fully open source.
