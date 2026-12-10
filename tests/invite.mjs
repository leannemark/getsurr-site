// A member's link page, getsurr.com/i/{code} (brief taste-test-opening-day, break-it row TT-41), in the browser against the
// local copy of GitHub Pages: a good code is shown as plain text and copied on either tap; no code, a bad code, a 200-character
// code and a code with <script> in it land on the first screen; nothing runs. Also: the app's address is in the AASA file.
// Run twice (brief taste-test-loose-ends): as GitHub Pages answers today (through 404.html), and with the Cloudflare rewrite
// rule (/i/* → i/index.html, 200). With the rule, a link-preview robot (no JavaScript) reads the title `you're invited to surr`,
// and the answer holds no code.
import { readFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { serve, root } from './serve.mjs';

const TITLE = "you're invited to surr";

export async function invite() {
  const problems = [], rows = [];
  for (const rewrite of [false, true]) await run(rewrite, problems, rows);
  return { problems, rows };
}

async function run(rewrite, problems, rows) {
  const way = rewrite ? 'rewrite' : '404';
  const { server, base } = await serve(0, { rewrite });
  if (rewrite) {
    // the robot's view: status, title, and no code in what it reads
    for (const path of ['/i/SAYLESS-K7Q2MX', '/i/SAYLESS-K7Q2MX/']) {
      const r = await fetch(base + path);
      const html = await r.text();
      if (r.status !== 200) problems.push(`rewrite: ${path} answered ${r.status}`);
      if (!html.includes(`<title>${TITLE}</title>`) || !html.includes(`<meta property="og:title" content="${TITLE}">`)) problems.push(`rewrite: ${path} has no invite title`);
      if (/K7Q2MX/i.test(html)) problems.push(`rewrite: ${path} holds the code`);
      if (!html.includes('<meta name="robots" content="noindex">')) problems.push(`rewrite: ${path} lost noindex`);
    }
    rows.push('rewrite: robot preview');
  }
  const aasa = JSON.parse(readFileSync(`${root}/.well-known/apple-app-site-association`, 'utf8'));
  const comps = aasa.applinks.details.flatMap((d) => d.components.map((c) => c['/']));
  if (!comps.includes('/i/*') || !comps.includes('/open')) problems.push(`aasa: /i/* and /open must both be listed, got ${comps.join(', ')}`);
  for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await engine.launch();
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, permissions: name === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [] });
    const page = await ctx.newPage();
    let ran = false;
    await page.exposeFunction('__ran', () => { ran = true; });
    await page.goto(`${base}/i/friend1`);
    const shown = await page.locator('#inv-text').innerText();
    if (shown !== 'FRIEND1') problems.push(`${way} ${name}: code shown as "${shown}"`);
    await page.locator('#inv-code').click();
    if (!(await page.locator('#inv-done').waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false))) problems.push(`${way} ${name}: no "copied" after tapping the code`);
    if (name === 'chromium') {
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      if (clip !== 'FRIEND1') problems.push(`${way} ${name}: clipboard is "${clip}" after the code tap`);
    }
    rows.push(`${way} ${name}: good code`);
    // a member's real code has a dash in it (SAYLESS-K7Q2MX, made by the server's my_share_link)
    await page.goto(`${base}/i/sayless-k7q2mx`);
    const dashed = await page.locator('#inv-text').innerText().catch(() => '');
    if (dashed !== 'SAYLESS-K7Q2MX') problems.push(`${way} ${name}: a member's code with a dash shown as "${dashed}"`);
    // with a slash at the end too
    await page.goto(`${base}/i/SAYLESS-K7Q2MX/`);
    const slashed = await page.locator('#inv-text').innerText().catch(() => '');
    if (slashed !== 'SAYLESS-K7Q2MX') problems.push(`${way} ${name}: the code with a slash after it shown as "${slashed}"`);
    rows.push(`${way} ${name}: a member's code`);
    for (const bad of ['', 'x', 'ab', 'A'.repeat(200), '%3Cscript%3E__ran()%3C%2Fscript%3E', '-ab', 'ab-', 'a--b', 'a.b']) {
      await page.goto(`${base}/i/${bad}`);
      await page.waitForLoadState('load');
      const path = new URL(page.url()).pathname;
      if (path !== '/') problems.push(`${way} ${name}: /i/${bad.slice(0, 12)} did not land on the first screen (${path})`);
    }
    if (ran) problems.push(`${way} ${name}: a script in the address ran`);
    rows.push(`${way} ${name}: bad codes`);
    await browser.close();
  }
  server.close();
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const r = await invite();
  console.log(r.problems.length ? r.problems.join('\n') : `ok — ${r.rows.join(', ')}`);
  process.exit(r.problems.length ? 1 : 0);
}
