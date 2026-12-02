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

console.log('\n1. Avvio');
await page.goto(URL_);
check(await page.isVisible('#sStart') && /Tap Start/.test(await page.textContent('#whereTxt')), 'si apre con il pulsante Start');
if (shots) await page.screenshot({ path: path.join(shots, 'play_gate.png') });
await page.click('#sStart');
check(await until(async () => (await page.evaluate(() => window.heimatStandalone.running)) && /in this browser/.test(await page.textContent('#whereTxt'))), 'Start: il motore gira e l\'editor riceve lo stato');
check(!(await page.isVisible('.sgate')) && await page.isVisible('#sPads'), 'il cancello sparisce, i pad ci sono');
check(await page.$$eval('.spad', (p) => p.length) === 32, 'trentadue pad');

console.log('\n2. Caricare un suono');
await page.setInputFiles('#sFile', wavPath);
check(await until(async () => (await L('fr')) > 0 && (await L('ns')) === 3, 8000), 'il WAV si carica: tre splice dai due cue');
check(Math.abs((await L('fr')) / (await L('sr')) - 3) < 0.01, `durata giusta alla frequenza del browser (${await L('sr')} Hz)`);

console.log('\n3. Suonare i pad');
const pad = await page.$('.spad[data-i="8"]');
const box = await pad.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
const sounding = await until(async () => (await L('out')) > 0.05, 3000);
check(sounding, 'un pad tenuto: Heimat suona (livello d\'uscita ' + (await L('out')).toFixed(2) + ')');
check(await page.$eval('.spad[data-i="8"]', (b) => b.classList.contains('on')), 'il pad tenuto si accende');
await page.mouse.up();
check(await until(async () => (await L('out')) < 0.01, 4000), 'lasciato: torna il silenzio');
const st = await S();
check(st && (await page.evaluate(() => window.heimatStandalone.padNote(8))) === (st.root_note | 0), 'il primo pad della seconda fila suona la nota base, come sulla Move');

console.log('\n4. L\'editor comanda il motore');
await page.evaluate(() => window.heimatEditor.send('rev_mix', 0.55));
check(await until(async () => Math.abs(((await S()) || {}).rev_mix - 0.55) < 0.001), 'un controllo dell\'editor arriva al motore (rev_mix 0.55)');
await page.selectOption('#pSlot', '2'); await page.click('#pSave');
check(await until(async () => (await L('pat')) && (await page.evaluate(() => window.heimatEditor.L.pat.has(2)))), 'Save patch: lo slot 2 si riempie');

console.log('\n5. Salvare la bobina');
await page.click('#bSave');
check(await until(async () => await page.isVisible('#sOffer'), 6000) && /heimat_001\.wav/.test(await page.textContent('#sOfferName')), 'salvata: si offre heimat_001.wav');
const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
await page.click('#sOfferGo');
const d = await dl;
check(!!d && d.suggestedFilename() === 'heimat_001.wav', 'e la si scarica come WAV' + (d ? '' : ' (nessun download)'));
if (d) { const p = await d.path(); const b = fs.readFileSync(p); check(b.subarray(0, 4).toString() === 'RIFF' && b.length > 400000, `un WAV vero (${b.length} byte)`); }

console.log('\n6. Ingresso');
await page.click('#sMic');
check(await until(async () => (await page.getAttribute('#sMic', 'aria-pressed')) === 'true'), 'Input: il microfono si accende');
check(await until(async () => (await L('inp')) > 0.01, 4000), 'il livello d\'ingresso si muove (microfono finto)');
await page.click('#sMic');
check((await page.getAttribute('#sMic', 'aria-pressed')) === 'false', 'e si spegne');

console.log('\n7. Patch fuori e dentro');
await page.click('#sMore'); await page.click('#sPatOut');
check(await until(async () => /heimat-patches\.json/.test(await page.textContent('#sOfferName'))), 'Export patches: un file JSON');
await page.click('#sOfferX');
fs.writeFileSync('/tmp/heimat_import.json', JSON.stringify({ heimat_patches: 1, slots: { '07': { patch: 1, rev_mix: 0.9, morph: 0.7 } } }));
await page.setInputFiles('#sPatFile', '/tmp/heimat_import.json');
check(await until(async () => await page.evaluate(() => window.heimatEditor.L.pat && window.heimatEditor.L.pat.has(7))), 'Import patches: compare lo slot 7');

console.log('\n8. Riaprire');
await page.waitForTimeout(1500);                       /* the settings are written 2 s of blocks after the last change */
await page.reload();
await page.click('#sStart');
check(await until(async () => (await L('ns')) === 3, 8000), 'riaperta: torna la bobina caricata');
check(await until(async () => Math.abs(((await S()) || {}).rev_mix - 0.55) < 0.001), 'e tornano le impostazioni');
check(await page.evaluate(() => window.heimatEditor.L.pat && window.heimatEditor.L.pat.has(2) && window.heimatEditor.L.pat.has(7)), 'e le patch');

console.log('\n9. Schermo di un iPhone');
const sw = await page.evaluate(() => document.documentElement.scrollWidth);
check(sw <= 390, `niente scorre di lato (${sw} px)`);
const deck = await page.$eval('#sDeck', (e) => e.getBoundingClientRect().height);
check(deck < 260, `i pad occupano ${Math.round(deck)} px in basso`);
const padW = await page.$eval('.spad', (e) => e.getBoundingClientRect().width);
check(padW >= 38, `pad di ${padW.toFixed(0)} px, abbastanza per un dito`);
if (shots) {
  await page.screenshot({ path: path.join(shots, 'play_phone.png') });
  await page.click('#sFold'); await page.waitForTimeout(100);
  check(!(await page.isVisible('#sPads')), 'Hide: i pad si nascondono');
  await page.click('#sFold');
}
check(errors.length === 0, 'nessun errore JavaScript' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
server.close();
console.log(fail ? `\nESITO: FALLITO (${pass} controlli superati, ${fail} falliti)` : `\nESITO: TUTTO OK (${pass} controlli superati, 0 falliti)`);
process.exit(fail ? 1 : 0);
