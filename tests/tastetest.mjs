// The taste test's switch (brief taste-test-opening-day in the app repo, break-it rows TT-39 and TT-40), in the browser
// against the local copy of GitHub Pages. Off is the pages as built (config.js TASTE_TEST_OPEN: false). On is the same pages
// with data-tt="open" on <html>, exactly what scripts/build.mjs stamps when the switch is true, so no file is changed here.
// Off: no once-open word shows. On: no `outside berlin?` (the drive's `a weekend outside Berlin` is its own words), no `you need a code`, no `type your code`, no step at 50, anywhere;
// the list form sent once open says `We'll write when it's ready.` (the server is stood in for; nothing is written anywhere).
import { chromium, webkit } from '@playwright/test';
import { serve } from './serve.mjs';

const PAGES = ['/', '/list/', '/get/', '/deal/', '/press/', '/seen/', '/drive/', '/drive/allies/', '/support/'];
const SIZES = [{ width: 375, height: 812 }, { width: 1280, height: 800 }];
const NEVER_ON = [/outside berlin\?/i, /you need a code/i, /type your code/i, /not in berlin yet/i, /a code comes from/i, /\bat 50\b/i, /we'll email you a code/i];
const NEVER_OFF = [/on android/i, /pick your city/i, /no code needed until/i, /free for anyone, anywhere/i, /free in every city/i, /write when it's ready/i];

// every word in the page's source, shown or not, in the state's own set: the once-open set must be hidden while off, and
// this week's set while on
async function wrongSet(page, open) {
  return page.evaluate((open) => {
    const hide = open ? '.tt-off' : '.tt-on';
    return [...document.querySelectorAll(hide)].filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.textContent.trim().slice(0, 40));
  }, open);
}

// all the text a visitor can reach: the closed fold-outs opened first, so their words count
async function allText(page) {
  return page.evaluate(() => {
    document.querySelectorAll('details').forEach((d) => { d.open = true; });
    return document.body.innerText;
  });
}

export async function tastetest() {
  const { server, base } = await serve();
  const rows = [], problems = [];
  for (const [ename, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch();
    for (const open of [false, true]) {
      for (const size of SIZES) {
        const ctx = await browser.newContext({ viewport: size });
        if (open) {
          await ctx.route(/^[^?#]*(\/|\.html)(\?.*)?$/, async (route) => {
            const res = await route.fetch();
            const body = (await res.text()).replace(/<html\b([^>]*)>/, '<html$1 data-tt="open">');
            await route.fulfill({ response: res, body });
          });
        }
        for (const path of PAGES) {
          const page = await ctx.newPage();
          await page.goto(base + path, { waitUntil: 'load' });
          await page.waitForTimeout(300);
          const stamped = await page.evaluate(() => document.documentElement.getAttribute('data-tt'));
          if ((stamped === 'open') !== open) problems.push(`${ename} ${path}: data-tt is ${stamped}`);
          const wrong = await wrongSet(page, open);
          if (wrong.length) problems.push(`${ename} ${open ? 'on' : 'off'} ${size.width} ${path}: shows ${wrong.join(' | ')}`);
          const text = await allText(page);
          for (const re of open ? NEVER_ON : NEVER_OFF) if (re.test(text)) problems.push(`${ename} ${open ? 'on' : 'off'} ${size.width} ${path}: says ${re}`);
          await page.close();
        }
        rows.push(`${ename} ${open ? 'on' : 'off'} ${size.width}`);
        await ctx.close();
      }
    }

    // TT-40: the list once open — sent empty, with a bad email, then twice fast: the usual refusals, one call, the android line
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
    await ctx.route(/^[^?#]*(\/|\.html)(\?.*)?$/, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()).replace(/<html\b([^>]*)>/, '<html$1 data-tt="open">') });
    });
    let calls = 0;
    await ctx.route(/\/rest\/v1\/rpc\/join_waitlist/, async (route) => {
      calls++;
      const b = JSON.parse(route.request().postData() || '{}');
      await new Promise((ok) => setTimeout(ok, 300));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(String(b.p_email || '').trim())) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '22023', message: "that's not an email" }) });
      return route.fulfill({ status: 204, body: '' });
    });
    const page = await ctx.newPage();
    await page.goto(base + '/list/', { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const f = page.locator('form.list:visible').first();
    const btn = f.locator('button.go');
    const err = page.locator('form.list:visible .err:not([hidden])').first();
    await btn.click();
    const e1 = await err.waitFor({ timeout: 8000 }).then(() => err.innerText(), () => '(nothing)');
    if (!/not an email/i.test(e1)) problems.push(`${ename} on: the list sent empty said "${e1}"`);
    await f.locator('[name=email]').fill('nope');
    await f.locator('[name=city]').fill('lisbon');
    await btn.click();
    await page.waitForTimeout(600);
    const e2 = await err.innerText().catch(() => '(nothing)');
    if (!/not an email/i.test(e2)) problems.push(`${ename} on: the list with a bad email said "${e2}"`);
    const before = calls;
    await f.locator('[name=email]').fill('droid@getsurr.de');
    await btn.click();
    await btn.click({ force: true }).catch(() => {});
    const done = page.locator('p.done').first();
    const said = await done.waitFor({ timeout: 8000 }).then(() => done.innerText(), () => '(nothing)');
    if (said.trim() !== "We'll write when it's ready.") problems.push(`${ename} on: after sending the list said "${said}"`);
    if (calls - before !== 1) problems.push(`${ename} on: two fast taps sent ${calls - before} times`);
    rows.push(`${ename} on: the android list`);
    await ctx.close();
    await browser.close();
  }
  server.close();
  return { rows, problems };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const r = await tastetest();
  console.log(r.problems.length ? r.problems.join('\n') : `ok — ${r.rows.join(', ')}`);
  process.exit(r.problems.length ? 1 : 0);
}
