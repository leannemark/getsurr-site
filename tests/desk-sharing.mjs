// The desk's `who's sharing` (brief desk-whos-sharing in the app repo, break-it rows SH-2, SH-4, SH-6, SH-7, SH-8) —
// in the browser, with the `desk` function stood in for (nothing reaches a server; the page is signed in with a made-up
// session). The home row (and none from an older server), the page's words and order, nobody yet, 200 members, one
// member's page, `mark as spoiled` / `take it off` (a double tap sends one call), a member who has left, the log's
// sentences, and a 30-character handle with a two-word city and no city at 375 px.
// `node tests/desk-sharing.mjs` runs it on its own; `npm test` runs it with the rest. Pictures: tests/out/desk-sharing/.
import { chromium, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { serve, root } from './serve.mjs';

const PROJECT = 'https://wdhfuqxkjxwecpmhdujk.supabase.co';
const OUT = root + '/tests/out/desk-sharing';
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LONG = 'a_really_long_handle_of_thirty'; // 30 characters

const PEOPLE = [
  { id: id(1), handle: 'mona_moves', city: 'berlin', in: 7, week: 3, waiting: 2, spoiled_at: null },
  { id: id(2), handle: 'butch_please', city: 'lisbon', in: 5, week: 0, waiting: 1, spoiled_at: '2027-01-14T11:00:00Z' },
  { id: id(3), handle: 'sasha_s', city: 'paris', in: 4, week: 1, waiting: 0, spoiled_at: null },
  { id: id(4), handle: 'bex_m', city: null, in: 0, week: 0, waiting: 3, spoiled_at: null },
];

function homeData({ sharing = { month_in: 31, waiting: 9 }, today = [] } = {}) {
  const d = {
    door_open: true,
    reports: { count: 0, oldest: null }, applications: { count: 3, oldest: ago(5) }, list: { count: 0, new: 0 },
    feedback: { count: 0, oldest: null, takedowns: 0 }, quotes: 4, beta: { count: 0, can_send: true },
    day_ones: { count: 21 }, back_pages: { count: 0, open: false, yesterday: {} }, events: { count: 0, oldest: null },
    totals: { members: 38, list: 0, list_week: 0, beta: 0, beta_week: 0, happenings: 19, happenings_week: 0, day_ones: 21, day_ones_week: 0,
      list_iphone: 0, list_android: 0, list_unsaid: 0, android: 0, android_week: 0 },
    frozen: [], today,
  };
  if (sharing) d.sharing = sharing;
  return d;
}

function standIn({ people = PEOPLE, home = {}, gone = [] } = {}) {
  const s = { calls: [], marks: {} };
  const person = (pid) => {
    const p = people.find((x) => x.id === pid);
    if (!p || gone.includes(pid)) return null;
    const m = s.marks[pid] || (p.spoiled_at ? [p.spoiled_at] : []);
    return { ...p, spoiled_at: m.length ? m[m.length - 1] : null, brought: [
      { handle: 'lou', city: 'berlin', state: 'waiting', since: ago(2) },
      { handle: 'kim_k', city: 'new york', state: 'in', since: '2027-01-09T10:00:00Z' },
      { handle: 'ada', city: null, state: 'in', since: '2027-01-02T10:00:00Z' },
    ] };
  };
  s.answer = (body) => {
    s.calls.push(body.action);
    switch (body.action) {
      case 'home': return [200, { data: homeData(home) }];
      case 'sharing': return [200, { data: { month_in: 31, waiting: 9, people } }];
      case 'sharing_person': return [200, { data: person(body.id) }];
      case 'spoil': {
        const m = (s.marks[body.id] = s.marks[body.id] || []);
        m.push('2027-01-14T12:00:00Z');
        return [200, { data: person(body.id) }];
      }
      case 'unspoil': {
        const m = (s.marks[body.id] = s.marks[body.id] || []);
        m.pop();
        return [200, { data: person(body.id) }];
      }
      default: return [400, { error: 'bad_request' }];
    }
  };
  return s;
}

async function open(browser, base, s, { hash = '#sharing', viewport = { width: 375, height: 667 } } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(PROJECT + '/functions/v1/desk', async (route) => {
    const [status, body] = s.answer(JSON.parse(route.request().postData() || '{}'));
    await new Promise((ok) => setTimeout(ok, 40));
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route(PROJECT + '/auth/**', (route) => route.fulfill({ status: 400, body: '{}' }));
  await page.addInitScript(() => {
    localStorage.setItem('surr.desk.session', JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  });
  await page.goto(base + '/desk/' + hash);
  return { page, errors };
}
const texts = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
// Any two of these boxes overlapping, or any wider than the screen.
async function overlaps(page, sel) {
  return page.$$eval(sel, (els) => {
    const w = document.documentElement.clientWidth;
    const bad = [];
    for (const el of els) {
      const kids = [...el.children].map((c) => c.getBoundingClientRect());
      if (el.getBoundingClientRect().right > w + 0.5) bad.push('wide');
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i], b = kids[j];
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) bad.push(el.textContent.slice(0, 40));
      }
    }
    return bad;
  });
}

export async function deskSharing() {
  const { server, base } = await serve();
  mkdirSync(OUT, { recursive: true });
  const rows = [], problems = [];
  const check = (engine, name, ok, detail = '') => {
    rows.push({ engine, case: name, result: ok ? '✓' : '✗' });
    if (!ok) problems.push(`${engine} · ${name}${detail ? ' — ' + detail : ''}`);
  };
  for (const [ename, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch();
    try {
      // The home row, after day ones; none from an older server (SH-7).
      {
        const { page, errors } = await open(browser, base, standIn({ home: { today: [
          { at: ago(0.5), member: 'leanne', pile: 'sharing', action: 'spoil', handle: 'mona_moves' },
          { at: ago(0.4), member: 'leanne', pile: 'sharing', action: 'unspoil', handle: 'mona_moves' },
        ] } }), { hash: '' });
        await page.waitForSelector('.pile');
        const piles = await texts(page, '.pile .t strong');
        const i = piles.indexOf("who's sharing");
        check(ename, "home: who's sharing right after day ones", i > 0 && piles[i - 1] === 'day ones', piles.join(','));
        const row = await page.$eval('.pile >> nth=' + i, (el) => el.textContent.replace(/\s+/g, ' ').trim());
        check(ename, 'home: the month and the waiting line', row === "who's sharing 9 waiting for you 31" || row === "who's sharing9 waiting for you31", row);
        const log = await texts(page, '.log div');
        check(ename, 'handled today: spoiled / took the mark off', log.some((l) => l.endsWith('leanne spoiled @mona_moves'))
          && log.some((l) => l.endsWith('leanne took the spoiled mark off @mona_moves')), log.join(' | '));
        await page.screenshot({ path: `${OUT}/${ename}-home.png`, fullPage: true });
        check(ename, 'home: no page error', !errors.length, errors.join('; '));
        await page.close();
      }
      {
        const { page } = await open(browser, base, standIn({ home: { sharing: { month_in: 2, waiting: 0 } } }), { hash: '' });
        await page.waitForSelector('.pile');
        const row = (await texts(page, '.pile')).find((t) => t.startsWith("who's sharing")) || '';
        check(ename, 'home: no waiting line at zero', !row.includes('waiting'), row);
        await page.close();
      }
      {
        const { page, errors } = await open(browser, base, standIn({ home: { sharing: null } }), { hash: '' });
        await page.waitForSelector('.pile');
        const piles = await texts(page, '.pile .t strong');
        check(ename, 'older server: no row, the home as before', !piles.includes("who's sharing") && piles.includes('day ones') && !errors.length, piles.join(','));
        await page.close();
      }
      // The page.
      {
        const { page, errors } = await open(browser, base, standIn());
        await page.waitForSelector('.ap.sh');
        const bar = (await texts(page, '.bar'))[0];
        check(ename, "page: bar ‹ the desk … who's sharing", bar === "‹ the desk who's sharing", bar);
        check(ename, 'page: the kicks', (await texts(page, '.kick')).join(' | ') === '// this month | // the generous ones');
        check(ename, 'page: the month line', (await texts(page, '.line'))[0] === '31 friends brought in · 9 waiting for you');
        const r = await texts(page, '.ap.sh');
        check(ename, 'page: rows in the server order, with their words', r.join(' | ') ===
          '@mona_moves berlin · 2 waiting · +3 this week 7 in | @butch_please lisbon · 1 waiting · spoiled 14 jan 5 in | '
          + '@sasha_s paris · +1 this week 4 in | @bex_m no city · 3 waiting 0 in', r.join(' | '));
        await page.screenshot({ path: `${OUT}/${ename}-page.png`, fullPage: true });
        // One member.
        await page.click('.ap.sh >> nth=0');
        await page.waitForSelector('text=mark as spoiled');
        check(ename, 'member: bar ‹ who\'s sharing and the handle', (await texts(page, '.bar'))[0] === "‹ who's sharing @mona_moves");
        check(ename, 'member: 7 in · 2 waiting', (await texts(page, '.line'))[0] === '7 in · 2 waiting');
        const b = await texts(page, '.log div');
        check(ename, 'member: who they brought', b.join(' | ') === '@lou · berlin · waiting | @kim_k · new york · in since 9 jan | @ada · no city · in since 2 jan', b.join(' | '));
        check(ename, 'member: no mark yet, no take it off', !(await page.$('text=take it off')));
        await page.screenshot({ path: `${OUT}/${ename}-member.png`, fullPage: true });
        check(ename, 'page: no page error', !errors.length, errors.join('; '));
        await page.close();
      }
      // SH-4: mark, a double tap sends one call; take it off.
      {
        const s = standIn();
        const { page, errors } = await open(browser, base, s, { hash: '#sharing-' + id(1) });
        await page.waitForSelector('text=mark as spoiled');
        await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'mark as spoiled'); b.click(); b.click(); });
        await page.waitForSelector('text=take it off');
        check(ename, 'double tap: one spoil call', s.calls.filter((c) => c === 'spoil').length === 1, s.calls.join(','));
        const l = await texts(page, '.line');
        check(ename, 'after the mark: spoiled 14 jan, button still there', l.includes('spoiled 14 jan') && !!(await page.$('text=mark as spoiled')), l.join(' | '));
        await page.screenshot({ path: `${OUT}/${ename}-spoiled.png`, fullPage: true });
        await page.click('text=take it off');
        await page.waitForFunction(() => !document.body.textContent.includes('take it off'));
        check(ename, 'take it off: the mark goes', !(await texts(page, '.line')).includes('spoiled 14 jan') && s.calls.includes('unspoil'));
        check(ename, 'marking: no page error', !errors.length, errors.join('; '));
        await page.close();
      }
      // SH-6: a member who has left.
      {
        const { page, errors } = await open(browser, base, standIn({ gone: [id(1)] }), { hash: '#sharing-' + id(1) });
        await page.waitForSelector('.line');
        check(ename, 'left: says so quietly, the way back', (await texts(page, '.line'))[0] === 'someone who has left.' && !!(await page.$('a[href="#sharing"]')) && !(await page.$('text=mark as spoiled')) && !errors.length);
        await page.close();
      }
      // SH-2: nobody yet; 200 members.
      {
        const { page } = await open(browser, base, standIn({ people: [] }));
        await page.waitForSelector('.line');
        check(ename, 'nobody yet: the empty line', (await texts(page, '.line')).includes('nobody has brought a friend yet.') && !(await page.$('.ap')));
        await page.close();
      }
      {
        const many = Array.from({ length: 200 }, (_, n) => ({ id: id(100 + n), handle: 'member' + n, city: 'berlin', in: 200 - n, week: n % 3, waiting: n % 2, spoiled_at: null }));
        const t0 = Date.now();
        const { page } = await open(browser, base, standIn({ people: many }));
        await page.waitForSelector('.ap.sh');
        const ms = Date.now() - t0;
        check(ename, '200 members: all drawn, under 3 s', (await page.$$('.ap.sh')).length === 200 && ms < 3000, ms + ' ms');
        await page.mouse.wheel(0, 20000);
        await page.close();
      }
      // SH-8: a 30-character handle, a two-word city, no city — nothing overlaps at 375 px (and 320).
      for (const width of [375, 320]) {
        const people = [
          { id: id(1), handle: LONG, city: 'rio de janeiro', in: 12, week: 4, waiting: 3, spoiled_at: '2027-01-14T11:00:00Z' },
          { id: id(2), handle: LONG.slice(0, 29) + 'x', city: null, in: 1, week: 0, waiting: 0, spoiled_at: null },
        ];
        const { page } = await open(browser, base, standIn({ people }), { viewport: { width, height: 667 } });
        await page.waitForSelector('.ap.sh');
        const bad = await overlaps(page, '.ap.sh, .bar');
        check(ename, `long handle at ${width}: nothing overlaps`, !bad.length, bad.join(','));
        await page.screenshot({ path: `${OUT}/${ename}-long-${width}.png`, fullPage: true });
        await page.click('.ap.sh >> nth=0');
        await page.waitForSelector('text=mark as spoiled');
        const bad2 = await overlaps(page, '.bar, .acts');
        check(ename, `long handle member page at ${width}: nothing overlaps`, !bad2.length, bad2.join(','));
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  server.close();
  return { rows, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await deskSharing();
  console.table(r.rows);
  for (const p of r.problems) console.log('  ✗ ' + p);
  process.exitCode = r.problems.length ? 1 : 0;
}
