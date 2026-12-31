// Builds the pages that are copies or plain pages.
// The one page is index.html — edit that, then run: node scripts/build.mjs
// It writes: the deep-link copies (rings, map, nights, list, get), the plain pages (deal, made, press, support, seen, 404, open),
// the legal pages (privacy, imprint — their text comes word for word from _legal/, which the site never serves),
// and the forwarding pages: preview/ (the old hidden addresses), beta/ and preview/beta/ (to /get/).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = '/';
const SITE = 'https://getsurr.com';
// surr's App Store page (brief berlin-app-store-words in the app repo): read from config.js (APP_URL), so the one page's links
// and the reading pages' `download now →` can never point at two different places.
const APP = (readFileSync(join(root, 'config.js'), 'utf8').match(/APP_URL:\s*'([^']+)'/) || [])[1];
if (!APP) throw new Error('config.js: APP_URL is missing');
// the taste test's switch (brief taste-test-opening-day in the app repo): TASTE_TEST_OPEN in config.js. Every page carries both
// sets of words (.tt-off this week's, .tt-on once open; site.css hides one set) and the build stamps data-tt="open" on every
// page's <html> while the switch is on, so the right words show from the first paint, with or without JavaScript.
const TT = (readFileSync(join(root, 'config.js'), 'utf8').match(/TASTE_TEST_OPEN:\s*(true|false)/) || [])[1];
if (!TT) throw new Error('config.js: TASTE_TEST_OPEN is missing (true or false)');
const TT_OPEN = TT === 'true';
// events from organisers (brief organiser-events in the app repo): EVENTS: { ON } in config.js. The build stamps data-ev="on" on
// every page's <html> while it is on; site.css hides .ev-on (the nights button, the events form) while it is off and .ev-off
// (`soon.`) while it is on, so the right one shows from the first paint, with or without JavaScript.
const EV = (readFileSync(join(root, 'config.js'), 'utf8').match(/EVENTS:\s*\{\s*ON:\s*(true|false)/) || [])[1];
if (!EV) throw new Error('config.js: EVENTS.ON is missing (true or false)');
const EV_ON = EV === 'true';

// made (brief getsurr-site-made in the app repo): made/lines.json is the one file a weekly change edits. the page and the
// one-page line are written from it. every value is escaped as text; only the backstory's four links are markup, and they live here.
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const madeFile = JSON.parse(readFileSync(join(root, 'made/lines.json'), 'utf8')).lines;
madeFile.forEach((e, i) => {
  const who = `made/lines.json, entry ${i + 1} (${e && e.date ? e.date : 'no date'})`;
  for (const k of ['date', 'headline']) if (!e[k] || typeof e[k] !== 'string') throw new Error(`${who}: "${k}" is missing`);
  if (e.kind === 'backstory') return;
  if (!e.label) throw new Error(`${who}: "label" is missing`);
  if (e.kind === 'nobar') return;
  if (e.kind) throw new Error(`${who}: unknown kind "${e.kind}"`);
  if (!Number.isInteger(e.shipped) || e.shipped < 1) throw new Error(`${who}: "shipped" must be a whole number above zero`);
  if (!Array.isArray(e.areas) || e.areas.length !== 5 || !e.areas.every((n) => Number.isInteger(n) && n >= 0))
    throw new Error(`${who}: "areas" must be five whole numbers`);
  const sum = e.areas.reduce((a, n) => a + n, 0);
  if (sum !== e.shipped) throw new Error(`${who}: the five areas add up to ${sum}, not ${e.shipped}`);
});
const barEntries = madeFile.filter((e) => !e.kind);
const AREA_NAMES = ['people', 'chats', 'going out', 'play', 'under the hood'];
const BACKSTORY = `surr was born out of years spent on the teams behind queer and lesbian initiatives, including ${[
  ['FLOORGASM', 'floorgasm.official'],
  ['MOTHER LOADING', 'mother.loading'],
  ['radar', 'radar_worldwide'],
  ['TETAS LOCAS', 'tetas__locas'],
]
  .map(([n, h]) => `<a href="https://www.instagram.com/${h}/" target="_blank" rel="noopener">${n}</a>`)
  .join(', ')
  .replace(/, ([^,]*)$/, ' and $1')}.`;
const madeBar = (e) => {
  const biggest = Math.max(...barEntries.map((x) => x.shipped));
  const w = Math.max(16, Math.round(Math.sqrt(e.shipped / biggest) * 100));
  const on = e.areas.map((n, i) => [n, i]).filter(([n]) => n > 0);
  return `<div class="work"><div class="seg" aria-hidden="true" style="width:${w}%">${on.map(([n, i]) => `<i class="a${i}" style="flex:${n}"></i>`).join('')}</div>
<p class="leg"><span>${e.shipped} things shipped</span>${on.map(([n, i]) => `<span><i class="a${i}" aria-hidden="true"></i>${AREA_NAMES[i]} ${n}</span>`).join('')}</p></div>`;
};
const madeEntry = (e) => {
  const cls = e.kind === 'backstory' ? 'e fold' : e.kind === 'nobar' ? 'e nb' : 'e';
  const note = e.kind === 'backstory' ? BACKSTORY : e.note ? esc(e.note) : '';
  return `<article class="${cls}">
<div class="meta"><span class="mono">${esc(e.date)}</span>${e.label ? `<span class="k">${esc(e.label)}</span>` : ''}</div>
<div class="txt"><h2>${esc(e.headline)}</h2>${note ? `\n<p class="n">${note}</p>` : ''}</div>
${e.kind ? '' : madeBar(e)}
</article>`;
};
const madeBody = (() => {
  const i = madeFile.findIndex((e) => e.kind === 'backstory');
  return `<p class="sub">what we made, week by week, and where it came from.</p>
<div class="made-list">
${madeFile.slice(0, i).map(madeEntry).join('\n')}
<p class="mono sep">backstory</p>
${madeFile.slice(i).map(madeEntry).join('\n')}
</div>`;
})();
const newest = barEntries[0];
const madeLine = `<a class="made-one" href="/made/"><span>made · ${esc(newest.date)}</span><b>${esc(newest.headline)} →</b></a>`;

let page = readFileSync(join(root, 'index.html'), 'utf8');
const stamped = page.replace(/<!-- made-line -->[\s\S]*?<!-- \/made-line -->/g, `<!-- made-line -->${madeLine}<!-- /made-line -->`);
if (stamped === page && !page.includes(madeLine)) throw new Error('index.html: the made-line marks are missing');
if (stamped !== page) writeFileSync(join(root, 'index.html'), stamped);
page = stamped;

const write = (rel, html) => {
  const f = join(root, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, html);
};

// deep links: the same page, its own title; the page reads its path and opens the branch.
// the drive is not one of them: drive/ is a page of its own (drive/index.html, by hand)
const branches = {
  rings: 'mood rings · surr',
  map: 'map · surr',
  nights: 'nights · surr',
  list: 'get surr',
  get: 'surr',
};
for (const [slug, title] of Object.entries(branches)) {
  write(
    `${slug}/index.html`,
    page
      .replace('<title>surr</title>', `<title>${title}</title>`)
      .replace(`content="${SITE}/">`, `content="${SITE}/${slug}/">`),
  );
}

// plain pages
const DEAL = [
  "For dating, hooking up, making out — or just seeing who's around. Not for networking, selling or bots.",
  'No cis men. No exceptions.',
  "What's here stays here — no screenshots, no outing anyone.",
  `<span class="tt-off">You need a code. Every member has three. None? <a href="${BASE}list/">We'll email you one</a>.</span><span class="tt-on">Free in every city until membership starts in spring. No code needed until 31 January.</span>`,
  'A real person approves every profile. No fakes, no catfish.',
];
const mail = '<a href="mailto:hello@getsurr.com">hello@getsurr.com</a>';
// the footer (brief getsurr-site-footer-instagram in the app repo): press is reached from support, not here; instagram is
// the one word that leaves the site, so it opens a new tab and is never the current page.
const IG = 'https://www.instagram.com/surr.sayless/';
const footer = (here) =>
  [
    ['the deal', `${BASE}deal/`],
    ['made', `${BASE}made/`],
    ['instagram', IG],
    ['support', `${BASE}support/`],
    ['imprint', `${BASE}imprint/`],
    ['privacy', `${BASE}privacy/`],
  ]
    .map(([t, h]) =>
      h === IG
        ? `<a href="${h}" target="_blank" rel="noopener">${t}</a>`
        : `<a href="${h}"${t === here ? ' aria-current="page"' : ''}>${t}</a>`,
    )
    .join('');

// the share picture and the tab icon (decision 2026-10-01-site-share-picture in the app repo): every public page,
// never the desk or the forwarding pages. index.html carries the same lines by hand.
const share = (url) => `<meta property="og:type" content="website">
<meta property="og:title" content="surr">
<meta property="og:description" content="for lesbians, sapphics, trans &amp; nonbinary people who'd rather link than scroll.">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}${BASE}img/share.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="surr">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="${BASE}img/icon-32.png">
<link rel="apple-touch-icon" sizes="180x180" href="${BASE}img/icon-180.png">`;

// a plain page's way out (seen only): a `close` word at the top right. with the page opened from the site it goes back to
// where she came from; opened from a shared link or typed, it goes to the one page. no script: the link alone goes to the door.
const closeWord = `<a class="x" href="${BASE}" data-back>close</a>`;
const closeScript = `<script>document.querySelector('[data-back]').addEventListener('click',function(e){if(document.referrer.indexOf(location.origin+'/')===0&&history.length>1){e.preventDefault();history.back();}});</script>
`;

// every reading page's one door (brief berlin-app-store-words): fixed bottom left, styled by .getapp in site.css
const getApp = `<a class="getapp" href="${APP}" target="_blank" rel="noopener">download now →</a>`;

const plain = (title, h1, body, here, path, close) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="for lesbians, sapphics, trans &amp; nonbinary people who'd rather link than scroll.">
<meta name="theme-color" content="#050505">
<title>${title}</title>
${share(SITE + BASE + path)}
<link rel="stylesheet" href="${BASE}site.css">
<link rel="preload" as="font" type="font/woff2" crossorigin href="${BASE}fonts/ArchivoExpanded.woff2">
<link rel="preload" as="font" type="font/woff2" crossorigin href="${BASE}fonts/ArchivoSemiExpandedBold.woff2">
<link rel="preload" as="font" type="font/woff2" crossorigin href="${BASE}fonts/ArchivoRegular.woff2">
<link rel="preload" as="font" type="font/woff2" crossorigin href="${BASE}fonts/FragmentMono-Regular.woff2">
</head>
<body>
<div class="plain">
<header><a href="${BASE}" class="big">surr</a><span class="mono">say less</span>${close ? closeWord : ''}</header>
<main>
${h1 ? `<h1>${h1}</h1>\n` : ''}${body}
</main>
<footer>${footer(here)}</footer>
</div>
${getApp}
${close ? closeScript : ''}</body>
</html>
`;

write(
  'deal/index.html',
  plain(
    'the deal · surr',
    'the deal',
    `<ol>\n${DEAL.map((l, i) => `<li><b>0${i + 1}</b><span>${l}</span></li>`).join('\n')}\n</ol>
<p>If someone breaks it: block, report, unmatch. It's on every profile and in every chat. You can freeze your account or delete it any time, from the you tab. A person reads every report. ${mail} if you need one.</p>`,
    'the deal',
    'deal/',
  ),
);

// the contact form (brief imprint-personal-number-out in the app repo): the imprint links /support/#contact. The markup is
// here so the labels are real without a script; contact.js sends it to the send_contact_note function (and is the page's
// only script, with config.js). Nothing is kept: the note is emailed to hello@getsurr.com and deleted.
const contactForm = `<form class="contact" id="contact" novalidate>
<p>Or write here. We answer within one working day.</p>
<label for="cf-email">Your email</label>
<input id="cf-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false">
<label for="cf-message">Your message</label>
<textarea id="cf-message" name="message" rows="6"></textarea>
<div class="hp" aria-hidden="true"><input name="website" type="text" tabindex="-1" autocomplete="off"></div>
<button class="go" type="submit">Send</button>
<p class="err" role="status" aria-live="polite" hidden></p>
</form>`;

write(
  'support/index.html',
  plain(
    'support · surr',
    'support',
    `<p>A person reads every email. ${mail}</p>
${contactForm}
<p>To delete your account: you tab → account → delete account. Everything goes with it.</p>
<p>To pause instead: you tab → account → freeze account.</p>
<p>To report or block someone: the ··· menu on their profile, or in the chat.</p>
<p>To leave the map: you tab → location, off.</p>
<p>What the map knows about you, and what keeps you safe: <a href="${BASE}seen/">seen, not tracked →</a></p>
<p>Press or investors: <a href="${BASE}press/">the press page</a>.</p>`,
    'support',
    'support/',
  ).replace('</body>', `<script src="${BASE}config.js"></script>\n<script src="${BASE}contact.js"></script>\n</body>`),
);

// seen, not tracked: the words are set once, in the sheet at the end of index.html (between the seen-words marks), where the
// one page shows them over itself; this is the same page on its own, for a direct visit, with the close word at the top right.
const seenWords = (page.match(/<!-- seen-words -->\n([\s\S]*?)\n<!-- \/seen-words -->/) || [])[1];
if (!seenWords) throw new Error('index.html: the seen-words marks are missing');
write('seen/index.html', plain('seen, not tracked · surr', 'seen, not tracked', seenWords, '', 'seen/', true));

write('made/index.html', plain('made · surr', 'made', madeBody, 'made', 'made/').replace('<div class="plain">', '<div class="plain made">'));

write(
  'press/index.html',
  plain(
    'press · surr',
    'press',
    `<p>surr is a dating app for lesbians, sapphics, trans &amp; nonbinary people, made in Berlin. <span class="tt-off">In the App Store now.</span><span class="tt-on">Free for anyone, anywhere, until spring.</span></p>
<p>Founder: Leanne Mark. Write to ${mail} — a person answers.</p>
<p>Investors: the same address, subject "backstage".</p>`,
    'press',
    'press/',
  ),
);

// a member's link page (brief taste-test-opening-day, copy E): https://getsurr.com/i/{code}. GitHub Pages cannot serve a path per
// code, so the address falls through to 404.html, which draws this page when the path is /i/ and a code (3-24 letters and
// numbers, with single dashes inside: a member's code reads SAYLESS-K7Q2MX) and is the plain "nothing here" page for everything else. /i/ alone and a bad code go to the first screen. No server
// is asked, nothing is stored: the code is read from the address, shown as plain text, and copied on a tap. the app takes the
// same address when installed (/i/* in .well-known/apple-app-site-association).
const invite = (title) => `<main class="inv" id="inv" hidden>
<a class="big inv-mark" href="${BASE}">surr</a>
<p class="mono inv-k">you're invited</p>
<button class="inv-code" id="inv-code" type="button" aria-label="copy your code"><span id="inv-text"></span><svg id="inv-ic" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 3.5v-.2A1.3 1.3 0 0 0 9.2 2H3.3A1.3 1.3 0 0 0 2 3.3v5.9A1.3 1.3 0 0 0 3.3 10.5h.2" fill="none" stroke="currentColor" stroke-width="1.2"/></svg><span id="inv-done" hidden>copied</span></button>
<p class="mono inv-k">use this code in the app to skip to the front.</p>
<a class="inv-go" id="inv-go" href="${APP}">download surr →</a>
<p class="mono inv-s">your code is copied when you tap.</p>
</main>
<script>
(function(){
  var m=location.pathname.match(/^[/]i[/]([^/]*)[/]?$/);
  if(!m)return;
  var code=''; try{code=decodeURIComponent(m[1]);}catch(e){}
  if(!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(code)||code.length<3||code.length>24){location.replace('/');return;}
  code=code.toUpperCase();
  var plain=document.querySelector('.plain'); if(plain)plain.hidden=true;
  var ga=document.querySelector('.getapp'); if(ga)ga.hidden=true;
  ${title ? "" : "document.title='surr';\n"}  var r=document.createElement('meta'); r.name='robots'; r.content='noindex'; document.head.appendChild(r);
  document.body.className='invite';
  var inv=document.getElementById('inv'); inv.hidden=false;
  document.getElementById('inv-text').textContent=code;
  if(code.length>9)document.getElementById('inv-code').classList.add('long');
  var t;
  function copy(){
    // a browser that refuses (some in-app browsers) leaves the code on screen and nothing breaks
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText)return navigator.clipboard.writeText(code).then(function(){return true;},function(){return fallback();});
    }catch(e){}
    return Promise.resolve(fallback());
  }
  function fallback(){
    try{
      var a=document.createElement('textarea'); a.value=code; a.setAttribute('readonly',''); a.style.cssText='position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(a); a.select(); a.setSelectionRange(0,code.length);
      var ok=document.execCommand('copy'); document.body.removeChild(a); return ok;
    }catch(e){return false;}
  }
  function mark(ok){
    if(!ok)return;
    document.getElementById('inv-ic').style.display='none'; var d=document.getElementById('inv-done'); d.hidden=false;
    clearTimeout(t); t=setTimeout(function(){d.hidden=true;document.getElementById('inv-ic').style.display='';},2000);
  }
  document.getElementById('inv-code').addEventListener('click',function(){copy().then(mark);});
  document.getElementById('inv-go').addEventListener('click',function(e){
    e.preventDefault(); var href=this.href, gone=false;
    function go(){if(!gone){gone=true;location.href=href;}}
    copy().then(function(ok){mark(ok);go();}); setTimeout(go,600);
  });
})();
</script>`;
// an event's own page (brief event-pages-and-own-changes in the app repo): https://getsurr.com/e/{code}. like a member's link,
// the address falls through to 404.html; e.js (which does nothing on any other address) reads the event and fills this empty
// page. e/index.html is the same page as a real one, for the hand-set Cloudflare rule /e/* → /e/ (status 200). the event's
// name is never in the html: only in the address and the server's answer.
const eventPage = `<main class="evx" id="evx" hidden>
<a class="big evx-mark" href="${BASE}">surr</a>
<div id="evx-body"></div>
</main>
<script src="${BASE}config.js"></script>
<script src="${BASE}e.js"></script>`;
write('404.html', plain('surr', 'nothing here.', `<p><a href="${BASE}">the door →</a></p>`, '', '').replace('</body>', `${invite()}\n${eventPage}\n</body>`));
// the same page as a real page (brief taste-test-loose-ends): once a Cloudflare rewrite rule sends /i/* to /i/ it answers
// 200, so a link preview (WhatsApp, Messages) reads its own title, `you're invited to surr`. the preview never holds a code or
// a name: they are only in the address, read by the script. description and picture stay the site's own. /i/ alone and a
// bad code still go to the first screen (the same script); without JavaScript it is the plain "nothing here" page.
const INVITE_TITLE = "you're invited to surr";
write(
  'i/index.html',
  plain(INVITE_TITLE, 'nothing here.', `<p><a href="${BASE}">the door →</a></p>`, '', 'i/')
    .replace('<meta property="og:title" content="surr">', `<meta property="og:title" content="${INVITE_TITLE}">`)
    .replace('<meta name="theme-color"', '<meta name="robots" content="noindex">\n<meta name="theme-color"')
    .replace('</body>', `${invite(INVITE_TITLE)}\n</body>`),
);

write(
  'e/index.html',
  plain('surr', 'nothing here.', `<p><a href="${BASE}">the door →</a></p>`, '', 'e/')
    .replace('<meta name="theme-color"', '<meta name="robots" content="noindex">\n<meta name="theme-color"')
    .replace('</body>', `${eventPage}\n</body>`),
);

// open surr (brief email-opens-the-app in the app repo): the `open surr →` button in surr's emails links
// https://getsurr.com/open. on an iphone with surr installed the app takes that link (it is the only address the app
// claims, in .well-known/apple-app-site-association); everyone else lands here — a laptop, a phone without surr, or a mail
// app that opens links in its own browser. surr:// is the app's own scheme, which iOS offers to open from a web page.
write(
  'open/index.html',
  plain(
    'open surr · surr',
    'open surr',
    `<p><a class="go" href="surr://">open surr →</a></p>
<p>if the button doesn't open the app, open surr from your home screen.</p>
<p>no app yet? <a href="${APP}" target="_blank" rel="noopener">get it here →</a></p>`,
    '',
    'open/',
  ).replace('<meta name="theme-color"', '<meta name="robots" content="noindex">\n<meta name="theme-color"'),
);

// the two pages Google Play asks for before review (brief android-store-listing in the app repo). the words are approved word
// for word (docs/PLAY_LISTING.md §8 and §9 there): the surr header names the app, and nothing else goes on them — so no
// footer and no download pill.
const bare = (title, h1, body, path) =>
  plain(title, h1, body, '', path)
    .replace(/<footer>.*<\/footer>\n/, '')
    .replace(`${getApp}\n`, '');
write(
  'delete/index.html',
  bare('delete your account · surr', '', `<p>delete your account in the app: you → account → delete account. it's gone within 30 days. no app? write to ${mail} from the address you signed up with and we'll do it by hand.</p>\n<p>your profile and content are removed. some records are kept for as long as the law requires or a report needs.</p>`, 'delete/'),
);
write(
  'safety/index.html',
  bare(
    'keeping children safe · surr',
    'keeping children safe',
    [
      'surr is a dating app for adults. you have to be 18 or over.',
      'we ban child sexual abuse and exploitation on surr in any form, including pictures, messages, grooming and any sexual interest in children.',
      'a person checks every profile and a live selfie before anyone gets in.',
      `if something's wrong, open the ··· menu on any profile or chat and tap report. you can block them there too, or write to ${mail}.`,
      'when we find child sexual abuse material or abuse, we remove it, close the account, report it to the authorities and follow the child safety laws that apply to us.',
      `child safety contact: leanne mark, ${mail}.`,
    ]
      .map((t) => `<p>${t}</p>`)
      .join('\n'),
    'safety/',
  ),
);

// the legal texts: word for word, wrapped in the plain page. the privacy policy is the generator's text as Till cleared it
// (2026-09-30); the generator's seal badge is left out because it loads from another domain.
const legal = (f) => `<div class="legal">\n${readFileSync(join(root, '_legal', f), 'utf8').trim()}\n</div>`;
write('privacy/index.html', plain('privacy · surr', 'privacy', legal('privacy-policy.html'), 'privacy', 'privacy/'));
write('imprint/index.html', plain('imprint · surr', '', legal('imprint.html'), 'imprint', 'imprint/'));

// the terms: the same words as the in-app terms (TERMS in src/features/legal/legalText.ts in the app repo), same sections,
// same order. when the app's terms change, change these with them.
const TERMS_INTRO = "the short version: be 18+, be who you say you are, treat people well, and what happens here stays here. the long version follows. last updated october 2026.";
const TERMS = [
  ["what surr is", "surr is a dating app for lesbians, sapphics, and trans and nonbinary people. we make the space; you bring the people and the conversations. we don’t write what’s posted here and we don’t control what people say to each other. we do check that every account belongs to a real person before it goes live, and we read every report. you’re responsible for how you treat people and what you share."],
  ["who it’s for", "adults only. by using surr you confirm you are 18 or older, and that anyone in the photos you share is too. surr is for lesbians, sapphics, and trans and nonbinary people. cis men aren’t welcome here. self-id is the only id that counts: we don’t police anyone’s gender, and trans women are women. if we believe an account doesn’t belong here, we can remove it."],
  ["getting in", "every signup is an application. a real person looks at your photos and a live selfie before your account goes live. an invite code may be needed to apply. when it is, the app and getsurr.com say so. a code never skips the check. we can decline an application, and we don’t have to say why. your selfie is deleted once it has been reviewed, and after 14 days at the latest if it never was. surr started in berlin and you can apply from any city. members from every city meet in world mode, and a city gets its own feed and map as more people there join. berlin members can choose to be seen in berlin only."],
  ["your account", "one account per person, and it’s yours: don’t share it, sell it or hand it over. keep your login secure; what happens through your account is on you. the details you give us must be true. your date of birth can’t be changed after signup. we can ask you to verify again if something looks off."],
  ["what you share", "you own your photos, your words and everything else you post. so that surr works, you give us permission to store it, show it to other people on surr in line with your settings, and move it through our systems. that permission ends when you delete the content or your account, except where a copy is needed to handle a report, comply with the law, or keep our systems running for a short while afterwards. by posting, you confirm you have the right to share it, that everyone in it consented, and that it’s legal. your photos are you: recent, recognisable, yours. the photos you apply with are checked before your account goes live. photos you add later show straight away, and any photo can be reported and taken down. the rules: you’re in every photo, face clear in the first. no one under 18 anywhere in a photo, yours included. no nudity and no sex acts: underwear’s fine, nothing you’d have to blur. no one else’s face in your first photo. no screenshots, weapons or hate symbols. no phone numbers or handles in the image. no ai faces. a photo that breaks these comes down; a pattern loses the account. we don’t sell what you share and we don’t use it for advertising."],
  ["what’s not allowed", "the community guidelines are part of these terms. we have no tolerance for objectionable content or abusive people. in short: nothing involving anyone under 18 (we report this). nothing non-consensual and nothing illegal. no harassment, threats, hate or bigotry. no impersonation, fake profiles, stolen photos or bots. no selling: no promo, sugar arrangements, advertising, mlm or spam. don’t take anyone off surr: no screenshotting to out, mock or expose someone, no copying profiles, messages or identities elsewhere. no scraping, automation, reverse engineering, or attempts to get around the gate. if something crosses a line, we can remove the content, freeze the account, or remove it, with or without warning."],
  ["messages", "messages are between you and the person you’re talking to. we don’t control what they say and we can’t promise they’ll keep it to themselves. your chats are private to the two of you and protected in transit and at rest. they are not end-to-end encrypted: when someone reports a conversation, a person on our team can read the reported thread to deal with it. we don’t read messages otherwise."],
  ["location", "we never store your exact location. we verify which city you’re in and keep only that, and you can switch location off at any time in your settings. on the map: faces, not pins. areas, not addresses. appearing on it is a separate choice you make in the app and can undo in one tap, and it only ever places you somewhere inside an area of about a kilometre — never your exact location, never a distance. your phone rounds your location down to that area before anything is sent to us."],
  ["safety and enforcement", "you can report, block and unmatch anyone from their profile, your chats or the feed. blocking is silent and permanent unless you undo it. every report is read by a person. we can freeze or remove accounts that break these terms or the guidelines, and we can limit what new accounts can do for their first days. an account invited by someone who keeps inviting bad actors can lose its invite privileges. if you think we got a decision about your account wrong, write to hello@getsurr.com and we’ll look again."],
  ["your data", "how we handle your data is set out in the privacy policy, which is part of these terms. the short version: we collect what the app needs, we keep it in the eu, we don’t sell it, and you can delete your account and its data from your settings at any time. the newsletter is separate and opt-in; switch it off in your settings or from any email."],
  ["it’s free", "surr has no paid tier and nothing to buy. if that ever changes we’ll tell you in the app before it does, and nothing you already have will be put behind a payment without your agreement."],
  ["our role", "we run the platform and we do our best. surr is new: things will change, break, and sometimes go away. we don’t promise that the app will always be available, that it will work exactly as expected, or that you’ll meet anyone."],
  ["liability", "we’re not responsible for what other people on surr do or say, for what happens between people who meet through surr, or for how you choose to use it. as far as the law allows, we’re not liable for indirect losses. nothing here limits liability for intent or gross negligence, for harm to life, body or health, or for anything that can’t be limited under the law where you live. if your local consumer law gives you more rights than these terms, those rights still apply."],
  ["ending things", "you can delete your account at any time from your settings. that removes your profile and content from surr; some records are kept for as long as the law requires or a report needs. we can end your account for breaking these terms or the guidelines, for keeping surr safe, or if we stop running the service. where we can, we’ll tell you why."],
  ["changes", "we’ll update these terms as surr grows. when we make a meaningful change we’ll tell you in the app or by email before it takes effect. if you keep using surr after that, you accept the new terms. if you don’t, delete your account."],
  ["apple", "if you use surr on an iphone, these terms are between you and us, not apple. apple has no obligation to support or maintain surr and isn’t responsible for it. apple can enforce these terms as a third party where they concern the app."],
  ["law and where", "these terms are governed by the laws of germany. if you’re a consumer in the eu, the mandatory consumer protections of the country you live in still apply, and you can bring a claim where you live."],
  ["the company behind this", "surr is operated by mother loading ug (haftungsbeschränkt), stresemannstr. 23, 10963 berlin, germany, registered at amtsgericht charlottenburg, hrb 250040, represented by leanne mark. vat id de360762507."],
  ["contact", "support, questions and legal notices: hello@getsurr.com. reports: the report button in the app, or the same address."],
];
write(
  'terms/index.html',
  plain(
    'terms · surr',
    'terms',
    `<div class="legal">\n<p>${TERMS_INTRO}</p>\n${TERMS.map(([l, b]) => `<h2>${l}</h2>\n<p>${b}</p>`).join('\n')}\n</div>`,
    '',
    'terms/',
  ),
);

// the allies' door: getsurr.com/drive/allies/ is the drive page with the door set (drive.js reads data-door and opens on section 03).
// it is a door, not a page of its own: always noindex, canonical to /drive/ — so switch-on never has to touch it.
const drivePage = readFileSync(join(root, 'drive/index.html'), 'utf8');
write(
  'drive/allies/index.html',
  drivePage
    .replace('<html lang="en"', '<html lang="en" data-door="allies"')
    .replace(/<!-- hidden until the drive is public[^\n]*-->\n<meta name="robots" content="noindex">\n/, '')
    .replace(
      '<meta name="theme-color"',
      `<meta name="robots" content="noindex">\n<link rel="canonical" href="${SITE}${BASE}drive/">\n<meta name="theme-color"`,
    ),
);

// the old hidden addresses: each forwards to its live address, and is never indexed
const forward = (to) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${to}">
<link rel="canonical" href="https://getsurr.com${to}">
<title>surr</title>
</head>
<body style="background:#050505;color:#E8E8E8;font-family:ui-monospace,Menlo,monospace;font-size:12px;padding:24px"><a href="${to}" style="color:inherit">surr →</a></body>
</html>
`;
const moved = ['', ...Object.keys(branches).filter((k) => k !== 'get'), 'drive', 'deal', 'press', 'support'];
for (const slug of moved) write(`preview/${slug ? slug + '/' : ''}index.html`, forward(`${BASE}${slug ? slug + '/' : ''}`));
// the old address of the getting-in part: /beta/ (links, emails, printed flyers) and /preview/beta/ land on /get/
for (const f of ['beta/index.html', 'preview/beta/index.html']) write(f, forward(`${BASE}get/`));

// the guidelines are the deal: the welcome email links /guidelines
write('guidelines/index.html', forward(`${BASE}deal/`));

// the stamp: every page asks for its scripts and styles as name.js?v=<first 8 of the file's hash>, so a change reaches a
// browser at once instead of after Cloudflare's 4-hour keep (2026-10-22: the nights tap that starts the mix sat unseen
// behind an old site.js). index.html and the hand-made pages are stamped in place too, so the next build starts from them.
const stamp = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'tests', '_legal', '.git', 'fonts', 'img'].includes(e.name)) stamp(f); continue; }
    if (!e.name.endsWith('.html')) continue;
    const html = readFileSync(f, 'utf8');
    const out = html.replace(/<html\b[^>]*>/, (tag) => {
      let t = tag.replace(/ data-tt="open"/g, '').replace(/ data-ev="on"/g, '');
      if (TT_OPEN) t = t.replace(/>$/, ' data-tt="open">');
      return EV_ON ? t.replace(/>$/, ' data-ev="on">') : t;
    }).replace(/((?:src|href)=")([^":?#]+\.(?:js|css))(?:\?v=[0-9a-f]*)?"/g, (m, a, url) => {
      const file = url.startsWith('/') ? join(root, url) : join(dirname(f), url);
      if (!existsSync(file)) return m;
      return `${a}${url}?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8)}"`;
    });
    if (out !== html) writeFileSync(f, out);
  }
};
stamp(root);

console.log(`built: ${Object.keys(branches).length} deep-link copies, deal, support, seen, press, delete, safety, 404, e, open, privacy, imprint, terms, the allies door, ${moved.length + 2} forwarding pages, guidelines`);
