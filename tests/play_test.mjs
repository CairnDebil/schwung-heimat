// Heimat in the browser (docs/play/index.html): the whole instrument in
// Chromium, through a local server, with a fake microphone. What an iPhone
// does differently (the audio session, Share) is not covered here.
//
//   node tests/play_test.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const shots = process.env.SCREENS === '1' ? path.join(root, 'docs/screens') : null;
let fail = 0, pass = 0;
function check(ok, msg) { console.log(`  [${ok ? 'ok' : 'FAIL'}] ${msg}`); ok ? pass++ : fail++; }

/* a WAV: 3 tones of 1 s with two cue markers */
function makeWav(sr = 44100) {
  const n = sr * 3, data = Buffer.alloc(n * 4), fq = [220, 330, 440];
  for (let i = 0; i < n; i++) { const s = Math.round(0.5 * 32767 * Math.sin(2 * Math.PI * fq[Math.floor(i / sr)] * i / sr)); data.writeInt16LE(s, i * 4); data.writeInt16LE(s, i * 4 + 2); }
  const fmt = Buffer.alloc(24); fmt.write('fmt ', 0); fmt.writeUInt32LE(16, 4); fmt.writeUInt16LE(1, 8); fmt.writeUInt16LE(2, 10); fmt.writeUInt32LE(sr, 12); fmt.writeUInt32LE(sr * 4, 16); fmt.writeUInt16LE(4, 20); fmt.writeUInt16LE(16, 22);
  const cue = Buffer.alloc(60); cue.write('cue ', 0); cue.writeUInt32LE(52, 4); cue.writeUInt32LE(2, 8);
  [sr, 2 * sr].forEach((pos, k) => { const o = 12 + k * 24; cue.writeUInt32LE(k + 1, o); cue.writeUInt32LE(pos, o + 4); cue.write('data', o + 8); cue.writeUInt32LE(pos, o + 20); });
  const dh = Buffer.alloc(8); dh.write('data', 0); dh.writeUInt32LE(data.length, 4);
  const body = Buffer.concat([Buffer.from('WAVE'), fmt, cue, dh, data]);
  const riff = Buffer.alloc(8); riff.write('RIFF', 0); riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

const page_ = fs.readFileSync(path.join(root, 'docs/play/index.html'));
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page_); });
await new Promise((res) => server.listen(0, '127.0.0.1', res));
const URL_ = `http://localhost:${server.address().port}/`;
const wavPath = '/tmp/heimat_play_tones.wav';
fs.writeFileSync(wavPath, makeWav());

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['microphone'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });   /* fonts: offline here */
const L = (k) => page.evaluate((k) => window.heimatEditor.L[k], k);
const S = () => page.evaluate(() => window.heimatStandalone.state);
async function until(fn, ms = 5000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await page.waitForTimeout(60); } return false; }

const ptr = (sel, type, x, y, id = 1) => page.evaluate(([sel, type, x, y, id]) => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: r.left + r.width / 2 + x, clientY: r.top + r.height / 2 + y }));
}, [sel, type, x, y, id]);
async function dragKnob(i, dy, id = 1) {
  const sel = `#plKnobs .pl-k:nth-child(${i + 1})`;
  await ptr(sel, 'pointerdown', 0, 0, id);
  for (let k = 1; k <= 5; k++) await ptr(sel, 'pointermove', 0, -dy * k / 5, id);
  await ptr(sel, 'pointerup', 0, -dy, id);
}
const PL = (k) => page.evaluate((k) => window.heimatPlayer.L[k], k);
const knobText = (i) => page.textContent(`#plKnobs .pl-k:nth-child(${i + 1}) .pl-k-v`);

console.log('\n1. Avvio');
await page.goto(URL_);
check(await page.isVisible('#sStart'), 'si apre con il pulsante Start');
if (shots) await page.screenshot({ path: path.join(shots, 'play_gate.png') });
await page.click('#sStart');
check(await until(async () => (await page.evaluate(() => window.heimatStandalone.running)) && (await PL('sr')) > 0 && !!(await S())), 'Start: il motore gira e il player riceve lo stato');
check(!(await page.isVisible('.sgate')) && await page.isVisible('#plPads') && !(await page.isVisible('#hPlay')), 'si vede il player, non l\'editor');
check(await page.$$eval('.pl-pad', (p) => p.length) === 32 && await page.$$eval('.pl-k', (k) => k.length) === 8 && await page.$$eval('.pl-tab', (t) => t.length) === 5, 'trentadue pad, otto knob, cinque tab');

console.log('\n2. Caricare un suono (menu)');
await page.click('#plMenuBtn');
check(await page.isVisible('#plMenu'), 'il menu si apre');
await page.setInputFiles('#plFile', wavPath);
check(await until(async () => (await PL('fr')) > 0 && (await PL('ns')) === 3, 8000), 'il WAV si carica: tre splice dai due cue');
check(!(await page.isVisible('#plMenu')) && /S01\/03|S0[123]\/03/.test(await page.textContent('#plSpl')), 'il menu si chiude, in alto S../03');

console.log('\n3. Suonare i pad');
await ptr('.pl-pad[data-i="0"]', 'pointerdown', 0, 0, 5);
check(await until(async () => (await L('out')) > 0.05, 3000), 'un pad tenuto: Heimat suona (livello ' + (await L('out')).toFixed(2) + ')');
check(await page.$eval('.pl-pad[data-i="0"]', (b) => b.classList.contains('on')), 'il pad tenuto si accende');
await ptr('.pl-pad[data-i="0"]', 'pointerup', 0, 0, 5);
check(await until(async () => (await L('out')) < 0.01, 4000), 'lasciato: torna il silenzio');
const kinds = await page.evaluate(() => [0, 1, 7, 8, 9, 10, 11, 12, 15, 16].map((i) => { const b = document.querySelector('.pl-pad[data-i="' + i + '"]'); return b.classList.contains('pk-w') ? 'w' : b.classList.contains('pk-b') ? 'b' : b.classList.contains('pk-gap') ? '-' : '?'; }).join(''));
check(kinds === 'www-bb-b-w', 'Pitch e\' un pianoforte: in basso i tasti bianchi, sopra i neri, gli spazi vuoti (' + kinds + ')');
check(await page.evaluate(() => [0, 7, 9, 10, 16].map((i) => window.heimatPlayer.padNote(i)).join()) === '60,72,61,63,72', 'le note: Do, Do sopra, Do#, Re#, e la fila dopo un\'ottava su');
const colW = await page.$eval('.pl-pad[data-i="0"]', (b) => getComputedStyle(b).backgroundColor), colB = await page.$eval('.pl-pad[data-i="9"]', (b) => getComputedStyle(b).backgroundColor);
const lum = (c) => { const [r, g, b] = c.match(/\d+/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
check(lum(colW) > 170 && lum(colB) < 50, `tasti bianchi chiari (${colW}), neri scuri (${colB})`);

console.log('\n4. Knob e pagine');
const g0 = (await S()).gene_size;
await ptr('#plKnobs .pl-k:nth-child(1)', 'pointerdown', 0, 0);
await ptr('#plKnobs .pl-k:nth-child(1)', 'pointermove', 0, -60);
check(await page.isVisible('#plRead') && /Gene-Size/.test(await page.textContent('#plReadT')), 'toccando un knob il nome e il valore compaiono in alto');
check(await page.evaluate(() => { const r = document.getElementById('plRead').getBoundingClientRect(), w = document.getElementById('plWave').getBoundingClientRect(); return r.bottom <= w.top + 1; }), 'e la forma d\'onda resta tutta visibile');
await ptr('#plKnobs .pl-k:nth-child(1)', 'pointerup', 0, -60);
check(await until(async () => (await S()).gene_size > g0 + 0.2), `trascinato in su: Gene-Size sale (${g0} -> ${(await S()).gene_size})`);
for (let k = 0; k < 2; k++) { await ptr('#plKnobs .pl-k:nth-child(1)', 'pointerdown', 0, 0); await ptr('#plKnobs .pl-k:nth-child(1)', 'pointerup', 0, 0); await page.waitForTimeout(60); }
check(await until(async () => Math.abs((await S()).gene_size) < 0.001), 'doppio tocco: torna al valore iniziale');
await page.click('.pl-tab:nth-child(4)');
check(/LOW/.test(await page.textContent('#plKnobs')) && (await page.getAttribute('.pl-sub:nth-child(1)', 'aria-pressed')) === 'true', 'FX: pagina EQ');
const acid = () => page.evaluate(() => { const c = document.getElementById('plWave'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] > 220 && d[i + 2] < 120) n++; return n; });
check(await acid() > 50, 'EQ: al posto della forma d\'onda la curva dell\'equalizzatore');
await dragKnob(0, 60); await page.waitForTimeout(150);
check(/LOW \+/.test(await page.evaluate(() => 'x')) || (await S()).eq_low > 3, 'alzando LOW la curva cambia (' + (await S()).eq_low + ' dB)');
await page.click('.pl-tab:nth-child(4)');
check(/SPAC/.test(await page.textContent('#plKnobs')) && (await page.getAttribute('.pl-sub:nth-child(2)', 'aria-pressed')) === 'true', 'FX ancora: HEADS, come Track 4 sulla Move');
check(await page.evaluate(() => window.heimatPlayer.ui.page) === 'HEADS', 'HEADS: le testine sul nastro al posto della forma d\'onda');
await page.click('.pl-sub:nth-child(4)');
check(/DCAY/.test(await page.textContent('#plKnobs')) && await page.evaluate(() => window.heimatPlayer.ui.page) === 'REVERB', 'la pillola REVERB apre il riverbero, con il suo disegno');
await dragKnob(0, 80);
check(await until(async () => (await S()).rev_mix > 0.2), 'REVERB, knob 1: il mix sale (' + (await S()).rev_mix + ')');
await page.click('.pl-tab:nth-child(5)'); 
check(/RATE/.test(await page.textContent('#plKnobs')), 'MOD: i due LFO');
await page.click('.pl-tab:nth-child(5)');
check(/ATK/.test(await page.textContent('#plKnobs')) && await page.$eval('#plKnobs .pl-k:nth-child(8)', (b) => b.classList.contains('none')), 'MOD ancora: Envelope, i knob vuoti non si vedono');
await page.click('.pl-tab:nth-child(1)');

console.log('\n4b. TRIM con le maniglie, Normalize, guadagno');
await page.click('.pl-tab:nth-child(2)'); await page.click('.pl-sub:nth-child(2)');
check(await page.isVisible('#plTrimBar') && /IN/.test(await page.textContent('#plKnobs')), 'REEL > TRIM: le maniglie e Cut / Cancel');
const sel0 = await PL('sel'), fr0 = await PL('fr');
await page.evaluate(() => { const c = document.getElementById('plWave'), r = c.getBoundingClientRect();
  const fire = (t, x) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 11, clientX: r.left + x, clientY: r.top + r.height / 2 }));
  fire('pointerdown', 4); fire('pointermove', r.width * 0.25); fire('pointermove', r.width * 0.4); fire('pointerup', r.width * 0.4); });
const tr = await page.evaluate(() => window.heimatPlayer.ui.trim);
check(tr && tr.a > tr.lo + (tr.hi - tr.lo) * 0.2, 'trascinando la maniglia d\'inizio si taglia l\'inizio (' + (tr ? Math.round((tr.a - tr.lo) / (tr.hi - tr.lo) * 100) : '?') + '%)');
await page.click('#plTrimCut');
check(await until(async () => (await PL('fr')) < fr0 - 0.2 * 44100, 5000), `Cut: la bobina si accorcia (${fr0} -> ${await PL('fr')})`);
check(!(await page.isVisible('#plTrimBar')) && await page.evaluate(() => window.heimatPlayer.ui.page) === 'REEL', 'e si torna a REEL');
await ptr('#plUndo', 'pointerdown', 0, 0); await ptr('#plUndo', 'pointerup', 0, 0);
check(await until(async () => (await PL('fr')) === fr0, 5000), 'Undo: torna intera');
await page.click('.pl-sub:nth-child(2)'); await page.click('.pl-tab:nth-child(1)');
check(!(await page.evaluate(() => window.heimatPlayer.ui.trim)), 'uscendo da TRIM senza Cut non si taglia niente');
await page.click('#plMenuBtn'); await page.click('#plNormS');
check(await until(async () => Math.abs((await L('pk') || 0)) >= 0 && (await page.evaluate(() => Math.max(...window.heimatPlayer.L.pkMax))) > 0.85, 5000), 'Normalize splice: la splice arriva in cima');
await page.click('.pl-tab:nth-child(3)');
check(/GAIN/.test(await page.textContent('#plKnobs')), 'REC: il knob GAIN');
await dragKnob(1, 160);
check(await until(async () => (await S()).in_gain_db > 20), 'il guadagno d\'ingresso sale senza scatti fino a ' + (await S()).in_gain_db.toFixed(1) + ' dB');
await page.click('.pl-tab:nth-child(1)');

console.log('\n5. Modulazione: tieni LFO1 e gira');
await ptr('.pl-mod[data-src="0"]', 'pointerdown', 0, 0, 7);
check(await page.$eval('.pl-mod[data-src="0"]', (b) => b.classList.contains('on')) && /LFO 1 held/.test(await page.textContent('#plReadT')), 'LFO1 tenuto: acceso, e la bobina lo dice');
await dragKnob(2, 60, 8);
check(/LFO 1 > Morph/.test(await page.textContent('#plReadT')) && /\+\d+%/.test(await page.textContent('#plReadV')), 'la percentuale si vede mentre giri: ' + (await page.textContent('#plReadV')));
await ptr('.pl-mod[data-src="0"]', 'pointerup', 0, 0, 7);
check(await until(async () => /morph:0:0\.[1-9]/.test((await page.evaluate(() => window.heimatPlayer.L.routes.map((r) => r.k + ':' + r.s + ':' + r.a.toFixed(2)).join(','))))), 'il percorso arriva al motore e torna (LFO 1 su Morph)');
check(await page.$eval('#plKnobs .pl-k:nth-child(3) .mod', (c) => c.getAttribute('visibility') === 'visible'), 'il knob modulato ha il pallino magenta');
check(Math.abs((await S()).morph - 0.18) < 0.01, 'il knob di Morph non si e\' mosso');

console.log('\n6. Trasporto');
await page.click('#plPlay');
check(await until(async () => (await PL('run')) === 1 && (await L('out')) > 0.02, 3000), 'Play: suona da solo');
await page.click('#plMark');
check(await until(async () => (await PL('ns')) === 4), 'Marker: una splice in piu\'');
await ptr('#plUndo', 'pointerdown', 0, 0); await ptr('#plUndo', 'pointerup', 0, 0);
check(await until(async () => (await PL('ns')) === 3), 'Undo: il marker se ne va');
await ptr('#plUndo', 'pointerdown', 0, 0, 9);
await dragKnob(3, 50);
const moved = await until(async () => (await S()).vari_speed > 0.6);
await ptr('#plUndo', 'pointerup', 0, 0, 9);
check(moved && await until(async () => Math.abs((await S()).vari_speed - 0.5) < 0.001), 'Undo tenuto e un knob girato: al rilascio torna tutto (TEMP)');
await page.click('#plPlay');

console.log('\n7. Menu: salvare, patch, ingresso');
await page.click('#plMenuBtn'); await page.click('#plSave');
check(await until(async () => await page.isVisible('#sOffer'), 6000) && /heimat_001\.wav/.test(await page.textContent('#sOfferName')), 'Save the reel: si offre heimat_001.wav');
const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
await page.click('#sOfferGo');
const d = await dl;
check(!!d && d.suggestedFilename() === 'heimat_001.wav', 'e la si scarica come WAV');
await page.click('#plMenuBtn');
await page.click('[data-slot="slot2"]');
check(await until(async () => (await PL('pat')).has ? true : (await page.evaluate(() => window.heimatPlayer.L.pat.has(2)))) && await until(async () => page.evaluate(() => window.heimatPlayer.L.pat.has(2))), 'Patch: salvata nello slot 2');
check(await page.$eval('[data-slot="slot2"]', (b) => b.classList.contains('full')), 'lo slot 2 si vede pieno');
await page.click('#plMic');
check(await until(async () => (await page.getAttribute('#plMic', 'aria-pressed')) === 'true') && await until(async () => (await L('inp')) > 0.01, 4000), 'Input: il microfono si accende e il livello si muove');
await page.click('#plMic');
await page.click('#plPLoad');
await page.click('[data-slot="slot2"]');
check(!(await page.isVisible('#plMenu')), 'Load dello slot 2: il menu si chiude');
await page.click('#plMenuBtn'); await page.click('#plInit');
check(await page.$eval('#plInit', (b) => b.classList.contains('confirm')), 'Init chiede un secondo tocco');
await page.click('#plInit');
check(await until(async () => Math.abs((await S()).rev_mix) < 0.001 && (await page.evaluate(() => window.heimatPlayer.L.routes.length)) === 0), 'Init: suono all\'inizio, percorsi via');

console.log('\n8. L\'editor completo');
await page.click('#plMenuBtn'); await page.click('#plEditor');
check(await page.isVisible('#hPlay') && await page.isVisible('#plBack') && !(await page.isVisible('#plPads')), 'dal menu: l\'editor completo, con un tasto per tornare');
await page.evaluate(() => window.heimatEditor.send('rev_mix', 0.55));
await page.click('#plBack');
check(await page.isVisible('#plPads') && await until(async () => Math.abs((await S()).rev_mix - 0.55) < 0.001), 'si torna al player; le modifiche dell\'editor valgono');

console.log('\n9. Riaprire');
await page.waitForTimeout(1500);
await page.reload();
await page.click('#sStart');
check(await until(async () => (await PL('ns')) === 3, 8000), 'riaperta: torna la bobina caricata');
check(await until(async () => Math.abs(((await S()) || {}).rev_mix - 0.55) < 0.001), 'e tornano le impostazioni');
check(await page.evaluate(() => window.heimatPlayer.L.pat.has(2) && window.heimatPlayer.L.pat.has(0)), 'e le patch (anche Before Init)');

console.log('\n10. Schermi');
const fits = async (w, h) => {
  await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
  return page.evaluate(() => {
    const ids = ['plPads', 'plBar', 'plKnobs', 'plTabs', 'plReel'];
    const bad = ids.filter((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5 || r.height < 10; });
    return { bad, sw: document.documentElement.scrollWidth, pad: document.querySelector('.pl-pad').getBoundingClientRect() };
  });
};
for (const [w, h, name] of [[390, 664, 'iPhone in Safari'], [390, 844, 'iPhone a tutto schermo'], [375, 553, 'iPhone SE in Safari'], [844, 340, 'iPhone in orizzontale, Safari'], [1280, 800, 'computer']]) {
  const r = await fits(w, h);
  check(r.bad.length === 0 && r.sw <= w, `${name} (${w}x${h}): tutto dentro lo schermo` + (r.bad.length ? ' — fuori: ' + r.bad.join(', ') : '') + `, pad ${Math.round(r.pad.width)}x${Math.round(r.pad.height)}`);
  check(r.pad.height >= 30 && r.pad.width >= 30, `${name}: pad abbastanza grandi per un dito`);
  if (shots && (w === 390 || w === 844)) await page.screenshot({ path: path.join(shots, w === 390 ? (h === 664 ? 'play_phone.png' : 'play_phone_full.png') : 'play_landscape.png') });
}
check(errors.length === 0, 'nessun errore JavaScript' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
server.close();
console.log(fail ? `\nESITO: FALLITO (${pass} controlli superati, ${fail} falliti)` : `\nESITO: TUTTO OK (${pass} controlli superati, 0 falliti)`);
process.exit(fail ? 1 : 0);
