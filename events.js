/* events from organisers on /events (brief organiser-events in the app repo). Three calls, all only after a tap:
   - the link reader, the `event-link` function: one https address in, what the page's public event data says out
     (name, date, times, place, address, city, door, two lines, the flyer as picture data). It stores nothing.
   - the flyer upload: the browser shrinks the flyer to a JPEG of at most 1600 px on its long side and cuts the pin (the
     top square, 400 px), then puts both in the `event-inbox` bucket under a fresh folder. Strangers may add there, never
     read, list, change or delete.
   - submit_event: the words and the two paths. The same flyer folder twice is one event (a double press).
   On getsurr.com it talks to production (config.js); anywhere else, only with ?staging in the address, to the test server
   (config.js BACKPAGES_STAGING), like the contact form. Every case ends in a visible line, never `sending…` forever; on a
   failure everything typed stays. Nothing here keeps anything in the browser.

   The organiser's own link, /events/?mine={key} (brief event-pages-and-own-changes in the app repo), opens the same form in
   a third mode: no link field, filled in with what is stored (my_event), the flyer shown with `change`; `save changes →`
   sends everything to the `my-event` function (a new flyer goes through the same shrink and the same inbox first; the
   function looks up a new address and copies a new flyer, and the database stores the change whole); `take it down` asks
   once and calls my_event_down. The key travels only in the address and in those three calls, never in a referrer. A key
   that opens nothing (wrong, ended, taken down) is `nothing here.`. */
(function () {
  'use strict';
  var C = window.SURR || {};
  var page = document.getElementById('ev-page');
  if (!page || !(C.EVENTS && C.EVENTS.ON)) return;
  var MINE = (/[?&]mine=([^&#]*)/.exec(location.search) || [])[1];
  if (MINE != null) { try { MINE = decodeURIComponent(MINE); } catch (x) { MINE = ''; } MINE = MINE.slice(0, 100); }
  var mineMode = MINE != null;
  var LIVE = /(^|\.)getsurr\.com$/.test(location.hostname);
  var S = C.BACKPAGES_STAGING || {};
  var URL_ = !LIVE && /[?&]staging\b/.test(location.search) && S.URL ? S.URL : C.SUPABASE_URL;
  var KEY = URL_ === S.URL ? S.KEY : C.SUPABASE_ANON_KEY;

  var FAIL = "that didn't go through. try again in a moment.";
  var BAD_FILE = "that file didn't work. try a jpg or png.";
  var NO_READ = "couldn't read that one. fill it in below.";
  var LONG = 1600, PIN = 400, Q = 0.82, MAX_BYTES = 1572864;

  var $ = function (id) { return document.getElementById(id); };
  var start = $('ev-start'), linkForm = $('ev-link'), urlIn = $('ev-url'), said = $('ev-said');
  var form = $('ev'), file = $('ev-file'), flyerBox = $('ev-flyer'), err = form.querySelector('.err');
  var btn = form.querySelector('button.go'), sent = $('ev-sent');
  var mine = $('ev-mine'), tip = $('ev-tip'), openBtn = $('ev-open');
  if (!mineMode) start.hidden = false;

  /* the flyer as it will be sent: { flyer: Blob, pin: Blob, thumb: data URL, from: 'ra.co' | file name, folder } */
  var pic = null, kind = 'mine', busy = false, reading = 0;
  // the last flyer still being shrunk: a save waits for it, so a just-picked flyer is never left out
  var taking = Promise.resolve();

  function patience(ms) {
    if (!window.AbortController) return undefined;
    var c = new AbortController();
    setTimeout(function () { c.abort(); }, ms);
    return c.signal;
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function say(el, text) { el.textContent = text; el.hidden = !text; }

  /* ————— the pictures ————— */
  // a picture from a File (createImageBitmap reads it without an address, so the page's CSP needs no blob:) or from
  // picture data (the link reader's data: address); a file the browser cannot draw rejects.
  function decode(src) {
    if (typeof src !== 'string' && window.createImageBitmap) {
      return createImageBitmap(src).catch(function () { return viaReader(src); });
    }
    return typeof src === 'string' ? viaImg(src) : viaReader(src);
  }
  function viaReader(f) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { viaImg(r.result).then(ok, no); };
      r.onerror = no;
      r.readAsDataURL(f);
    });
  }
  function viaImg(url) {
    return new Promise(function (ok, no) {
      if (!/^data:image\/(jpeg|png|gif|webp)/.test(url)) { no(new Error('not a picture')); return; }
      var i = new Image();
      i.onload = function () { ok(i); };
      i.onerror = no;
      i.src = url;
    });
  }
  function blob(canvas, q) {
    return new Promise(function (ok, no) {
      if (canvas.toBlob) canvas.toBlob(function (b) { if (b) ok(b); else no(new Error('no jpeg')); }, 'image/jpeg', q);
      else no(new Error('no jpeg'));
    });
  }
  function shrink(img) {
    var w = img.width, h = img.height;
    if (!w || !h) return Promise.reject(new Error('empty'));
    var s = Math.min(1, LONG / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    var x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    // the pin: the top square of the flyer (the middle square of a wide one)
    var side = Math.min(w, h), sx = w > h ? (w - side) / 2 : 0;
    var p = document.createElement('canvas');
    p.width = PIN; p.height = PIN;
    var px = p.getContext('2d');
    px.fillStyle = '#000'; px.fillRect(0, 0, PIN, PIN);
    px.drawImage(img, sx, 0, side, side, 0, 0, PIN, PIN);
    var t = document.createElement('canvas'), ts = Math.min(1, 160 / Math.max(w, h));
    t.width = Math.max(1, Math.round(w * ts)); t.height = Math.max(1, Math.round(h * ts));
    t.getContext('2d').drawImage(img, 0, 0, t.width, t.height);
    var thumb = t.toDataURL('image/jpeg', 0.8);
    var f = blob(c, Q).then(function (b) { return b.size <= MAX_BYTES ? b : blob(c, 0.6); }).then(function (b) {
      if (b.size > MAX_BYTES) throw new Error('too big');
      return b;
    });
    return Promise.all([f, blob(p, Q)]).then(function (r) {
      if (img.close) img.close();
      return { flyer: r[0], pin: r[1], thumb: thumb, folder: uuid() };
    });
  }
  function take(src, from) {
    var t = decode(src).then(shrink).then(function (p) { p.from = from; pic = p; drawFlyer(); });
    taking = t.catch(function () {});
    return t;
  }
  function drawFlyer() {
    flyerBox.textContent = '';
    if (pic) {
      var row = document.createElement('div'); row.className = 'thumb';
      var im = document.createElement('img'); im.src = pic.thumb; im.alt = '';
      var sp = document.createElement('span');
      sp.appendChild(document.createTextNode((pic.site ? 'from ' + pic.from : pic.from) + ' · '));
      var ch = document.createElement('button'); ch.type = 'button'; ch.textContent = 'change';
      ch.addEventListener('click', pick);
      sp.appendChild(ch);
      row.appendChild(im); row.appendChild(sp);
      flyerBox.appendChild(row);
    } else {
      var d = document.createElement('button'); d.type = 'button'; d.className = 'drop';
      d.appendChild(document.createTextNode('add the flyer'));
      var sm = document.createElement('small'); sm.textContent = 'jpg or png'; d.appendChild(sm);
      d.addEventListener('click', pick);
      flyerBox.appendChild(d);
    }
  }
  function pick() { if (busy) return; file.value = ''; file.click(); }
  file.addEventListener('change', function () {
    var f = file.files && file.files[0];
    if (!f) return;
    openForm();
    say(err, '');
    var name = (f.name || 'flyer').slice(0, 60);
    take(f, name).then(function () { pic.site = false; drawFlyer(); }).catch(function () { say(err, BAD_FILE); });
  });

  /* ————— the form ————— */
  var F = function (n) { return form.elements[n]; };
  function openForm() {
    if (!form.hidden) return;
    form.hidden = false;
    if (!pic) drawFlyer();
  }
  $('ev-own').addEventListener('click', function () { openForm(); pick(); });

  function setKind(k) {
    kind = k;
    Array.prototype.forEach.call(form.querySelectorAll('[data-kind]'), function (b) {
      b.setAttribute('aria-checked', String(b.getAttribute('data-kind') === k));
    });
    mine.hidden = k !== 'mine'; tip.hidden = k !== 'tip';
  }
  Array.prototype.forEach.call(form.querySelectorAll('[data-kind]'), function (b) {
    b.addEventListener('click', function () { setKind(b.getAttribute('data-kind')); });
  });
  openBtn.addEventListener('click', function () {
    openBtn.setAttribute('aria-pressed', String(openBtn.getAttribute('aria-pressed') !== 'true'));
  });

  /* ————— the link ————— */
  function readLink() {
    var url = urlIn.value.trim();
    if (!url || url === lastUrl) return;
    lastUrl = url;
    var mine = ++reading;
    say(said, 'reading the link…');
    fetch(URL_ + '/functions/v1/event-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY },
      body: JSON.stringify({ url: url }),
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: patience(20000)
    }).then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (j) {
        if (mine !== reading) return;
        if (!j || !j.found) { say(said, NO_READ); openForm(); return; }
        fill(j, url);
      })
      .catch(function () { if (mine === reading) { say(said, NO_READ); openForm(); } });
  }
  function fill(j, url) {
    // a second link fills the form again: what it read replaces what was there; what it did not read is left alone
    var map = { title: j.name, date: j.date, starts: j.starts, ends: j.ends, place: j.place, address: j.address,
      city: j.city, door: j.door, blurb: j.blurb };
    Object.keys(map).forEach(function (k) {
      var v = map[k];
      if (typeof v === 'string' && v) F(k).value = v;
    });
    if (!F('link').value || F('link').dataset.from === 'link') { F('link').value = url; F('link').dataset.from = 'link'; }
    source = url;
    openForm();
    if (typeof j.image === 'string' && j.image) {
      take(j.image, j.site || 'the link').then(function () { pic.site = true; drawFlyer(); say(said, ''); })
        .catch(function () { say(said, ''); drawFlyer(); });
    } else {
      say(said, '');
      drawFlyer();
    }
  }
  var source = '', lastUrl = '';
  linkForm.addEventListener('submit', function (e) { e.preventDefault(); readLink(); });
  urlIn.addEventListener('paste', function () { setTimeout(readLink, 0); });
  urlIn.addEventListener('change', readLink);

  /* ————— sending ————— */
  var NEED = [['title', 'event name'], ['date', 'date'], ['starts', 'starts'], ['place', 'place'], ['address', 'address'], ['city', 'city']];
  function missing() {
    for (var i = 0; i < NEED.length; i++) if (!F(NEED[i][0]).value.trim()) return NEED[i][1];
    if (!mineMode && kind === 'mine' && !F('name').value.trim()) return 'your name or collective';
    if (!mineMode && kind === 'mine' && !F('email').value.trim()) return 'email';
    return '';
  }
  function fail(msg) {
    busy = false; btn.disabled = false; btn.textContent = 'send it →';
    say(err, msg);
  }
  function upload(folder, name, b) {
    return fetch(URL_ + '/storage/v1/object/event-inbox/' + folder + '/' + name, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'image/jpeg' },
      body: b, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: patience(30000)
    }).then(function (r) {
      // already there (a retry after a lost answer) is fine: the folder is this flyer's own
      if (r.ok || r.status === 409) return;
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (String(j && (j.statusCode || j.error)).indexOf('409') >= 0 || /exists/i.test(j && j.message || '')) return;
        throw new Error('upload');
      });
    });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (mineMode) { saveMine(); return; }
    if (busy) return;
    say(err, '');
    if (!pic) { say(err, 'add the flyer first.'); return; }
    var m = missing();
    if (m) { say(err, 'still missing: ' + m); return; }
    busy = true; btn.disabled = true; btn.textContent = 'sending…';
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (x) { tz = ''; }
    var v = function (n) { return F(n).value; };
    var body = {
      p_title: v('title'), p_date: v('date'), p_starts: v('starts'), p_place: v('place'), p_address: v('address'),
      p_city: v('city'), p_kind: kind, p_flyer_path: pic.folder + '/flyer.jpg', p_pin_path: pic.folder + '/pin.jpg',
      p_tz: tz || null, p_ends: v('ends') || null, p_door: v('door') || null, p_link: v('link') || null,
      p_blurb: v('blurb') || null, p_who_for: v('who_for') || null, p_note: v('note') || null,
      p_source_url: source || null,
      p_name: kind === 'mine' ? v('name') : null,
      p_email: (kind === 'mine' ? v('email') : v('tip_email')) || null,
      p_instagram: kind === 'mine' ? v('instagram') || null : null,
      p_open_to_more: kind === 'mine' && openBtn.getAttribute('aria-pressed') === 'true'
    };
    if (v('website')) body.p_hp = v('website');
    var sentPic = pic;
    upload(sentPic.folder, 'flyer.jpg', sentPic.flyer).then(function () { return upload(sentPic.folder, 'pin.jpg', sentPic.pin); }).then(function () {
      return fetch(URL_ + '/rest/v1/rpc/submit_event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: KEY },
        body: JSON.stringify(body),
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: patience(15000)
      });
    }).then(function (r) {
      if (r.ok) return null;
      return r.json().catch(function () { return {}; }).then(function (j) { return j || {}; });
    }).then(function (j) {
      if (!j) { done(sentPic); return; }
      // the function's own refusals (`still missing: …`, `that date has passed`, …) come back as they are
      fail(j.code === '22023' && j.message ? j.message : FAIL);
    }).catch(function () { fail(FAIL); });
  });
  function done(p) {
    busy = false; btn.disabled = false; btn.textContent = 'send it →';
    $('ev-sent-img').src = p.thumb;
    start.hidden = true; form.hidden = true; sent.hidden = false;
    window.scrollTo(0, 0);
  }
  $('ev-again').addEventListener('click', function () {
    form.reset(); pic = null; source = ''; delete F('link').dataset.from;
    setKind('mine'); openBtn.setAttribute('aria-pressed', 'false');
    say(said, ''); say(err, ''); urlIn.value = ''; lastUrl = '';
    sent.hidden = true; form.hidden = true; start.hidden = false;
    flyerBox.textContent = '';
    window.scrollTo(0, 0);
  });

  /* ————— the organiser's own link ————— */
  var NOTHING = 'nothing here.';
  var NO_LOAD = "that didn't load. try again in a moment.";
  var TOO_MANY = "that's enough changes for today. try again tomorrow.";
  var EDITABLE = ['title', 'date', 'starts', 'ends', 'place', 'address', 'city', 'door', 'link', 'blurb', 'who_for', 'note', 'instagram'];
  var h1 = $('ev-h1'), none = $('ev-none'), downRow = $('ev-down-row'), ask = $('ev-ask'), askErr = $('ev-ask-err');
  var saved = $('ev-saved'), gone = $('ev-gone');
  var stored = null;

  function call(path, body) {
    return fetch(URL_ + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY },
      body: JSON.stringify(body),
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: patience(30000)
    });
  }
  // the page with only one line: nothing here, or it did not load
  function only(text) {
    busy = false;
    h1.hidden = true; form.hidden = true; start.hidden = true; saved.hidden = true; gone.hidden = true;
    downRow.hidden = true; ask.hidden = true;
    say(none, text);
  }
  function showForm() {
    h1.textContent = 'change your event'; h1.hidden = false;
    saved.hidden = true; gone.hidden = true; say(none, '');
    form.hidden = false; downRow.hidden = false; ask.hidden = true;
    drawFlyer();
  }
  function fillMine(j) {
    stored = j;
    EDITABLE.forEach(function (k) { F(k).value = typeof j[k] === 'string' ? j[k] : ''; });
    pic = typeof j.flyer_path === 'string' && j.flyer_path
      ? { existing: true, thumb: URL_ + '/storage/v1/object/public/events/' + j.flyer_path, from: 'your flyer', site: false }
      : null;
    showForm();
  }
  function startMine() {
    h1.hidden = true; form.hidden = true;
    $('ev-intro').hidden = true; $('ev-kinds').hidden = true; $('ev-who-am-i').hidden = true;
    $('ev-open-row').hidden = true; $('ev-hear').hidden = true;
    setKind('mine');
    btn.textContent = 'save changes →';
    call('/rest/v1/rpc/my_event', { p_key: MINE }).then(function (r) {
      // a refusal (a key of no use, or too many wrong ones) says the same as an unknown key
      if (!r.ok) { only(r.status >= 400 && r.status < 500 ? NOTHING : NO_LOAD); return null; }
      return r.json().then(function (j) {
        if (j && typeof j === 'object' && j.title) fillMine(j); else only(NOTHING);
      });
    }).catch(function () { only(NO_LOAD); });
  }
  function failMine(msg) {
    busy = false; btn.disabled = false; btn.textContent = 'save changes →';
    say(err, msg);
  }
  function saveMine() {
    if (busy) return;
    say(err, '');
    var m = missing();
    if (m) { say(err, 'still missing: ' + m); return; }
    busy = true; btn.disabled = true; btn.textContent = 'saving…';
    var body = { key: MINE }, sentPic;
    EDITABLE.forEach(function (k) { body[k] = F(k).value; });
    // a flyer picked a moment ago may still be shrinking: wait for it, then send that one
    taking.then(function () {
      sentPic = pic;
      if (!sentPic) throw new Error('no flyer');
      if (sentPic.existing) return;
      body.flyer = sentPic.folder;
      return upload(sentPic.folder, 'flyer.jpg', sentPic.flyer).then(function () { return upload(sentPic.folder, 'pin.jpg', sentPic.pin); });
    }).then(function () { return call('/functions/v1/my-event', body); }).then(function (r) {
      return r.json().catch(function () { return {}; });
    }).then(function (j) {
      j = j || {};
      if (j.ok) {
        busy = false; btn.disabled = false; btn.textContent = 'save changes →';
        // the new flyer is the event's now: a later save sends it no more
        if (sentPic === pic) pic.existing = true;
        stored.title = body.title;
        h1.hidden = true; form.hidden = true; downRow.hidden = true; ask.hidden = true; saved.hidden = false;
        window.scrollTo(0, 0);
        return;
      }
      if (j.error === 'nothing') { only(NOTHING); return; }
      if (j.error === 'too_many_saves') { failMine(TOO_MANY); return; }
      if (j.error === 'refused' && typeof j.message === 'string' && j.message) { failMine(j.message); return; }
      failMine(FAIL);
    }).catch(function (e) { failMine(e && e.message === 'no flyer' ? 'add the flyer first.' : FAIL); });
  }
  $('ev-more').addEventListener('click', function () { showForm(); window.scrollTo(0, 0); });
  $('ev-down').addEventListener('click', function () {
    if (busy) return;
    $('ev-ask-q').textContent = 'take ' + String((stored && stored.title) || '').toLowerCase() + ' down?';
    say(askErr, '');
    downRow.hidden = true; ask.hidden = false;
  });
  $('ev-ask-no').addEventListener('click', function () { ask.hidden = true; downRow.hidden = false; });
  $('ev-ask-yes').addEventListener('click', function () {
    var yes = $('ev-ask-yes');
    if (yes.disabled) return;
    yes.disabled = true; say(askErr, '');
    call('/rest/v1/rpc/my_event_down', { p_key: MINE }).then(function (r) {
      if (!r.ok) { if (r.status >= 400 && r.status < 500) only(NOTHING); else throw new Error('down'); return; }
      return r.json().then(function (done) {
        if (done === true) {
          h1.hidden = true; form.hidden = true; saved.hidden = true; say(none, ''); gone.hidden = false;
          downRow.hidden = true; ask.hidden = true;
          window.scrollTo(0, 0);
        } else {
          only(NOTHING);
        }
      });
    }).catch(function () { yes.disabled = false; say(askErr, FAIL); });
  });

  if (mineMode) startMine();
})();
