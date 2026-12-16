/* an event's own page, getsurr.com/e/{code} (brief event-pages-and-own-changes in the app repo). GitHub Pages cannot serve a
   path per code, so /e/{code} falls through to 404.html (or, once the hand-set Cloudflare rule serves e/index.html for /e/*,
   lands there with status 200); both carry this script and the empty page it fills. It reads one event with the
   get_event_page function — anyone may call it, it answers only what a member sees on the event in the app (no sender, no
   member, no count) — and draws it: the flyer, the name, the date and times on the event's own clock, place · address · city,
   door and the ticket link, the two lines, then one of three endings. Anything that is not a yes event (unknown, a no, still
   waiting, taken down) is the one line `nothing here.`. On getsurr.com it reads production (config.js); anywhere else, only
   with ?staging in the address, the test server, like the events form. Nothing is kept in the browser. */
(function () {
  'use strict';
  var m = location.pathname.match(/^\/e\/([^/]*)\/?$/);
  if (!m) return;
  var C = window.SURR || {};
  var LIVE = /(^|\.)getsurr\.com$/.test(location.hostname);
  var S = C.BACKPAGES_STAGING || {};
  var URL_ = !LIVE && /[?&]staging\b/.test(location.search) && S.URL ? S.URL : C.SUPABASE_URL;
  var KEY = URL_ === S.URL ? S.KEY : C.SUPABASE_ANON_KEY;
  var page = document.getElementById('evx'), box = document.getElementById('evx-body');
  if (!page || !box || !URL_) return;

  var code = '';
  try { code = decodeURIComponent(m[1]).toLowerCase(); } catch (x) { code = ''; }
  var plain = document.querySelector('.plain'); if (plain) plain.hidden = true;
  var ga = document.querySelector('.getapp'); if (ga) ga.hidden = true;
  document.title = 'surr';
  if (!document.querySelector('meta[name=robots]')) {
    var r = document.createElement('meta'); r.name = 'robots'; r.content = 'noindex'; document.head.appendChild(r);
  }
  document.body.className = 'event';
  page.hidden = false;

  var WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // `sat 19 dec` and `22:00` from the event's own wall clock (`YYYY-MM-DDTHH:MM`, as typed at the place)
  function day(local) {
    var d = /^(\d{4})-(\d{2})-(\d{2})/.exec(local || '');
    if (!d) return '';
    var w = new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])).getUTCDay();
    return WEEK[w] + ' ' + (+d[3]) + ' ' + MONTHS[+d[2] - 1];
  }
  function time(local) { var t = /T(\d{2}:\d{2})/.exec(local || ''); return t ? t[1] : ''; }
  // a web address as it is; `www.…` or `site.com/…` with https; `@name` or `name` as an instagram profile; else no link
  function href(v) {
    var s = String(v || '').trim();
    if (/^https?:\/\/[^\s]+$/i.test(s)) return s;
    if (/^www\.[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(s) || /^[a-z0-9.-]+\.[a-z]{2,}\/\S*$/i.test(s)) return 'https://' + s;
    var h = s.replace(/^@/, '');
    return /^[a-z0-9._]{1,30}$/i.test(h) ? 'https://www.instagram.com/' + h + '/' : null;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function line(parts) {
    var p = el('span', 'evx-l');
    parts.filter(function (x) { return x; }).forEach(function (x, i) {
      if (i) p.appendChild(document.createTextNode(' · '));
      p.appendChild(typeof x === 'string' ? document.createTextNode(x) : x);
    });
    return p;
  }
  function only(text) { box.textContent = ''; box.appendChild(el('p', 'evx-only', text)); }

  function draw(j) {
    var ended = j.ended === true;
    var city = String(j.city || '').toLowerCase();
    box.textContent = '';
    if (ended) page.classList.add('gone');
    if (typeof j.flyer_path === 'string' && /^[a-z0-9/._-]+$/i.test(j.flyer_path)) {
      var img = el('img', 'evx-fl');
      img.alt = '';
      img.decoding = 'async';
      img.src = URL_ + '/storage/v1/object/public/events/' + j.flyer_path;
      box.appendChild(img);
    }
    box.appendChild(el('h1', 'evx-t', String(j.title || '').toLowerCase()));
    var facts = el('p', 'evx-facts');
    if (ended) {
      facts.appendChild(line([day(j.starts_local), j.place_name, city]));
    } else {
      var start = time(j.starts_local), end = time(j.ends_local);
      facts.appendChild(line([day(j.starts_local), end ? start + ' to ' + end : start]));
      facts.appendChild(line([j.place_name, j.address, city]));
      var to = href(j.link), a = null;
      if (to) {
        a = el('a', null, 'tickets →');
        a.href = to; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow';
      }
      if (j.door || a) facts.appendChild(line([j.door ? 'door ' + j.door : null, a]));
    }
    box.appendChild(facts);
    if (!ended && j.blurb) box.appendChild(el('p', 'evx-two', j.blurb));
    box.appendChild(el('div', 'evx-gap'));
    var foot = el('div', 'evx-end');
    var said = 'listed on surr, the dating app and social club for lesbians and sapphics.';
    if (ended) said = "this one's over. what's on next is in surr.";
    else if (!j.map_open) said += ' it goes on the ' + city + ' map the day it opens.';
    foot.appendChild(el('p', null, said));
    var go = el('a', 'evx-go', 'get surr →');
    go.href = (C.BASE || '/') + 'get/';
    foot.appendChild(go);
    box.appendChild(foot);
  }

  if (!/^[a-z0-9]{10}$/.test(code)) { only('nothing here.'); return; }
  var ctl = window.AbortController ? new AbortController() : null;
  if (ctl) setTimeout(function () { ctl.abort(); }, 15000);
  fetch(URL_ + '/rest/v1/rpc/get_event_page', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: KEY },
    body: JSON.stringify({ p_code: code }),
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined
  }).then(function (res) {
    if (!res.ok) throw new Error('status');
    return res.json();
  }).then(function (j) {
    if (j && typeof j === 'object' && j.title) draw(j);
    else only('nothing here.');
  }).catch(function () { only("that didn't load. try again in a moment."); });
})();
