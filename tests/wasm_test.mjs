/* Heimat in the browser: the WebAssembly engine, run in Node the way the
 * audio worklet runs it. Builds nothing: run scripts/build_wasm.sh first. */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'src/wasm/engine.js'), 'utf8'));
const wasmPath = path.join(root, 'build/wasm/heimat.wasm');
let fails = 0, oks = 0;
function check(c, msg) { if (c) { oks++; console.log('  [ok] ' + msg); } else { fails++; console.log('  [FAIL] ' + msg); } }

const mod = new WebAssembly.Module(fs.readFileSync(wasmPath));
const SR = 44100;
const written = [];
function engine(sr = SR) { const e = new HeimatEngine(mod, sr, (p) => written.push(p)); e.create(''); return e; }
function blocks(e, n, frames = 128) { let sum = 0, cnt = 0, peak = 0; for (let b = 0; b < n; b++) { const o = e.render(frames); for (let i = 0; i < o.length; i++) { const v = o[i] / 32768; sum += v * v; cnt++; if (Math.abs(v) > peak) peak = Math.abs(v); } if (b % 2 === 0) e.poll(); } return { rms: Math.sqrt(sum / Math.max(1, cnt)), peak }; }
function settle(e) { for (let i = 0; i < 200; i++) { if (!e.poll()) { e.render(128); if (i > 20) break; } else e.render(128); } }
/* a WAV: 3 tones of 1 s, 16-bit stereo, with two cue markers */
function makeWav(sr = SR) {
  const secs = 3, n = sr * secs, data = Buffer.alloc(n * 4);
  const fq = [220, 330, 440];
  for (let i = 0; i < n; i++) { const s = Math.round(0.5 * 32767 * Math.sin(2 * Math.PI * fq[Math.floor(i / sr)] * i / sr)); data.writeInt16LE(s, i * 4); data.writeInt16LE(s, i * 4 + 2); }
  const fmt = Buffer.alloc(24); fmt.write('fmt ', 0); fmt.writeUInt32LE(16, 4); fmt.writeUInt16LE(1, 8); fmt.writeUInt16LE(2, 10); fmt.writeUInt32LE(sr, 12); fmt.writeUInt32LE(sr * 4, 16); fmt.writeUInt16LE(4, 20); fmt.writeUInt16LE(16, 22);
  const cue = Buffer.alloc(12 + 2 * 24); cue.write('cue ', 0); cue.writeUInt32LE(4 + 2 * 24, 4); cue.writeUInt32LE(2, 8);
  [sr, 2 * sr].forEach((pos, k) => { const o = 12 + k * 24; cue.writeUInt32LE(k + 1, o); cue.writeUInt32LE(pos, o + 4); cue.write('data', o + 8); cue.writeUInt32LE(pos, o + 20); });
  const dh = Buffer.alloc(8); dh.write('data', 0); dh.writeUInt32LE(data.length, 4);
  const body = Buffer.concat([Buffer.from('WAVE'), fmt, cue, dh, data]);
  const riff = Buffer.alloc(8); riff.write('RIFF', 0); riff.writeUInt32LE(body.length, 4);
  return new Uint8Array(Buffer.concat([riff, body]));
}

console.log('\n1. Avvio e silenzio');
const e = engine();
settle(e);
check(e.get('module_id') === 'heimat-solo', 'il motore risponde (module_id)');
check(/state=2/.test(e.get('reel_info')), 'parte con una bobina vuota caricata');
check(blocks(e, 50).peak === 0, 'senza bobina e senza ingresso: silenzio');
const st = JSON.parse(e.get('state'));
check(st.v_sr === SR && 'v_pk' in st && 'gene_size' in st, 'lo stato per l\'editor e\' JSON valido, con i parametri e la vista');

console.log('\n2. Caricare un WAV dalla memoria');
check(e.putFile('/in/tones.wav', makeWav()), 'il file entra nel file system in memoria');
e.set('sample_path', '/in/tones.wav');
settle(e);
const ri = e.get('reel_info');
check(/frames=132300/.test(ri) && /markers=2/.test(ri) && /splices=3/.test(ri), 'caricato: 3 s, i due cue diventano tre splice (' + ri + ')');
e.set('play_latch', 1);
e.midi(0x90, 60, 100);
const on = blocks(e, 200);
check(on.rms > 0.02 && on.peak < 1, `con un pad suona (rms ${on.rms.toFixed(3)}, picco ${on.peak.toFixed(2)})`);
e.midi(0x80, 60, 0); e.set('play_latch', 0);

console.log('\n3. Parametri, matematica, effetti');
e.set('rev_mix', '0.6'); e.set('rev_size', '0.8'); e.set('hd_mix', '0.5'); e.set('gene_size', '0.4'); e.set('mod_set', '0 morph 0.5');
check(e.get('rev_mix') === '0.6000' && /morph:0:0.500/.test(e.get('mod_routes')), 'set e get dei parametri e dei percorsi');
e.midi(0x90, 64, 100);
let fx = blocks(e, 600);
check(Number.isFinite(fx.rms) && fx.rms > 0.01 && fx.peak <= 1, `riverbero, testine e modulatori: suono finito e vivo (rms ${fx.rms.toFixed(3)})`);
e.midi(0x80, 64, 0);
const s2 = JSON.parse(e.get('state'));
check(Math.abs(s2.v_bpm - 120) < 0.5 && s2.v_mph.split(',').length === 2, 'tempo e fasi degli LFO nello stato');

console.log('\n4. Registrare dall\'ingresso');
const r = engine(); settle(r);
r.set('rec_source', 1); r.set('rec_toggle_new', 1);
for (let b = 0; b < 300; b++) { const inp = r.input(128); for (let i = 0; i < 128; i++) { const v = Math.round(0.4 * 32767 * Math.sin(2 * Math.PI * 440 * (b * 128 + i) / SR)); inp[i * 2] = v; inp[i * 2 + 1] = v; } r.render(128); if (b % 4 === 0) r.poll(); }
r.set('rec_toggle_new', 1); settle(r);
const rr = JSON.parse(r.get('state'));
check(rr.v_fr > SR * 0.7 && rr.v_ns >= 1, `circa 0,87 s registrati (${rr.v_fr} campioni, ${rr.v_ns} splice)`);

console.log('\n5. Salvare la bobina');
written.length = 0;
e.set('save_reel', 'auto');
settle(e);
const saved = written.find((p) => /^\/saved\/heimat_\d+\.wav$/.test(p));
const wav = saved && e.getFile(saved);
check(!!wav && String.fromCharCode(...wav.subarray(0, 4)) === 'RIFF' && wav.length > 132300 * 2, 'salvata come WAV in /saved (' + saved + ')');
const sinfo = e.get('save_info');
check(/^2\|\/saved\/heimat_001\.wav/.test(sinfo), 'save_info: salvata (' + sinfo + ')');
e.emptyFile(saved); e.set('save_reel', 'auto'); settle(e);
check(written.some((p) => p === '/saved/heimat_002.wav'), 'la seconda prende il numero dopo, anche con la prima tolta dalla memoria');

console.log('\n6. Patch e impostazioni');
written.length = 0;
e.set('patch_save', 3); settle(e);
check(written.includes('/data/patches/03.json'), 'la patch e\' scritta in /data/patches/03.json');
const pj = new TextDecoder().decode(e.getFile('/data/patches/03.json'));
check(/"patch":1/.test(pj) && /"rev_mix":0.6/.test(pj), 'e contiene il suono');
e.set('rev_mix', '0'); e.set('patch_load', 3); settle(e); blocks(e, 4);
check(e.get('rev_mix') === '0.6000', 'Load patch la riporta');
for (let i = 0; i < 260; i++) { e.render(128); e.poll(); }
check(written.includes('/data/state.json') || written.includes('/data/heimat_state.json') || written.some((p) => /^\/data\/[^/]+\.json$/.test(p)), 'le impostazioni si salvano da sole in /data (' + written.filter((p) => !p.includes('patches')).join(' ') + ')');
const stateFile = written.find((p) => /^\/data\/[^/]+\.json$/.test(p));
const sj = stateFile && e.getFile(stateFile);
/* a new engine that starts with those files: the settings come back */
const e2 = new HeimatEngine(mod, SR, () => {});
e2.x.hm_io();
const e2files = [[stateFile, sj], ['/data/patches/03.json', e.getFile('/data/patches/03.json')]];
for (const [p, b] of e2files) if (p && b) e2.putFile(p, b);
e2.create(''); settle(e2); blocks(e2, 4);
check(e2.get('rev_mix') === '0.6000' && e2.get('patches') === '3', 'riaperto con quei file: tornano le impostazioni e la patch');

console.log('\n7. Altre frequenze');
const e48 = engine(48000); settle(e48);
e48.putFile('/in/t.wav', makeWav(44100)); e48.set('sample_path', '/in/t.wav'); settle(e48);
check(/resampled=1/.test(e48.get('reel_info')) && /sr=48000/.test(e48.get('reel_info')), 'a 48 kHz un WAV a 44,1 viene ricampionato');
e48.midi(0x90, 60, 100); const o48 = blocks(e48, 200);
check(o48.rms > 0.02, 'e suona');

console.log('\n8. Tempo per blocco (indicativo)');
const t0 = performance.now();
e.midi(0x90, 60, 100); e.set('scatter', '0.8'); e.set('morph', '0.9');
for (let i = 0; i < 3000; i++) e.render(128);
const per = (performance.now() - t0) / 3000;
check(per < 2.9 * 0.5, `un blocco di 128 campioni in ${per.toFixed(3)} ms (il tempo reale e' 2,9 ms)`);

console.log(fails ? `\nESITO: FALLITO (${oks} controlli superati, ${fails} falliti)` : `\nESITO: TUTTO OK (${oks} controlli superati, 0 falliti)`);
process.exit(fails ? 1 : 0);
