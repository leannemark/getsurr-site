// The desk's applications list (brief desk-applications-list in the app repo, break-it rows DK-2, DK-3, DK-4, DK-6), and the
// events lists' `changed` and `link` (brief event-pages-and-own-changes) —
// in the browser, with the `desk` function stood in for (nothing reaches a server; the page is signed in with a made-up
// session). Each case opens /desk/#applications and checks what a person would see: the two groups, the order, the
// right-hand words, a tap opening one person, and the way back to the list after approve, decline or `later`.
// `node tests/desk-list.mjs` runs it on its own; `npm test` runs it with the rest. Pictures: tests/out/desk-list/.
import { chromium, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { serve, root } from './serve.mjs';

const PROJECT = 'https://wdhfuqxkjxwecpmhdujk.supabase.co';
const SIGNED = PROJECT + '/storage/v1/object/sign/verification-selfies/';
const OUT = root + '/tests/out/desk-list';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function person(n, { from = null, hours = 24, handle = `person${n}`, city = 'berlin', selfie = true } = {}) {
  return { id: id(n), handle, age: 20 + (n % 20), city, applied_at: ago(hours), from_handle: from, selfie_url: selfie ? `${SIGNED}${id(n)}/selfie.jpg?token=x` : null };
}
const MIXED = [
  person(1, { hours: 50 }), person(2, { from: 'leanne', hours: 30 }), person(3, { hours: 5 }),
  person(4, { from: 'zodi', hours: 70 }), person(5, { hours: 26 }), person(6, { from: 'leanne', hours: 2 }),
];

// The stand-in: the list, one person, a decision. `decidedElsewhere` ids answer as decided by someone else.
function standIn(start, { oldServer = false, decidedElsewhere = [] } = {}) {
  const s = { rows: start.map((r) => ({ ...r })), calls: [] };
  s.answer = (body) => {
    s.calls.push(body.action);
    switch (body.action) {
      case 'application_list':
        if (oldServer) return [400, { error: 'bad_request' }];
        return [200, { data: s.rows }];
      case 'applications':
        return [200, { data: s.rows.map((r) => r.id) }];
      case 'application': {
        const r = s.rows.find((x) => x.id === body.id);
        if (!r) return [200, { data: null }];
        if (decidedElsewhere.includes(r.id)) {
          s.rows = s.rows.filter((x) => x.id !== r.id);
          return [200, { data: { id: r.id, state: 'approved', decided_by: 'someone else', decided_at: ago(0.1) } }];
        }
        return [200, { data: { id: r.id, state: 'waiting', handle: r.handle, age: r.age, identity: ['lesbian'], kiez: null, city: r.city, bio: null,
          applied_at: r.applied_at, code: r.from_handle ? 'SAYLESS-AAAAAA' : 'TASTY', from_handle: r.from_handle, from_label: r.from_handle ? null : 'taste test',
          selfie_prompt: 'peace sign', selfie_url: r.selfie_url, photo_urls: [], banned: false } }];
      }
      case 'decide':
        s.rows = s.rows.filter((x) => x.id !== body.id);
        return [200, { data: { ok: true } }];
      // events (brief event-pages-and-own-changes): an empty pile, the two lists, the history log
      case 'events':
        return [200, { data: [] }];
      case 'events_up':
        return [200, { data: [
          { id: 'ev-aaaaaaaaaa', title: 'Heat', starts_local: '2026-12-19T22:00', city: 'Berlin', on_map: true, changed_at: ago(2) },
          { id: 'ev-bbbbbbbbbb', title: 'Sal', starts_local: '2027-01-09T22:00', city: 'Lisbon', on_map: false, changed_at: null },
        ] }];
      case 'history':
        return [200, { data: [
          { at: ago(1), member: 'the organiser', pile: 'events', action: 'own_change', event: 'Heat' },
          { at: ago(1.5), member: 'the organiser', pile: 'events', action: 'own_takedown', event: 'Sal' },
          { at: ago(3), member: 'tester', pile: 'events', action: 'takedown', event: 'Old' },
        ] }];
      default:
        return [400, { error: 'bad_request' }];
    }
  };
  return s;
}

async function open(browser, base, s, { hash = '#applications', viewport = { width: 375, height: 667 } } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(PROJECT + '/functions/v1/desk', async (route) => {
    const [status, body] = s.answer(JSON.parse(route.request().postData() || '{}'));
    await new Promise((ok) => setTimeout(ok, 40));
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route(PROJECT + '/storage/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(PROJECT + '/auth/**', (route) => route.fulfill({ status: 400, body: '{}' }));
  await page.addInitScript(() => {
    localStorage.setItem('surr.desk.session', JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  });
  await page.goto(base + '/desk/' + hash);
  return { page, errors };
}
const texts = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
async function listShown(page) { await page.waitForSelector('.ap, .line', { timeout: 5000 }); }

export async function deskList() {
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
      // DK-2: nobody waiting → the desk's existing empty line, no group.
      {
        const { page } = await open(browser, base, standIn([]));
        await listShown(page);
        check(ename, 'nobody waiting: the empty line', (await texts(page, '.line')).includes('nothing waiting.') && !(await page.$('.group')));
        await page.close();
      }
      // DK-2: only member-code people; only others → one group each.
      for (const [label, list, want] of [
        ['only member codes', [person(1, { from: 'leanne' }), person(2, { from: 'zodi' })], 'from a member · 2'],
        ['only others', [person(1), person(2), person(3)], 'everyone else · 3'],
      ]) {
        const { page } = await open(browser, base, standIn(list));
        await listShown(page);
        const groups = await texts(page, '.group');
        check(ename, `${label}: one group`, groups.length === 1 && groups[0].toLowerCase() === want, groups.join(' | '));
        await page.close();
      }
      // The mixed list: groups, order (oldest first in each), the right-hand words, the count in the bar.
      {
        const { page, errors } = await open(browser, base, standIn(MIXED));
        await listShown(page);
        const groups = (await texts(page, '.group')).map((g) => g.toLowerCase());
        check(ename, 'two groups, member codes on top', groups.join(' | ') === 'from a member · 3 | everyone else · 3', groups.join(' | '));
        const handles = await texts(page, '.ap strong');
        check(ename, 'oldest first in each group', handles.join(' ') === '@person4 @person2 @person6 @person1 @person5 @person3', handles.join(' '));
        const right = await texts(page, '.ap .r');
        check(ename, 'from @handle on the first group', right.slice(0, 3).join(',') === 'from @zodi,from @leanne,from @leanne', right.join(','));
        check(ename, 'how long on the second group', /^\d+ days$/.test(right[3]) && /^\d+h$/.test(right[5]), right.slice(3).join(','));
        check(ename, 'the bar: applications, 6 waiting', (await page.textContent('.bar')).replace(/\s+/g, ' ').includes('applications') && (await page.textContent('.bar')).includes('6 waiting'));
        await page.screenshot({ path: `${OUT}/${ename}-list.png`, fullPage: true });
        check(ename, 'no page error', !errors.length, errors.join('; '));
        await page.close();
      }
      // DK-3: approve, decline, later — back on the list each time.
      {
        const s = standIn(MIXED);
        const { page } = await open(browser, base, s);
        await listShown(page);
        await page.click('.ap >> nth=0');
        await page.waitForSelector('button.btn.go');
        check(ename, 'a row opens the person as today', (await page.textContent('.who strong')) === '@person4' && !!(await page.$('text=decline')));
        await page.screenshot({ path: `${OUT}/${ename}-one.png` });
        await page.click('button.btn.go');
        await page.waitForSelector('.ap');
        let handles = await texts(page, '.ap strong');
        check(ename, 'approve → back on the list, row gone', handles.length === 5 && !handles.includes('@person4'), handles.join(' '));
        await page.click('.ap >> text=@person1');
        await page.waitForSelector('button.btn.go');
        await page.click('text=decline');
        await page.click('#sheet-yes');
        await page.waitForSelector('.ap');
        handles = await texts(page, '.ap strong');
        check(ename, 'decline → back on the list, row gone', handles.length === 4 && !handles.includes('@person1'), handles.join(' '));
        await page.click('.ap >> text=@person3');
        await page.waitForSelector('text=later');
        await page.click('text=later');
        await page.waitForSelector('.ap');
        handles = await texts(page, '.ap strong');
        check(ename, 'later → back on the list, row still there', handles.length === 4 && handles.includes('@person3'), handles.join(' '));
        await page.click('.ap >> text=@person5');
        await page.waitForSelector('text=later');
        await page.click('.bar a.back');
        await page.waitForSelector('.ap');
        check(ename, '‹ applications → back on the list', (await texts(page, '.ap strong')).length === 4);
        await page.close();
      }
      // DK-4: decided by someone else while the list was open.
      {
        const s = standIn(MIXED, { decidedElsewhere: [id(2)] });
        const { page } = await open(browser, base, s);
        await listShown(page);
        await page.click('.ap >> text=@person2');
        await page.waitForSelector('text=later');
        const line = await page.textContent('.line');
        check(ename, 'decided elsewhere: says who and when', /^approved by someone else · /.test(line), line);
        await page.click('text=later');
        await page.waitForSelector('.ap');
        check(ename, 'decided elsewhere: gone from the list', !(await texts(page, '.ap strong')).includes('@person2'));
        await page.close();
      }
      // The review email's link (one person) → after the decision, the list.
      {
        const { page } = await open(browser, base, standIn(MIXED), { hash: '#application-' + id(5) });
        await page.waitForSelector('button.btn.go');
        await page.click('button.btn.go');
        await page.waitForSelector('.ap');
        check(ename, 'from the email link: decision → the list', !(await texts(page, '.ap strong')).includes('@person5'));
        await page.close();
      }
      // DK-6: a 30-character handle, a two-word city, no selfie: nothing overlaps, a plain grey circle.
      {
        const long = person(9, { from: 'abcdefghijklmnopqrstuvwxyz1234', handle: 'zyxwvutsrqponmlkjihgfedcba4321', city: 'rio de janeiro', selfie: false });
        const plain = person(10, { handle: 'zyxwvutsrqponmlkjihgfedcba9876', city: 'new york', selfie: false, hours: 3 });
        for (const vp of [{ width: 320, height: 640 }, { width: 375, height: 667 }]) {
          const { page } = await open(browser, base, standIn([long, plain]), { viewport: vp });
          await listShown(page);
          const bad = await page.evaluate(() => {
            const out = [];
            if (document.documentElement.scrollWidth > window.innerWidth) out.push('sideways scroll');
            for (const ap of document.querySelectorAll('.ap')) {
              const parts = [...ap.children].map((c) => c.getBoundingClientRect());
              for (let i = 0; i < parts.length - 1; i++) if (parts[i].right > parts[i + 1].left + 0.5) out.push('overlap in ' + ap.textContent.slice(0, 20));
              if (ap.getBoundingClientRect().right > window.innerWidth + 0.5) out.push('row wider than the screen');
            }
            const none = document.querySelectorAll('.face.none');
            if (none.length !== 2) out.push(`${none.length} grey circles`);
            if (document.querySelector('.ap img')) out.push('a picture with no selfie');
            return out;
          });
          check(ename, `long handle, two-word city, no selfie at ${vp.width}px`, !bad.length, bad.join(', '));
          if (vp.width === 320) await page.screenshot({ path: `${OUT}/${ename}-long-320.png` });
          await page.close();
        }
      }
      // DK-2: 200 waiting → opens fast, scrolls, and a row far down opens and comes back to where it was.
      {
        const many = Array.from({ length: 200 }, (_, i) => person(100 + i, { from: i % 4 === 0 ? 'leanne' : null, hours: 400 - i }));
        const { page } = await open(browser, base, standIn(many));
        const t = Date.now();
        await listShown(page);
        const ms = Date.now() - t;
        const groups = (await texts(page, '.group')).map((g) => g.toLowerCase());
        check(ename, '200 waiting: both groups counted', groups.join(' | ') === 'from a member · 50 | everyone else · 150', groups.join(' | '));
        check(ename, `200 waiting: shown in ${ms} ms`, ms < 3000);
        const row = page.locator('.ap').nth(180);
        await row.scrollIntoViewIfNeeded();
        const y = await page.evaluate(() => window.scrollY);
        await row.click();
        await page.waitForSelector('text=later');
        await page.click('text=later');
        await page.waitForSelector('.ap');
        await page.waitForTimeout(100);
        const back = await page.evaluate(() => window.scrollY);
        check(ename, '200 waiting: later comes back to the same place', y > 1000 && Math.abs(back - y) < 4, `${y} → ${back}`);
        await page.close();
      }
      // A server from before the list (no `application_list`): the pile one at a time, as before.
      {
        const { page } = await open(browser, base, standIn(MIXED, { oldServer: true }));
        await page.waitForSelector('button.btn.go');
        check(ename, 'older server: one at a time, as before', (await page.textContent('.bar')).includes('1 of 6'));
        await page.close();
      }
      // the events lists (brief event-pages-and-own-changes): `changed … ago` on a changed row, `link` beside `take down`
      // on every row, a tap copies the event's page and says `copied`; the history reads the organiser's two lines.
      {
        const { page, errors } = await open(browser, base, standIn([]), { hash: '#events' });
        await page.waitForSelector('.evacts', { timeout: 5000 });
        const lines = await texts(page, '.row .t span');
        check(ename, 'events: a changed row says so', lines[0] === 'sat 19 dec · berlin · changed 2h ago' && lines[1] === 'sat 9 jan · lisbon', lines.join(' | '));
        const acts = await texts(page, '.evacts');
        check(ename, 'events: link before take down on every row', acts.length === 2 && acts.every((a) => a === 'linktake down'), acts.join(' | '));
        await page.evaluate(() => { window.__copied = null; document.execCommand = (c) => { window.__copied = document.activeElement && document.activeElement.value; return c === 'copy'; }; });
        await page.click('.evacts .link.w >> nth=0');
        await page.waitForFunction(() => document.querySelector('.evacts .link.w').textContent === 'copied', null, { timeout: 2000 }).catch(() => {});
        check(ename, 'events: link copies the page and says copied', (await page.evaluate(() => window.__copied)) === 'https://getsurr.com/e/aaaaaaaaaa' && (await texts(page, '.evacts .link.w'))[0] === 'copied', String(await page.evaluate(() => window.__copied)));
        await page.waitForFunction(() => document.querySelector('.evacts .link.w').textContent === 'link', null, { timeout: 3000 }).catch(() => {});
        check(ename, 'events: back to link after two seconds', (await texts(page, '.evacts .link.w'))[0] === 'link');
        await page.screenshot({ path: `${OUT}/${ename}-events-up.png` });
        await page.goto(base + '/desk/#history');
        await page.waitForSelector('.log div', { timeout: 5000 });
        const log = (await texts(page, '.log div')).map((l) => l.replace(/^.* · /, ''));
        check(ename, 'history: the organiser\'s lines', log[0] === 'heat: changed by the organiser' && log[1] === 'sal: taken down by the organiser' && log[2] === 'old: taken down', log.join(' | '));
        check(ename, 'events: no page errors', errors.length === 0, errors.join(' · '));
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
  const r = await deskList();
  console.table(r.rows);
  for (const p of r.problems) console.log('  ✗ ' + p);
  process.exitCode = r.problems.length ? 1 : 0;
}
