// The events page /events (brief organiser-events in the app repo, break-it rows EV-1, EV-2, EV-3, EV-4, EV-15, EV-16,
// EV-17, EV-19), in Chromium and WebKit, with the server stood in for (the link reader, the inbox upload and
// submit_event; nothing is ever sent). The switch off (served off) (`soon.`, no nights button); on by stamping
// data-ev="on" on <html> and EVENTS.ON in config.js, as the build does. Every case ends in a visible line.
import { chromium, webkit } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { serve, root } from './serve.mjs';

const PROD = 'https://wdhfuqxkjxwecpmhdujk.supabase.co';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
// a tiny red PNG and a 2:1 tall one, made here so the test needs no file
function png(w, h) {
  const zlib = require_('zlib');
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row[1 + x * 3] = 200;
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (t, d) => { const b = Buffer.alloc(8 + d.length + 4); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
let CRC;
function crc(b) {
  if (!CRC) CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}
import { createRequire } from 'node:module';
const require_ = createRequire(import.meta.url);

// submit_event's rules that the page can meet (the rest live in the app repo's events.test.sql)
function submit(b, store) {
  if (b.p_hp) return { status: 204 };
  if (!/^[0-9a-f-]{36}\/flyer\.jpg$/.test(b.p_flyer_path || '') || !store.files.has(b.p_flyer_path)) return { status: 400, body: { code: '22023', message: 'add the flyer first.' } };
  if (store.events.some((e) => e.p_flyer_path === b.p_flyer_path)) return { status: 204 };
  for (const [k, w] of [['p_title', 'event name'], ['p_date', 'date'], ['p_starts', 'starts'], ['p_place', 'place'], ['p_address', 'address'], ['p_city', 'city']]) {
    if (!String(b[k] || '').trim()) return { status: 400, body: { code: '22023', message: 'still missing: ' + w } };
  }
  if ([...String(b.p_title)].length > 80) return { status: 400, body: { code: '22023', message: 'the event name can be 80 characters at most' } };
  store.events.push(b);
  return { status: 204 };
}

export async function events() {
  const { server, base } = await serve();
  const rows = [], problems = [];
  const out = new URL('./out/events/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
  const small = png(40, 30), tall = png(300, 600);
  writeFileSync(out + 'flyer.png', small); writeFileSync(out + 'tall.png', tall); writeFileSync(out + 'not.pdf', '%PDF-1.4\n%%EOF\n');
  const config = readFileSync(root + '/config.js', 'utf8').replace(/EVENTS:\s*\{\s*ON:\s*false/, 'EVENTS: { ON: true');
  // the switch is on in config.js since it went live; the off case serves it off and strips the build's stamp
  const configOff = config.replace(/EVENTS:\s*\{\s*ON:\s*true/, 'EVENTS: { ON: false');
  const check = (name, ok, said) => { rows.push({ case: name, ok }); if (!ok) problems.push(`${name}: ${said}`); };

  for (const [ename, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch();
    // off
    {
      const offCtx = await browser.newContext({ viewport: { width: 375, height: 667 } });
      await offCtx.route(/\/config\.js(\?|$)/, (r) => r.fulfill({ contentType: 'text/javascript', body: configOff }));
      await offCtx.route(/\/(events|nights)\/$/, async (r) => {
        const res = await r.fetch();
        r.fulfill({ response: res, body: (await res.text()).replace(/ data-ev="on"/g, '') });
      });
      const page = await offCtx.newPage();
      await page.goto(base + '/events/');
      check(`${ename} off: soon.`, (await page.locator('.soon').isVisible()) && !(await page.locator('#ev-page').isVisible()), 'the form shows with the switch off');
      await page.goto(base + '/nights/');
      check(`${ename} off: no nights button`, !(await page.evaluate(() => [...document.querySelectorAll('.evin')].some((e) => e.offsetParent))), 'the button shows');
      await offCtx.close();
    }
    // on
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
    await ctx.route(/\/config\.js(\?|$)/, (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route(/\/(events|nights)\/$/, async (r) => {
      const res = await r.fetch();
      r.fulfill({ response: res, body: (await res.text()).replace(/<html\b([^>]*)>/, '<html$1 data-ev="on">') });
    });
    const store = { files: new Set(), events: [], uploads: 0, reads: 0, down: false };
    await ctx.route(PROD + '/functions/v1/event-link', async (r) => {
      store.reads++;
      const { url } = JSON.parse(r.request().postData() || '{}');
      const found = /dice\.fm/.test(url);
      const body = found
        ? { found: true, site: 'dice.fm', name: url.includes('second') ? 'second night' : 'heat', date: day(10), starts: '22:00', ends: '05:00', place: 'schwuz', address: 'rollbergstraße 26', city: 'berlin', door: '€12', image: 'data:image/png;base64,' + small.toString('base64') }
        : { found: false };
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    await ctx.route(PROD + '/storage/v1/object/event-inbox/**', async (r) => {
      if (store.down) return r.abort('internetdisconnected');
      store.uploads++;
      const path = r.request().url().split('/event-inbox/')[1];
      const had = store.files.has(path); store.files.add(path);
      r.fulfill({ status: had ? 400 : 200, contentType: 'application/json', body: had ? '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}' : '{"Key":"x"}' });
    });
    await ctx.route(PROD + '/rest/v1/rpc/submit_event', async (r) => {
      if (store.down) return r.abort('internetdisconnected');
      const res = submit(JSON.parse(r.request().postData() || '{}'), store);
      await new Promise((ok) => setTimeout(ok, 250));
      r.fulfill({ status: res.status, contentType: 'application/json', body: res.body ? JSON.stringify(res.body) : '' });
    });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    const err = () => page.locator('#ev .err').innerText().catch(() => '');

    await page.goto(base + '/nights/');
    check(`${ename} on: nights button`, await page.evaluate(() => [...document.querySelectorAll('.evin')].some((e) => e.offsetParent)), 'no button');
    await page.goto(base + '/events/');
    // EV-17: a link nobody can read → the line and the empty form
    await page.fill('#ev-url', 'https://www.instagram.com/p/abc/'); await page.press('#ev-url', 'Enter');
    await page.waitForSelector('#ev:not([hidden])');
    await page.waitForFunction(() => /couldn/.test(document.getElementById('ev-said').textContent));
    check(`${ename} EV-17 unreadable link`, (await page.inputValue('#ev-title')) === '', 'filled something');
    // EV-1: no flyer
    await page.click('#ev button.go');
    check(`${ename} EV-1 no flyer`, (await err()) === 'add the flyer first.', await err());
    // EV-2: a pdf, then a tall picture
    let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.drop')]);
    await fc.setFiles(out + 'not.pdf'); await page.waitForFunction(() => /file didn/.test(document.querySelector('#ev .err').textContent));
    check(`${ename} EV-2 pdf refused`, (await err()).startsWith("that file didn't work"), await err());
    [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.drop')]);
    await fc.setFiles(out + 'tall.png'); await page.waitForSelector('.thumb');
    check(`${ename} EV-2 tall picture taken`, /tall\.png · change/.test(await page.locator('.thumb span').innerText()), 'no thumb');
    // EV-1: one required field empty
    await page.fill('#ev-title', 'heat'); await page.fill('#ev-date', day(10)); await page.fill('#ev-starts', '22:00');
    await page.fill('#ev-place', 'schwuz'); await page.fill('#ev-address', 'rollbergstraße 26');
    await page.click('#ev button.go');
    check(`${ename} EV-1 missing city`, (await err()) === 'still missing: city', await err());
    await page.fill('#ev-city', 'berlin');
    await page.click('#ev button.go');
    check(`${ename} EV-1 missing name`, (await err()) === 'still missing: your name or collective', await err());
    await page.fill('#ev-name', 'heat collective'); await page.fill('#ev-email', 'heat@example.org');
    // EV-4: offline, then again
    store.down = true;
    await page.click('#ev button.go');
    await page.waitForFunction(() => /didn't go through/.test(document.querySelector('#ev .err').textContent), null, { timeout: 20000 });
    check(`${ename} EV-4 offline`, (await page.inputValue('#ev-title')) === 'heat' && (await page.locator('#ev button.go').innerText()) === 'send it →', 'words lost or stuck');
    store.down = false;
    // EV-3: two fast taps → one event
    await page.click('#ev button.go'); await page.click('#ev button.go', { force: true, timeout: 400 }).catch(() => {});
    await page.waitForSelector('#ev-sent:not([hidden])', { timeout: 20000 });
    check(`${ename} EV-3 one event`, store.events.length === 1, `${store.events.length} events`);
    check(`${ename} sent: got it.`, (await page.locator('#ev-sent h2').innerText()) === 'got it.', 'no sent screen');
    // EV-19: a link fills, an edit stands, change swaps the flyer, a second link fills again; one event
    await page.click('#ev-again');
    await page.fill('#ev-url', 'https://dice.fm/event/one'); await page.press('#ev-url', 'Enter');
    await page.waitForFunction(() => document.getElementById('ev-title').value === 'heat');
    await page.waitForSelector('.thumb');
    check(`${ename} EV-17 link fills`, (await page.inputValue('#ev-city')) === 'berlin' && /from dice\.fm/.test(await page.locator('.thumb span').innerText()), 'not filled');
    await page.fill('#ev-door', 'free before midnight');
    [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.thumb button')]);
    await fc.setFiles(out + 'flyer.png'); await page.waitForFunction(() => /flyer\.png/.test(document.querySelector('.thumb span').textContent));
    check(`${ename} EV-19 edit stands`, (await page.inputValue('#ev-door')) === 'free before midnight', 'edit lost');
    await page.fill('#ev-url', 'https://dice.fm/event/second'); await page.press('#ev-url', 'Enter');
    await page.waitForFunction(() => document.getElementById('ev-title').value === 'second night');
    check(`${ename} EV-19 second link fills again`, (await page.inputValue('#ev-door')) === '€12', 'not refilled');
    // a tip: no name, no email needed
    await page.click('[data-kind=tip]');
    check(`${ename} tip hides the name`, !(await page.locator('#ev-name').isVisible()), 'name shows');
    await page.click('#ev button.go');
    await page.waitForSelector('#ev-sent:not([hidden])', { timeout: 20000 });
    const tip = store.events[store.events.length - 1];
    check(`${ename} tip sent without a name`, store.events.length === 2 && tip.p_kind === 'tip' && tip.p_name === null && tip.p_source_url === 'https://dice.fm/event/second', JSON.stringify(tip).slice(0, 120));
    // EV-15: nothing runs off the side
    await page.click('#ev-again'); await page.click('#ev-own').catch(() => {});
    await page.evaluate(() => { document.getElementById('ev').hidden = false; });
    await page.fill('#ev-title', 'a very long event name with an emoji 🌈 and more words');
    await page.fill('#ev-tlink', 'https://example.com/' + 'x'.repeat(300));
    const sx = await page.evaluate(() => document.documentElement.scrollWidth);
    check(`${ename} EV-15 no sideways scroll at 375`, sx <= 375, `${sx}px wide`);
    await page.screenshot({ path: out + `${ename}-375.png`, fullPage: true });
    check(`${ename} no page errors`, errs.length === 0, errs.join(' · '));
    await ctx.close();
    await browser.close();
  }
  server.close();
  return { rows, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await events();
  console.table(r.rows);
  for (const p of r.problems) console.log('✗ ' + p);
  process.exitCode = r.problems.length ? 1 : 0;
}
