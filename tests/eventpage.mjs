// An event's own page, getsurr.com/e/{code}, and the organiser's private link, /events/?mine={key} (brief
// event-pages-and-own-changes in the app repo, break-it rows EV-36, EV-38, EV-39, EV-40, EV-41, EV-42, EV-43, EV-44, EV-45,
// EV-46, EV-47), in Chromium and WebKit, with the server stood in for (get_event_page, my_event, the my-event function,
// my_event_down and the inbox upload; nothing is ever sent). The event page runs twice: as GitHub Pages answers today
// (through 404.html) and with the hand-set Cloudflare rule (/e/* → e/index.html, 200), where a link-preview robot reads
// no event at all. The first-send form's own rows (EV-6, EV-15, EV-16) stay in tests/events.mjs.
import { chromium, webkit } from '@playwright/test';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { serve, root } from './serve.mjs';

const PROD = 'https://wdhfuqxkjxwecpmhdujk.supabase.co';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const KEY = 'k'.repeat(44);
const require_ = createRequire(import.meta.url);

// a 1×1 jpeg-ish picture for the flyer address (the page only shows it)
const PIXEL = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
function png(w, h) {
  const zlib = require_('zlib');
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row[1 + x * 3] = 200;
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(8 + d.length + 4); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(Buffer.concat([Buffer.from(t), d])), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// the events the stand-in server knows, by code; anything else answers null like the real one
const EVENTS = {
  aaaaaaaaaa: { title: 'Heat', starts_local: '2026-12-19T22:00', ends_local: '2026-12-20T05:00', place_name: 'ohm', address: 'köpenicker str. 70', city: 'Berlin', map_open: true, door: '15', link: 'https://example.org/tickets', blurb: 'sweat, strobes and a darkroom.', flyer_path: 'ev-aaaaaaaaaa/flyer.jpg', ended: false },
  bbbbbbbbbb: { title: 'Sal', starts_local: '2027-01-09T22:00', ends_local: null, place_name: 'casa do lado', address: 'rua da graça 12', city: 'Lisbon', map_open: false, door: null, link: null, blurb: null, flyer_path: 'ev-bbbbbbbbbb/flyer.jpg', ended: false },
  cccccccccc: { title: 'Heat', starts_local: '2026-12-01T22:00', ends_local: null, place_name: 'ohm', address: null, city: 'Berlin', map_open: true, door: null, link: null, blurb: null, flyer_path: 'ev-cccccccccc/flyer.jpg', ended: true },
  dddddddddd: { title: '<img src=x onerror=__ran()>', starts_local: '2026-12-19T22:00', ends_local: null, place_name: '<script>__ran()</script>', address: 'x', city: 'berlin', map_open: true, door: null, link: 'javascript:__ran()', blurb: null, flyer_path: 'ev-dddddddddd/flyer.jpg', ended: false },
};

export async function eventpage() {
  const rows = [], problems = [];
  const check = (name, ok, said) => { rows.push({ case: name, ok }); if (!ok) problems.push(`${name}: ${said}`); };
  for (const rewrite of [false, true]) await pageRun(rewrite, check);
  await mineRun(check);
  return { rows, problems };
}

async function pageRun(rewrite, check) {
  const way = rewrite ? 'rewrite' : '404';
  const { server, base } = await serve(0, { rewrite });
  if (rewrite) {
    // the robot's view: status 200, noindex, the site's own share lines, and no event in what it reads
    const r = await fetch(base + '/e/aaaaaaaaaa');
    const html = await r.text();
    check('rewrite: robot gets 200', r.status === 200, `status ${r.status}`);
    check('rewrite: robot reads no event', !/heat|ohm/i.test(html) && html.includes('<meta name="robots" content="noindex">') && html.includes('img/share.jpg'), 'event words or no noindex');
  }
  for (const [ename, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch();
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    let calls = 0, down = false;
    const sizes = new Set();
    await ctx.route(PROD + '/rest/v1/rpc/get_event_page', async (r) => {
      calls++;
      if (down) return r.abort('internetdisconnected');
      const { p_code } = JSON.parse(r.request().postData() || '{}');
      const body = JSON.stringify(EVENTS[p_code] ?? null);
      if (!EVENTS[p_code]) sizes.add(body);
      r.fulfill({ contentType: 'application/json', body });
    });
    await ctx.route(PROD + '/storage/v1/object/public/events/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: PIXEL }));
    const page = await ctx.newPage();
    let ran = false;
    await page.exposeFunction('__ran', () => { ran = true; });
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    const text = async () => (await page.locator('#evx').innerText()).replace(/\n+/g, '\n');
    const ready = () => page.waitForFunction(() => document.getElementById('evx-body').childElementCount > 0, null, { timeout: 10000 });

    // the city's map is open
    await page.goto(base + '/e/aaaaaaaaaa'); await ready();
    let t = await text();
    check(`${way} ${ename}: open city`, /^surr\nheat\nsat 19 dec · 22:00 to 05:00\nohm · köpenicker str\. 70 · berlin\ndoor 15 · tickets →\nsweat, strobes and a darkroom\.\nlisted on surr, the dating app and social club for lesbians and sapphics\.\nget surr →$/.test(t.trim()), JSON.stringify(t));
    check(`${ename} ${way}: get surr goes to /get/`, (await page.getAttribute('.evx-go', 'href')) === '/get/', 'wrong link');
    check(`${ename} ${way}: tickets opens the organiser's link`, (await page.getAttribute('.evx-facts a', 'href')) === 'https://example.org/tickets', 'wrong link');
    check(`${ename} ${way}: the flyer shows`, await page.locator('.evx-fl').evaluate((i) => i.complete && i.naturalWidth > 0), 'no flyer');
    check(`${ename} ${way}: the site's footer and door are hidden`, !(await page.locator('.plain').isVisible()) && !(await page.locator('.getapp').isVisible()), 'plain page shows');
    const sx = await page.evaluate(() => document.documentElement.scrollWidth);
    check(`${ename} ${way}: no sideways scroll at 375`, sx <= 375, `${sx}px`);
    if (!rewrite) await page.screenshot({ path: out() + `${ename}-open.png`, fullPage: true });

    // the city is still waiting: no end time, no door or link, the city's own line
    await page.goto(base + '/e/bbbbbbbbbb/'); await ready();
    t = await text();
    check(`${way} ${ename}: waiting city`, t.includes('sat 9 jan · 22:00\n') && t.includes('it goes on the lisbon map the day it opens.') && !/door|tickets/.test(t), JSON.stringify(t));
    if (!rewrite) await page.screenshot({ path: out() + `${ename}-waiting.png`, fullPage: true });

    // ended: one line, faded, the over line
    await page.goto(base + '/e/CCCCCCCCCC'); await ready();
    t = await text();
    check(`${way} ${ename}: ended`, t.includes('tue 1 dec · ohm · berlin') && t.includes("this one's over. what's on next is in surr.") && !t.includes('listed on surr') && (await page.locator('#evx.gone').count()) === 1, JSON.stringify(t));
    if (!rewrite) await page.screenshot({ path: out() + `${ename}-ended.png`, fullPage: true });

    // EV-36: unknown (stands for a no, waiting or taken down: the server answers them the same) and a bad shape
    for (const c of ['zzzzzzzzzz', 'short', 'a'.repeat(200), '%3Cscript%3E__ran()%3C%2Fscript%3E']) {
      await page.goto(base + '/e/' + c); await ready();
      t = (await text()).trim();
      check(`${way} ${ename} EV-36 ${c.slice(0, 10)}: nothing here.`, t === 'surr\nnothing here.', JSON.stringify(t));
    }
    check(`${way} ${ename} EV-36: every unknown answer the same`, sizes.size <= 1, [...sizes].join(' / '));

    // words with markup are text; a javascript: link is no link
    await page.goto(base + '/e/dddddddddd'); await ready();
    check(`${way} ${ename}: markup stays text`, (await text()).includes('<script>__ran()</script>') && (await page.locator('.evx-facts a').count()) === 0, 'markup or link');

    // it cannot load
    down = true;
    await page.goto(base + '/e/aaaaaaaaaa'); await ready();
    check(`${way} ${ename}: offline line`, (await text()).trim() === "surr\nthat didn't load. try again in a moment.", await text());
    down = false;

    // an /i/ link still works beside it
    await page.goto(base + '/i/friend1');
    check(`${way} ${ename}: member links unchanged`, (await page.locator('#inv-text').innerText()) === 'FRIEND1', 'invite broke');
    check(`${way} ${ename}: nothing ran`, !ran, 'a script ran');
    check(`${way} ${ename}: no page errors`, errs.length === 0, errs.join(' · '));
    await browser.close();
  }
  server.close();
}

function out() { const o = new URL('./out/eventpage/', import.meta.url).pathname; mkdirSync(o, { recursive: true }); return o; }

async function mineRun(check) {
  const { server, base } = await serve();
  const flyer = out() + 'new.png'; writeFileSync(flyer, png(60, 80));
  const config = readFileSync(root + '/config.js', 'utf8').replace(/EVENTS:\s*\{\s*ON:\s*false/, 'EVENTS: { ON: true');
  for (const [ename, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch();
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
    await ctx.route(/\/config\.js(\?|$)/, (r) => r.fulfill({ contentType: 'text/javascript', body: config }));
    await ctx.route(/\/events\/(\?.*)?$/, async (r) => {
      const res = await r.fetch();
      r.fulfill({ response: res, body: (await res.text()).replace(/<html\b([^>]*)>/, '<html$1 data-ev="on">') });
    });
    const stored = { title: 'Heat', date: day(10), starts: '22:00', ends: '05:00', place: 'ohm', address: 'köpenicker str. 70', city: 'berlin', door: '15', link: 'https://example.org/t', blurb: 'two lines', who_for: 'dykes', note: 'a note', instagram: 'heat.collective', flyer_path: 'ev-aaaaaaaaaa/flyer.jpg', code: 'aaaaaaaaaa' };
    const s = { saves: [], uploads: [], down: 0, offline: false, answer: null, isDown: false };
    await ctx.route(PROD + '/rest/v1/rpc/my_event', async (r) => {
      const { p_key } = JSON.parse(r.request().postData() || '{}');
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(p_key === KEY && !s.isDown ? stored : null) });
    });
    await ctx.route(PROD + '/rest/v1/rpc/my_event_down', async (r) => {
      s.down++;
      const { p_key } = JSON.parse(r.request().postData() || '{}');
      const ok = p_key === KEY && !s.isDown; s.isDown = s.isDown || ok;
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(ok) });
    });
    await ctx.route(PROD + '/storage/v1/object/event-inbox/**', (r) => {
      if (s.offline) return r.abort('internetdisconnected');
      s.uploads.push(r.request().url().split('/event-inbox/')[1]);
      r.fulfill({ contentType: 'application/json', body: '{"Key":"x"}' });
    });
    await ctx.route(PROD + '/storage/v1/object/public/events/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: PIXEL }));
    await ctx.route(PROD + '/functions/v1/my-event', async (r) => {
      if (s.offline) return r.abort('internetdisconnected');
      const b = JSON.parse(r.request().postData() || '{}');
      s.saves.push(b);
      await new Promise((ok) => setTimeout(ok, 250));
      const a = s.answer || { status: 200, body: { ok: true, code: 'aaaaaaaaaa' } };
      r.fulfill({ status: a.status, contentType: 'application/json', body: JSON.stringify(a.body) });
    });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    const err = () => page.locator('#ev .err').innerText().catch(() => '');
    const refs = [];
    // the key may be in this site's own requests' referrer (same site), never in another site's
    page.on('request', (q) => { const h = q.headers().referer || ''; if (h.includes('mine=') && !q.url().startsWith(base)) refs.push(q.url()); });

    // EV-39: a wrong key → nothing here, nothing else
    await page.goto(base + '/events/?mine=' + 'x'.repeat(44));
    await page.waitForFunction(() => !document.getElementById('ev-none').hidden);
    check(`${ename} EV-39 wrong key`, (await page.locator('#ev-none').innerText()) === 'nothing here.' && !(await page.locator('#ev').isVisible()) && !(await page.locator('#ev-url').isVisible()), 'more than nothing');

    // the right key: the form, filled, no link field, no toggles, no name or email
    await page.goto(base + '/events/?mine=' + KEY);
    await page.waitForSelector('#ev:not([hidden])');
    check(`${ename} mine: headline`, (await page.locator('#ev-h1').innerText()) === 'change your event', await page.locator('#ev-h1').innerText());
    check(`${ename} mine: filled`, (await page.inputValue('#ev-title')) === 'Heat' && (await page.inputValue('#ev-starts')) === '22:00' && (await page.inputValue('#ev-ig')) === 'heat.collective' && (await page.inputValue('#ev-note')) === 'a note', 'not filled');
    check(`${ename} mine: what cannot change is hidden`, !(await page.locator('#ev-url').isVisible()) && !(await page.locator('#ev-name').isVisible()) && !(await page.locator('#ev-email').isVisible()) && !(await page.locator('[data-kind=tip]').isVisible()) && !(await page.locator('#ev-open').isVisible()), 'something shows');
    check(`${ename} mine: the flyer with change`, (await page.locator('.thumb span').innerText()) === 'your flyer · change', await page.locator('.thumb span').innerText());
    check(`${ename} mine: the buttons`, (await page.locator('#ev button.go').innerText()) === 'save changes →' && (await page.locator('#ev-down').innerText()) === 'take it down', 'wrong words');
    await page.screenshot({ path: out() + `${ename}-mine.png`, fullPage: true });

    // EV-40 + EV-43: change the start time; two fast taps send one save
    await page.fill('#ev-starts', '23:00');
    await page.click('#ev button.go'); await page.click('#ev button.go', { force: true, timeout: 400 }).catch(() => {});
    await page.waitForSelector('#ev-saved:not([hidden])', { timeout: 10000 });
    check(`${ename} EV-43 one save per tap`, s.saves.length === 1, `${s.saves.length} saves`);
    check(`${ename} EV-40 saved`, (await page.locator('#ev-saved').innerText()).replace(/\n+/g, '\n').trim() === "saved.\nyour event's page shows it now.\nchange something else →" && s.saves[0].starts === '23:00' && s.saves[0].key === KEY && !('flyer' in s.saves[0]), JSON.stringify(s.saves[0]).slice(0, 160));
    await page.screenshot({ path: out() + `${ename}-saved.png`, fullPage: true });

    // EV-41: a new address the lookup cannot find
    await page.click('#ev-more');
    s.answer = { status: 422, body: { error: 'refused', message: "we couldn't find that address. check it and try again." } };
    await page.fill('#ev-address', 'nowhere 0');
    await page.click('#ev button.go');
    await page.waitForFunction(() => /couldn't find/.test(document.querySelector('#ev .err').textContent));
    check(`${ename} EV-41 address not found`, (await err()) === "we couldn't find that address. check it and try again." && (await page.inputValue('#ev-address')) === 'nowhere 0', await err());

    // EV-46: the 11th save today
    s.answer = { status: 429, body: { error: 'too_many_saves' } };
    await page.click('#ev button.go');
    await page.waitForFunction(() => /enough changes/.test(document.querySelector('#ev .err').textContent));
    check(`${ename} EV-46 too many saves`, (await err()) === "that's enough changes for today. try again tomorrow.", await err());

    // EV-47: the server's own refusal words come through
    s.answer = { status: 422, body: { error: 'refused', message: "that link doesn't look right" } };
    await page.fill('#ev-tlink', 'javascript:alert(1)');
    await page.click('#ev button.go');
    await page.waitForFunction(() => /link doesn't/.test(document.querySelector('#ev .err').textContent));
    check(`${ename} EV-47 refusal shown`, (await err()) === "that link doesn't look right", await err());
    await page.fill('#ev-tlink', 'https://example.org/t'); await page.fill('#ev-address', 'köpenicker str. 70');

    // EV-42: a new flyer, the connection lost before the answer, then again
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.thumb button')]);
    await fc.setFiles(flyer); await page.waitForFunction(() => /new\.png/.test(document.querySelector('.thumb span').textContent));
    s.answer = null; s.offline = true;
    const before = s.saves.length;
    await page.click('#ev button.go');
    await page.waitForFunction(() => /didn't go through/.test(document.querySelector('#ev .err').textContent), null, { timeout: 20000 });
    check(`${ename} EV-42 offline keeps the words`, (await page.locator('#ev button.go').innerText()) === 'save changes →' && (await page.inputValue('#ev-title')) === 'Heat', 'stuck or lost');
    s.offline = false;
    await page.click('#ev button.go');
    await page.waitForSelector('#ev-saved:not([hidden])', { timeout: 10000 });
    const last = s.saves[s.saves.length - 1];
    check(`${ename} EV-42 the new flyer goes up first`, s.saves.length === before + 1 && /^[0-9a-f-]{36}$/.test(last.flyer || '') && s.uploads.includes(last.flyer + '/flyer.jpg') && s.uploads.includes(last.flyer + '/pin.jpg'), JSON.stringify(last).slice(0, 120));
    // a later save does not send the flyer again
    await page.click('#ev-more'); await page.click('#ev button.go');
    await page.waitForSelector('#ev-saved:not([hidden])', { timeout: 10000 });
    check(`${ename} EV-42 the flyer is sent once`, !('flyer' in s.saves[s.saves.length - 1]), 'sent again');

    // EV-44: take it down, ask once, keep, then take it down
    await page.click('#ev-more');
    await page.click('#ev-down');
    check(`${ename} EV-44 the ask`, (await page.locator('#ev-ask-q').innerText()) === 'take heat down?' && (await page.locator('#ev-ask-yes').innerText()) === 'take it down' && (await page.locator('#ev-ask-no').innerText()) === 'keep', await page.locator('#ev-ask').innerText());
    await page.click('#ev-ask-no');
    check(`${ename} EV-44 keep`, s.down === 0 && (await page.locator('#ev-down').isVisible()), 'took it down');
    await page.click('#ev-down'); await page.click('#ev-ask-yes');
    await page.waitForSelector('#ev-gone:not([hidden])');
    check(`${ename} EV-44 it's down`, (await page.locator('#ev-gone').innerText()).trim() === "it's down." && !(await page.locator('#ev').isVisible()) && s.down === 1, 'not down');
    // EV-45: the link after it is down
    await page.goto(base + '/events/?mine=' + KEY);
    await page.waitForFunction(() => !document.getElementById('ev-none').hidden);
    check(`${ename} EV-45 after down: nothing here.`, (await page.locator('#ev-none').innerText()) === 'nothing here.', 'more than nothing');

    // the first-send page without the key is as before
    await page.goto(base + '/events/');
    check(`${ename} normal mode unchanged`, (await page.locator('#ev-url').isVisible()) && (await page.locator('h1').innerText()) === 'put it on the map' && !(await page.locator('#ev-down').isVisible()), 'changed');
    check(`${ename} the key never in a referrer`, refs.length === 0, refs.join(' '));
    check(`${ename} mine: no page errors`, errs.length === 0, errs.join(' · '));
    await browser.close();
  }
  server.close();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await eventpage();
  console.table(r.rows.filter((x) => !x.ok));
  console.log(`${r.rows.length} checks`);
  for (const p of r.problems) console.log('✗ ' + p);
  process.exitCode = r.problems.length ? 1 : 0;
}
