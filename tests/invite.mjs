// A member's link page, getsurr.com/i/{code} (brief taste-test-opening-day, break-it row TT-41), in the browser against the
// local copy of GitHub Pages: a good code is shown as plain text and copied on either tap; no code, a bad code, a 200-character
// code and a code with <script> in it land on the first screen; nothing runs. Also: the app's address is in the AASA file.
import { readFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { serve, root } from './serve.mjs';

export async function invite() {
  const problems = [], rows = [];
  const { server, base } = await serve();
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
    if (shown !== 'FRIEND1') problems.push(`${name}: code shown as "${shown}"`);
    await page.locator('#inv-code').click();
    if (!(await page.locator('#inv-done').waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false))) problems.push(`${name}: no "copied" after tapping the code`);
    if (name === 'chromium') {
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      if (clip !== 'FRIEND1') problems.push(`${name}: clipboard is "${clip}" after the code tap`);
    }
    rows.push(`${name}: good code`);
    // a member's real code has a dash in it (SAYLESS-K7Q2MX, made by the server's my_share_link)
    await page.goto(`${base}/i/sayless-k7q2mx`);
    const dashed = await page.locator('#inv-text').innerText().catch(() => '');
    if (dashed !== 'SAYLESS-K7Q2MX') problems.push(`${name}: a member's code with a dash shown as "${dashed}"`);
    rows.push(`${name}: a member's code`);
    for (const bad of ['', 'ab', 'A'.repeat(200), '%3Cscript%3E__ran()%3C%2Fscript%3E', '-ab', 'ab-', 'a--b', 'a.b']) {
      await page.goto(`${base}/i/${bad}`);
      await page.waitForLoadState('load');
      const path = new URL(page.url()).pathname;
      if (path !== '/') problems.push(`${name}: /i/${bad.slice(0, 12)} did not land on the first screen (${path})`);
    }
    if (ran) problems.push(`${name}: a script in the address ran`);
    rows.push(`${name}: bad codes`);
    await browser.close();
  }
  server.close();
  return { problems, rows };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const r = await invite();
  console.log(r.problems.length ? r.problems.join('\n') : `ok — ${r.rows.join(', ')}`);
  process.exit(r.problems.length ? 1 : 0);
}
