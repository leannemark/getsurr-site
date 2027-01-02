/* the desk. talks only to the surr project in config.js: the auth server for
   the email code, and the `desk` function for everything else. it holds the
   public key and the signed-in person's own session, nothing more — every
   power is checked on the server. all text goes in as text, never as markup. */
(function () {
  'use strict';

  var CFG = window.DESK;
  var BASE = CFG.SUPABASE_URL.replace(/\/$/, '');
  var KEY = CFG.SUPABASE_ANON_KEY;
  var STORE = 'surr.desk.session';
  var TZ = 'Europe/Berlin';
  var UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  var SIGNED = BASE + '/storage/v1/object/sign/';
  var EVENT_PUBLIC = BASE + '/storage/v1/object/public/events/'; // a said-yes flyer (organiser-events)
  var app = document.getElementById('app');

  var COPY = {
    failed: "that didn't go through. try again.",
    empty: 'nothing waiting.',
    gone: 'someone who has left',
    emailFailed: "the email didn't go out. nothing was sent.",
  };
  var TITLES = { applications: 'applications', reports: 'reports', list: 'the list', feedback: 'feedback', back_pages: 'back pages', events: 'events' };

  /* ---------- tiny dom ---------- */

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  var gen = 0; // bumped per screen load; a late answer for an older screen is dropped
  function show() {
    app.textContent = '';
    for (var i = 0; i < arguments.length; i++) add(app, arguments[i]);
    window.scrollTo(0, 0);
  }
  // Only signed links from our own project ever become an image.
  function safeImg(url) {
    return typeof url === 'string' && url.indexOf(SIGNED) === 0 ? url : null;
  }
  // An event's flyer: a signed inbox link while it waits, the public bucket once it is a yes.
  function eventImg(url) {
    return safeImg(url) || (typeof url === 'string' && url.indexOf(EVENT_PUBLIC) === 0 ? url : null);
  }

  /* ---------- time, in berlin ---------- */

  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sept', 'oct', 'nov', 'dec'];
  var DAYS = { Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat' };
  var fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  function parts(ts) {
    var o = {};
    fmt.formatToParts(new Date(ts)).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  function day(ts) {
    var p = parts(ts);
    return p.day + ' ' + MONTHS[Number(p.month) - 1];
  }
  function clock(ts) {
    var p = parts(ts);
    return (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
  }
  function stamp(ts) { return day(ts) + ' ' + clock(ts); }
  function today() {
    var p = parts(Date.now());
    return (DAYS[p.weekday] || p.weekday.toLowerCase()) + ' ' + day(Date.now());
  }
  function since(ts) {
    var m = Math.max(1, Math.round((Date.now() - new Date(ts).getTime()) / 60000));
    if (m < 60) return m + ' min';
    var hrs = Math.round(m / 60);
    if (hrs < 48) return hrs + 'h';
    return Math.round(hrs / 24) + ' days';
  }
  function ordinal(n) {
    var t = n % 100;
    if (t >= 11 && t <= 13) return n + 'th';
    return n + (['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  }
  function at(handle) { return handle ? '@' + handle : COPY.gone; }

  /* ---------- session ---------- */

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; }
  }
  function save(s) {
    try {
      if (s) localStorage.setItem(STORE, JSON.stringify(s));
      else localStorage.removeItem(STORE);
    } catch (e) { /* private mode: signed in for this visit only */ }
    session = s;
  }
  var session = load();
  var Expired = new Error('expired');
  var NotMine = new Error('not_member');

  function auth(path, body, token) {
    var headers = { apikey: KEY, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(BASE + '/auth/v1/' + path, {
      method: 'POST', headers: headers, body: JSON.stringify(body || {}), credentials: 'omit',
    });
  }
  function keep(data) {
    if (!data || !data.access_token || !data.refresh_token) throw new Error('no session');
    save({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    });
  }
  // Another tab may have refreshed already: always start from what is stored.
  // Only the auth server saying no (400/401) ends the login; a network blip
  // is just a failure to try again.
  function fresh() {
    var stored = load();
    if (stored) session = stored;
    if (!session) return Promise.reject(Expired);
    if (session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(session.access_token);
    var used = session.refresh_token;
    return auth('token?grant_type=refresh_token', { refresh_token: used })
      .then(function (r) {
        if (r.status === 400 || r.status === 401) {
          var now = load();
          if (now && now.refresh_token !== used) { session = now; return null; }
          throw Expired;
        }
        if (!r.ok) throw new Error('failed');
        return r.json();
      })
      .then(function (d) { if (d) keep(d); return session.access_token; });
  }

  // One call to the desk function. `expired` → the login, `not_member` → "this
  // desk isn't yours."; anything else throws for the caller to say it failed.
  function desk(action, extra) {
    var body = Object.assign({ action: action }, extra || {});
    return fresh()
      .then(function (token) {
        return fetch(BASE + '/functions/v1/desk', {
          method: 'POST',
          headers: { apikey: KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          credentials: 'omit',
        });
      })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401 || j.error === 'expired') throw Expired;
          if (r.status === 403 && j.error === 'not_member') throw NotMine;
          if (!r.ok) throw new Error(j.error || 'failed');
          return j.data;
        });
      });
  }
  // Route the two special failures; everything else is the caller's.
  function guard(err) {
    if (err === Expired) { save(null); login(); return true; }
    if (err === NotMine) { notMine(); return true; }
    return false;
  }

  /* ---------- the ask-first sheet ---------- */

  var sheet = document.getElementById('sheet');
  function ask(question, yes, no) {
    return new Promise(function (resolve) {
      document.getElementById('sheet-q').textContent = question;
      var y = document.getElementById('sheet-yes');
      var n = document.getElementById('sheet-no');
      y.textContent = yes;
      n.textContent = no;
      function done(v) {
        sheet.hidden = true;
        y.onclick = n.onclick = sheet.onclick = null;
        document.onkeydown = null;
        resolve(v);
      }
      y.onclick = function () { done(true); };
      n.onclick = function () { done(false); };
      sheet.onclick = function (e) { if (e.target === sheet) done(false); };
      document.onkeydown = function (e) { if (e.key === 'Escape') done(false); };
      sheet.hidden = false;
      n.focus();
    });
  }

  /* ---------- login ---------- */

  function login() {
    ++gen;
    var email = '';
    var msg = h('p', { class: 'line', hidden: true });
    var emailIn = h('input', { id: 'email', type: 'email', autocomplete: 'email', inputmode: 'email', autocapitalize: 'none', spellcheck: 'false', required: true });
    var codeIn = h('input', { id: 'code', class: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: '6', required: true });
    var codeForm = h('form', { class: 'form', hidden: true },
      h('label', { for: 'code', text: 'code' }), codeIn,
      h('button', { class: 'btn go', type: 'submit', text: 'open' }));
    var emailForm = h('form', { class: 'form' },
      h('label', { for: 'email', text: 'email' }), emailIn,
      h('button', { class: 'btn go', type: 'submit', text: 'send code' }));

    emailForm.addEventListener('submit', function (e) {
      e.preventDefault();
      email = emailIn.value.trim().toLowerCase();
      if (!email) return;
      // The same line whatever happens: nobody learns whether an email is a desk's.
      auth('otp', { email: email, create_user: false }).catch(function () {}).then(function () {
        msg.textContent = "if that's a desk email, a code is on its way.";
        msg.className = 'line';
        msg.hidden = false;
        codeForm.hidden = false;
        codeIn.focus();
      });
    });
    codeForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var token = codeIn.value.replace(/\D/g, '');
      auth('verify', { type: 'email', email: email, token: token })
        .then(function (r) { if (!r.ok) throw new Error('bad code'); return r.json(); })
        .then(function (d) { keep(d); route(); })
        .catch(function () {
          msg.textContent = "that didn't work. try again.";
          msg.className = 'line err';
          msg.hidden = false;
        });
    });

    show(h('div', { class: 'bar' }, h('span', { class: 'name', text: 'the desk' })),
      emailForm, msg, codeForm);
    emailIn.focus();
  }

  function signOut() {
    fresh().then(function (token) { return auth('logout?scope=local', {}, token); })
      .catch(function () {})
      .then(function () {
        save(null);
        if (location.hash) history.replaceState(null, '', location.pathname);
        login();
      });
  }
  function signOutLink() {
    return h('button', { class: 'link', type: 'button', text: 'sign out', onclick: signOut });
  }

  function notMine() {
    show(h('div', { class: 'bar' }, h('span', { class: 'name', text: 'the desk' })),
      h('p', { class: 'line err', text: "this desk isn't yours." }),
      h('div', { class: 'foot' }, signOutLink()));
  }

  function failed(retry) {
    show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' })),
      h('p', { class: 'line err', text: COPY.failed }),
      retry ? h('div', { class: 'acts left' }, h('button', { class: 'btn', type: 'button', text: 'try again', onclick: retry })) : null);
  }

  /* ---------- history lines ---------- */

  function sentence(l) {
    var who = l.member + ' ';
    if (l.pile === 'events') {
      var ev = String(l.event || 'an event').toLowerCase();
      return ev + ': ' + ({ yes: 'yes', no: 'no', takedown: 'taken down', own_change: 'changed by the organiser',
        own_takedown: 'taken down by the organiser' }[l.action] || l.action);
    }
    switch (l.action) {
      case 'approve': return who + 'approved ' + at(l.handle);
      case 'decline': return who + 'declined an application';
      case 'freeze': return who + 'froze ' + at(l.handle);
      case 'lift': return who + 'lifted the freeze on ' + at(l.handle);
      case 'dismiss': return who + 'dismissed a report about ' + at(l.handle);
      case 'remove': return who + 'removed someone from surr';
      case 'send': return l.pile === 'beta' ? who + 'sent the beta link to ' + l.count : who + 'sent a code to someone on the list';
      case 'pass': return who + 'passed on someone on the list';
      case 'done': return who + 'marked feedback from ' + at(l.handle) + ' done';
      case 'reply': return who + 'sent a line to ' + at(l.handle);
      case 'keep': return who + 'kept a quote from ' + at(l.handle);
      case 'takedown': return who + 'took a quote down';
      case 'add': return who + 'made ' + at(l.handle) + ' a day one';
      case 'put_back': return who + 'put an ad back on the back pages';
      case 'ban': return who + 'banned an email on the back pages';
      case 'spoil': return who + 'spoiled ' + at(l.handle);
      case 'unspoil': return who + 'took the spoiled mark off ' + at(l.handle);
      default: return who + l.action;
    }
  }

  /* ---------- home: totals (desk-totals) ---------- */

  // Counts only, counted live on the server. The weekly change shows only when
  // it is above zero. An older server sends no totals: nothing is drawn.
  // While the door is open (desk-list-clears) `the list` is hidden; `waiting
  // for android` stands where it stood, and only when above zero. The beta
  // link's line is gone for good.
  function totalsSection(t, doorOpen) {
    if (!t) return null;
    function line(name, n, week) {
      return h('div', { text: name + ' · ' + n + (week > 0 ? ' · +' + week + ' this week' : '') });
    }
    return [h('div', { class: 'kick', text: '// totals' }), h('div', { class: 'line' },
      line('members', t.members),
      doorOpen ? null : line('the list', t.list, t.list_week),
      t.android > 0 ? line('waiting for android', t.android, t.android_week) : null,
      line('sapphic happenings', t.happenings, t.happenings_week),
      line('day ones', t.day_ones, t.day_ones_week))];
  }

  // The list pile's phone split (list-phone-question): rows on the pile by the
  // form's optional answer. An older server sends no split: nothing is drawn.
  // A server that knows the door (desk-list-clears) never has android on the
  // pile, so its split is iphone and unsaid only.
  function phoneSplit(d) {
    var t = d.totals;
    if (!t || t.list_iphone == null) return null;
    if ('door_open' in d) return 'iphone ' + t.list_iphone + ' · unsaid ' + t.list_unsaid;
    return 'iphone ' + t.list_iphone + ' · android ' + t.list_android + ' · unsaid ' + t.list_unsaid;
  }

  // While the door is open the list is hidden: `#list` or `#cities` typed by
  // hand goes to the home. An older server (no door_open) opens it as before.
  function listGate(go) {
    var my = ++gen;
    desk('home').then(function (d) {
      if (my !== gen) return;
      if (d && d.door_open === true) {
        history.replaceState(null, '', location.pathname + location.search);
        home();
      } else go();
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { listGate(go); }); });
  }

  /* ---------- the back pages: counts (back-pages-server) ---------- */

  // Yesterday's numbers, or `switched off` while the board is off.
  function backPagesLine(b) {
    if (!b.open) return 'switched off';
    var y = b.yesterday || {};
    return 'yesterday: ' + (y.visits || 0) + ' visits · ' + (y.ads || 0) + ' new ads · ' +
      (y.replies || 0) + " that's me · " + (y.takedowns || 0) + ' taken down';
  }

  /* ---------- home ---------- */

  function home() {
    var my = ++gen;
    desk('home').then(function (d) {
      if (my !== gen) return;
      var rep = d.reports, apps = d.applications, list = d.list, fb = d.feedback;
      var doorOpen = d.door_open === true;
      function pile(title, n, lineText, hot, go, line2) {
        var zero = !n;
        return h('button', { class: 'pile' + (zero ? ' zero' : ''), type: 'button', disabled: !go, onclick: go },
          h('div', { class: 't' }, h('strong', { text: title }), h('span', { text: lineText }), line2 ? h('span', { text: line2 }) : null),
          n == null ? null : h('div', { class: 'n' + (hot && n ? ' hot' : ''), text: String(n) }));
      }
      var frozen = (d.frozen || []).map(function (f) {
        return h('div', { class: 'row' },
          h('div', { class: 't' },
            h('strong', { text: at(f.handle) }),
            h('span', { text: 'frozen ' + (f.since ? day(f.since) + ' · ' : '') + (f.reason === 'admin' ? 'by the desk' : 'reports') })),
          h('button', { class: 'link', type: 'button', text: 'lift the freeze', onclick: function (e) {
            e.target.disabled = true;
            desk('lift', { profile: f.profile_id }).then(function () { if (my === gen) home(); }).catch(function (err) {
              if (my === gen && !guard(err)) failed(home);
            });
          } }));
      });
      var todayLines = (d.today || []).map(function (l) {
        return h('div', { text: clock(l.at) + ' · ' + sentence(l) });
      });
      show(
        h('div', { class: 'bar' }, h('span', { class: 'name', text: 'the desk' }), h('span', { text: today() })),
        pile('reports', rep.count, rep.count ? 'waiting ' + since(rep.oldest) : 'nothing waiting', true, function () { location.hash = 'reports'; }),
        pile('applications', apps.count, apps.count ? 'oldest ' + since(apps.oldest) + ' ago' : 'nothing waiting', false, function () { location.hash = 'applications'; }),
        d.events ? pile('events', d.events.count, d.events.count ? 'oldest ' + since(d.events.oldest) + ' ago' : 'nothing waiting', false,
          function () { location.hash = 'events'; }) : null,
        doorOpen ? null : pile('the list', list.count, list.count ? list.new + ' new since yesterday' : 'nothing waiting', false, function () { location.hash = 'list'; }, phoneSplit(d)),
        pile('feedback', fb.count,
          fb.takedowns ? fb.takedowns + (fb.takedowns === 1 ? ' quote' : ' quotes') + ' to take down'
            : fb.count ? 'oldest ' + since(fb.oldest) + ' ago' : 'nothing waiting',
          false, function () { location.hash = 'feedback'; }),
        pile('day ones', d.day_ones ? d.day_ones.count : 0, '', false, function () { location.hash = 'day-ones'; }),
        // who's sharing: an older server sends no `sharing`, and the row is not drawn.
        d.sharing ? pile("who's sharing", d.sharing.month_in || 0, d.sharing.waiting > 0 ? d.sharing.waiting + ' waiting for you' : '', false,
          function () { sharingY = 0; location.hash = 'sharing'; }) : null,
        d.back_pages ? pile('back pages', d.back_pages.count, d.back_pages.count ? 'taken down' : 'nothing waiting', false,
          function () { location.hash = 'back-pages'; }, backPagesLine(d.back_pages)) : null,
        h('div', { class: 'kick', text: '// quotes' }),
        h('div', { class: 'acts left' }, h('a', { class: 'link', href: '#quotes', text: d.quotes + ' kept →' })),
        frozen.length ? [h('div', { class: 'kick', text: '// frozen' }), frozen] : null,
        todayLines.length ? [h('div', { class: 'kick', text: '// handled today' }), h('div', { class: 'log' }, todayLines)] : null,
        totalsSection(d.totals, doorOpen),
        h('div', { class: 'grow' }),
        h('div', { class: 'foot' },
          h('span', { class: 'links' },
            doorOpen ? null : h('a', { class: 'link', href: '#cities', text: 'the list by city →' }),
            h('a', { class: 'link', href: '#history', text: 'all history →' })),
          signOutLink()));
    }).catch(function (err) { if (my === gen && !guard(err)) failed(home); });
  }

  /* ---------- history ---------- */

  function historyView() {
    var my = ++gen;
    var rows = h('div', { class: 'log' });
    var more = h('button', { class: 'link', type: 'button', text: 'more', hidden: true });
    var last = null;
    function page() {
      more.hidden = true;
      desk('history', last ? { before: last } : {}).then(function (list) {
        if (my !== gen) return;
        (list || []).forEach(function (l) {
          add(rows, h('div', { text: stamp(l.at) + ' · ' + sentence(l) }));
          last = l.at;
        });
        more.hidden = !list || list.length < 100;
        if (!rows.childNodes.length) add(rows, h('div', { text: 'nothing yet.' }));
      }).catch(function (err) { if (my === gen && !guard(err)) failed(historyView); });
    }
    more.onclick = page;
    show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { text: 'history' })),
      rows, h('div', { class: 'acts left' }, more));
    page();
  }

  /* ---------- the list by city ---------- */

  // Counted live each time it opens; counts only, never an address.
  function citiesView() {
    var my = ++gen;
    desk('cities').then(function (list) {
      if (my !== gen) return;
      var rows = (list || []).map(function (c) {
        var bits = [c.city || 'no city'];
        if (c.on_list) bits.push(c.on_list + ' on the list');
        if (c.sent) bits.push(c.sent + ' sent a code');
        return h('div', { text: bits.join(' · ') });
      });
      show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { text: 'the list by city' })),
        h('div', { class: 'log' }, rows.length ? rows : h('div', { text: 'nobody on the list yet.' })));
    }).catch(function (err) { if (my === gen && !guard(err)) failed(citiesView); });
  }

  /* ---------- day ones (doors-open-server) ---------- */

  // Everyone in with the day ones code or added by hand, newest first. Add
  // only — nobody is taken off here.
  var DAY_ONE_NO = {
    unknown: 'no one with that handle.',
    not_in: "she isn't in yet.",
    already: 'already a day one.',
  };
  function dayOnesView() {
    var my = ++gen;
    desk('day_ones').then(function (d) {
      if (my !== gen) return;
      var people = (d && d.people) || [];
      var msg = h('p', { class: 'line', hidden: true });
      var handleIn = h('input', { id: 'day-one', type: 'text', placeholder: '@handle', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: '40', required: true });
      var go = h('button', { class: 'btn go', type: 'submit', text: 'add' });
      var form = h('form', { class: 'form' },
        h('label', { for: 'day-one', text: 'add a day one by handle' }), handleIn, go);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var handle = handleIn.value.trim();
        if (!handle) return;
        go.disabled = true;
        msg.hidden = true;
        desk('day_one_add', { handle: handle }).then(function (r) {
          if (my !== gen) return;
          if (r && r.ok) {
            dayOnesView.added = r.handle;
            dayOnesView();
            return;
          }
          go.disabled = false;
          msg.textContent = DAY_ONE_NO[r && r.reason] || COPY.failed;
          msg.className = 'line err';
          msg.hidden = false;
        }).catch(function (err) {
          if (my !== gen || guard(err)) return;
          go.disabled = false;
          msg.textContent = COPY.failed;
          msg.className = 'line err';
          msg.hidden = false;
        });
      });
      var rows = people.map(function (p) {
        return h('div', { text: [at(p.handle), p.city || 'no city', 'in since ' + day(p.joined_at), p.how === 'code' ? 'code' : 'by hand'].join(' · ') });
      });
      show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { text: 'day ones · ' + (d ? d.count : 0) })),
        form, msg,
        h('div', { class: 'log' }, rows.length ? rows : h('div', { text: 'no day ones yet.' })));
      if (dayOnesView.added) {
        msg.textContent = '@' + dayOnesView.added + ' is a day one.';
        msg.className = 'line';
        msg.hidden = false;
        dayOnesView.added = null;
      }
    }).catch(function (err) { if (my === gen && !guard(err)) failed(dayOnesView); });
  }

  /* ---------- who's sharing (desk-whos-sharing) ---------- */

  // Members who brought friends in, most first, and a mark for who has been
  // spoiled. Counts only; the server orders them. A row opens the member.
  var sharingY = 0;
  function shDay(ts) { return day(ts).replace(/^0/, ''); } // `9 jan`, as the brief writes it
  function sharingView(keepPlace) {
    var my = ++gen;
    desk('sharing').then(function (d) {
      if (my !== gen) return;
      d = d || {};
      var people = d.people || [];
      var top = (d.month_in || 0) + (d.month_in === 1 ? ' friend' : ' friends') + ' brought in'
        + (d.waiting > 0 ? ' · ' + d.waiting + ' waiting for you' : '');
      var rows = people.map(function (p) {
        var sub = [p.city || 'no city',
          p.waiting > 0 ? p.waiting + ' waiting' : null,
          p.week > 0 ? '+' + p.week + ' this week' : null,
          p.spoiled_at ? 'spoiled ' + shDay(p.spoiled_at) : null].filter(Boolean).join(' · ');
        return h('button', { class: 'ap sh', type: 'button', onclick: function () {
            sharingY = window.scrollY || 0;
            location.hash = 'sharing-' + p.id;
          } },
          h('span', { class: 't' }, h('strong', { text: '@' + p.handle }), h('span', { text: sub })),
          h('span', { class: 'r', text: p['in'] + ' in' }));
      });
      show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { class: 'name', text: "who's sharing" })),
        h('div', { class: 'kick', text: '// this month' }),
        h('p', { class: 'line', text: top }),
        h('div', { class: 'kick', text: '// the generous ones' }),
        rows.length ? h('div', { class: 'shl' }, rows) : h('p', { class: 'line', text: 'nobody has brought a friend yet.' }));
      if (keepPlace && sharingY) window.scrollTo(0, sharingY);
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { sharingView(keepPlace); }); });
  }

  // One member: who they brought, newest first, and the mark. Someone no
  // longer in answers null: the page says so and offers the way back.
  function sharingPerson(pid, given) {
    var my = ++gen;
    var back = h('a', { class: 'back', href: '#sharing', text: "‹ who's sharing" });
    function draw(p) {
      if (!p) {
        show(h('div', { class: 'bar' }, back, h('span', null)),
          h('p', { class: 'line', text: COPY.gone + '.' }));
        return;
      }
      var msg = h('p', { class: 'line err', hidden: true, text: COPY.failed });
      var brought = (p.brought || []).map(function (b) {
        return h('div', { text: [at(b.handle), b.city || 'no city', b.state === 'in' ? 'in since ' + shDay(b.since) : 'waiting'].join(' · ') });
      });
      function mark(action, el) {
        el.disabled = true;
        msg.hidden = true;
        desk(action, { id: p.id }).then(function (np) { if (my === gen) draw(np); }).catch(function (err) {
          if (my !== gen || guard(err)) return;
          el.disabled = false;
          msg.hidden = false;
        });
      }
      var spoil = h('button', { class: 'btn', type: 'button', text: 'mark as spoiled', onclick: function (e) { mark('spoil', e.currentTarget); } });
      var off = p.spoiled_at ? h('button', { class: 'link', type: 'button', text: 'take it off', onclick: function (e) { mark('unspoil', e.currentTarget); } }) : null;
      show(h('div', { class: 'bar' }, back, h('span', { class: 'name', text: '@' + p.handle })),
        h('p', { class: 'line', text: p['in'] + ' in' + (p.waiting > 0 ? ' · ' + p.waiting + ' waiting' : '') }),
        h('div', { class: 'kick', text: '// who they brought' }),
        h('div', { class: 'log' }, brought),
        p.spoiled_at ? h('p', { class: 'line', text: 'spoiled ' + shDay(p.spoiled_at) }) : null,
        h('div', { class: 'acts left' }, spoil, off),
        msg);
    }
    if (given !== undefined) { draw(given); return; }
    desk('sharing_person', { id: pid }).then(function (p) { if (my === gen) draw(p); })
      .catch(function (err) { if (my === gen && !guard(err)) failed(function () { sharingPerson(pid); }); });
  }

  /* ---------- a pile, one at a time ---------- */

  // pile: 'applications' | 'reports' | 'list' | 'feedback'. queue: ids (for
  // feedback, items: a take-down with its words, or a note's id). pos: where we are.
  // single: one deep-linked item; list: one applicant opened from the list.
  var run = null;

  function openPile(pile) {
    var my = ++gen;
    desk(pile).then(function (ids) {
      if (my !== gen) return;
      if (pile === 'events') {
        run = { pile: pile, queue: ids || [], pos: 0, single: false };
        next();
        return;
      }
      if (pile === 'back_pages') {
        run = { pile: pile, queue: (ids && ids.items) || [], pos: 0, single: false, line: ids ? backPagesLine(ids) : null };
      } else {
        run = { pile: pile, queue: ids || [], pos: 0, single: false };
      }
      next();
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { openPile(pile); }); });
  }
  function openOne(pile, id) {
    run = { pile: pile, queue: [id], pos: 0, single: true };
    next();
  }

  /* ---------- applications, as a list ---------- */

  // Everyone waiting, in two groups: a member's code first (with who brought
  // her), everyone else under; oldest first in each. A row opens her as one
  // item; a decision or `later` comes back here, to where the list was.
  var listY = 0;
  function applicationsList(keepPlace) {
    var my = ++gen;
    desk('application_list').then(function (rows) {
      if (my !== gen) return;
      rows = rows || [];
      if (!rows.length) {
        show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { text: TITLES.applications })),
          h('p', { class: 'line', text: COPY.empty }),
          h('div', { class: 'acts left' }, h('a', { class: 'link', href: '#', text: '‹ the desk' })));
        return;
      }
      function oldest(a, b) { return new Date(a.applied_at).getTime() - new Date(b.applied_at).getTime(); }
      var friends = rows.filter(function (r) { return r.from_handle; }).sort(oldest);
      var others = rows.filter(function (r) { return !r.from_handle; }).sort(oldest);
      function row(r) {
        var src = safeImg(r.selfie_url);
        var place = [r.age, r.city].filter(function (x) { return x !== null && x !== undefined && x !== ''; }).join(' · ');
        return h('button', { class: 'ap', type: 'button', onclick: function () { openFromList(r.id); } },
          src ? h('img', { class: 'face', src: src, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'face none' }),
          h('span', { class: 't' }, h('strong', { text: '@' + r.handle }), place ? h('span', { text: place }) : null),
          h('span', { class: 'r' + (r.from_handle ? ' from' : ''), text: r.from_handle ? 'from @' + r.from_handle : since(r.applied_at) }));
      }
      function group(label, list) {
        return list.length ? [h('div', { class: 'group', text: label + ' · ' + list.length }), list.map(row)] : null;
      }
      show(h('div', { class: 'bar' },
          h('span', null, h('a', { class: 'back', href: '#', 'aria-label': 'the desk', text: '‹ ' }), h('span', { class: 'name', text: TITLES.applications })),
          h('span', { text: rows.length + ' waiting' })),
        group('from a member', friends),
        group('everyone else', others));
      if (keepPlace && listY) window.scrollTo(0, listY);
    }).catch(function (err) {
      if (my !== gen || guard(err)) return;
      // A server from before the list: the pile one at a time, as it was.
      if (err && err.message === 'bad_request') { openPile('applications'); return; }
      failed(function () { applicationsList(keepPlace); });
    });
  }
  function openFromList(id) {
    listY = window.scrollY || 0;
    run = { pile: 'applications', queue: [id], pos: 0, single: false, list: true };
    next();
  }
  // After an action or `later`: the next one; after a deep-linked item, the
  // rest of its pile.
  function advance() {
    Array.prototype.forEach.call(app.querySelectorAll('button'), function (b) { b.disabled = true; });
    if (run.single) { location.hash = run.pile; return; }
    if (run.list) { applicationsList(true); return; }
    run.pos += 1;
    next();
  }
  function next() {
    if (run.pos >= run.queue.length) {
      var upBox = run.pile === 'events' ? h('div') : null;
      show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { text: TITLES[run.pile] })),
        h('p', { class: 'line', text: COPY.empty }),
        run.line ? h('p', { class: 'line', text: run.line }) : null,
        upBox,
        h('div', { class: 'acts left' }, h('a', { class: 'link', href: '#', text: '‹ the desk' })));
      if (upBox) upLists(upBox, gen);
      return;
    }
    var id = run.queue[run.pos];
    ({ applications: application, reports: report, list: person, feedback: feedbackItem, back_pages: backPagesItem, events: eventItem })[run.pile](id);
  }
  function counter() {
    return run.single || run.list ? '' : (run.pos + 1) + ' of ' + run.queue.length;
  }
  function itemBar() {
    // Opened from the list, the way back is the list (where it was).
    var back = run.list
      ? h('a', { class: 'back', href: '#applications', text: '‹ applications', onclick: function (e) { e.preventDefault(); applicationsList(true); } })
      : h('a', { class: 'back', href: '#', text: '‹ the desk' });
    return h('div', { class: 'bar' }, back, h('span', { text: counter() }));
  }
  function later() {
    return run.single ? null : h('button', { class: 'link', type: 'button', text: 'later', onclick: advance });
  }
  // Run an action; buttons are disabled while it goes; a failure says so in place.
  function act(buttons, note, call) {
    var my = gen;
    buttons.forEach(function (b) { b.disabled = true; });
    note.hidden = true;
    call().then(function () { if (my === gen) advance(); }).catch(function (err) {
      if (my !== gen || guard(err)) return;
      buttons.forEach(function (b) { b.disabled = false; });
      note.textContent = COPY.failed;
      note.hidden = false;
    });
  }
  function photo(url, label, big) {
    var src = safeImg(url);
    return h(src ? 'a' : 'div', { class: 'ph' + (big ? ' big' : ''), href: src, target: src ? '_blank' : null, rel: src ? 'noopener noreferrer' : null },
      src ? h('img', { src: src, alt: label }) : null, h('span', { text: label }));
  }

  function application(id) {
    var my = ++gen;
    desk('application', { id: id }).then(function (a) {
      if (my !== gen) return;
      if (!a) { advance(); return; }
      if (a.state !== 'waiting') {
        show(itemBar(), h('p', { class: 'line', text: a.state + ' by ' + (a.decided_by || 'email-link') + ' · ' + stamp(a.decided_at) }),
          h('div', { class: 'acts left' }, run.single ? h('a', { class: 'link', href: '#applications', text: 'applications →' }) : later()));
        return;
      }
      var photos = [photo(a.selfie_url, 'selfie', true)].concat((a.photo_urls || []).map(function (u, i) {
        return photo(u, 'photo ' + (i + 1), false);
      }));
      var ident = [a.age, (a.identity || []).join(', '), a.kiez || a.city].filter(function (x) { return x !== null && x !== undefined && x !== ''; }).join(' · ');
      var codeLine = a.code
        ? ['code ', h('b', { text: a.code })].concat(a.from_handle ? [' · from ', h('b', { text: '@' + a.from_handle })] : a.from_label ? [' · from ', h('b', { text: a.from_label })] : [])
        : ['no code'];
      var note = h('p', { class: 'line err', hidden: true });
      var approve = h('button', { class: 'btn go', type: 'button', text: 'approve' });
      var decline = h('button', { class: 'btn', type: 'button', text: 'decline' });
      approve.onclick = function () {
        act([approve, decline], note, function () { return desk('decide', { id: a.id, decision: 'approved' }); });
      };
      decline.onclick = function () {
        ask('decline @' + a.handle + '? her application is erased.', 'decline', 'keep').then(function (yes) {
          if (yes) act([approve, decline], note, function () { return desk('decide', { id: a.id, decision: 'declined' }); });
        });
      };
      show(itemBar(),
        h('div', { class: 'photos' }, photos),
        h('div', { class: 'who' }, h('strong', { text: '@' + a.handle }), h('span', { text: ident })),
        h('div', { class: 'facts' }, h('div', null, codeLine), h('div', { text: 'applied ' + since(a.applied_at) + ' ago' }),
          a.banned ? h('div', null, h('b', { text: 'banned on the back pages' })) : null),
        h('div', { class: 'grow' }),
        note,
        h('div', { class: 'acts dock' }, approve, decline, later()));
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { application(id); }); });
  }

  var FROZEN_BY = { reports: 'reports', admin: 'by the desk', self: 'by herself' };
  var HANDLED = { freeze: 'frozen', dismiss: 'dismissed', remove: 'removed' };

  function chatText(m) {
    if (m.kind === 'text') return m.body || '';
    if (m.kind === 'link_up') return '[date]';
    if (m.kind === 'happening') return m.body && m.body.indexOf('storm:') === 0 ? '[storm]' : '[happening]';
    return '[' + m.kind + ']';
  }

  // A link that opens a section in place (collapsed until tapped).
  function fold(label, body) {
    var box = h('div', { class: 'more', hidden: true }, body);
    var btn = h('button', { class: 'link', type: 'button', 'aria-expanded': 'false', text: label });
    btn.onclick = function () {
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', String(!box.hidden));
    };
    return { btn: btn, box: box };
  }

  function report(id) {
    var my = ++gen;
    desk('report', { id: id }).then(function (r) {
      if (my !== gen) return;
      if (!r) { advance(); return; }
      var p = r.reported;
      var face = safeImg((p.photo_urls || [])[0]);
      var head = h('div', { class: 'row' },
        face ? h('img', { class: 'face', src: face, alt: '' }) : h('div', { class: 'face' }),
        h('div', { class: 't' }, h('strong', { text: at(p.handle) }), h('span', { text: 'reported · member since ' + day(p.since) })),
        h('span', { class: 'tag hot', text: ordinal(r.nth) + ' report' }));
      var facts = h('div', { class: 'facts' },
        h('div', null, 'reason ', h('b', { text: r.reason })),
        h('div', null, 'by ', h('b', { text: at(r.reporter) }), ' · ' + since(r.at) + ' ago'));
      var frozenLine = p.account_state === 'frozen'
        ? h('p', { class: 'line', text: 'she is frozen (' + (FROZEN_BY[p.frozen_reason] || p.frozen_reason) + ').' })
        : null;

      var folds = [];
      if ((r.messages || []).length) {
        folds.push(fold('the messages', r.messages.map(function (m) {
          return h('div', { class: 'msg' },
            h('div', null, at(m.sender) + ' · ' + stamp(m.at), m.reported ? h('em', { text: ' · reported' }) : null),
            h('div', null, chatText(m), (function () {
              var src = safeImg(m.media_url);
              return src ? h('a', { class: 'thumb', href: src, target: '_blank', rel: 'noopener noreferrer' },
                h('img', { src: src, alt: 'photo in the chat' })) : null;
            })()));
        })));
      }
      if (p.handle) {
        folds.push(fold('her profile', [
          (p.photo_urls || []).length ? h('div', { class: 'photos small' }, p.photo_urls.map(function (u, i) { return photo(u, 'photo ' + (i + 1), false); })) : null,
          p.bio ? h('div', { class: 'quote', text: p.bio }) : null,
        ]));
      }
      if ((r.earlier || []).length) {
        folds.push(fold('earlier reports', r.earlier.map(function (e) {
          return h('div', { class: 'msg' },
            h('div', { text: day(e.at) + ' · by ' + at(e.by) + ' · ' + e.state }),
            h('div', { text: e.reason }));
        })));
      }

      var bottom;
      if (r.state !== 'open') {
        var hd = r.handled;
        bottom = [h('p', { class: 'line', text: hd ? HANDLED[hd.action] + ' by ' + hd.member + ' · ' + stamp(hd.at) : r.state }),
          h('div', { class: 'acts left' }, run.single ? h('a', { class: 'link', href: '#reports', text: 'reports →' }) : later())];
      } else if (r.own) {
        bottom = h('div', { class: 'acts dock' }, later());
      } else {
        var note = h('p', { class: 'line err', hidden: true });
        var frozenByDesk = p.account_state === 'frozen' && (p.frozen_reason === 'admin' || p.frozen_reason === 'reports');
        var main = frozenByDesk
          ? h('button', { class: 'btn', type: 'button', text: 'lift the freeze' })
          : h('button', { class: 'btn red', type: 'button', text: 'freeze her account' });
        var dismiss = h('button', { class: 'btn', type: 'button', text: 'dismiss' });
        var remove = h('button', { class: 'btn', type: 'button', text: 'remove from surr' });
        if (!p.handle) { main.hidden = true; remove.hidden = true; }
        var all = [main, dismiss, remove];
        main.onclick = function () {
          if (frozenByDesk) {
            // Lifting leaves the report open: show it again with freeze back.
            all.forEach(function (b) { b.disabled = true; });
            desk('lift', { profile: p.id, report: r.id }).then(function () { if (my === gen) report(id); }).catch(function (err) {
              if (my !== gen || guard(err)) return;
              all.forEach(function (b) { b.disabled = false; });
              note.textContent = COPY.failed;
              note.hidden = false;
            });
            return;
          }
          ask('freeze @' + p.handle + "? she can't use surr until you lift it.", 'freeze', 'cancel').then(function (yes) {
            if (yes) act(all, note, function () { return desk('freeze', { id: r.id }); });
          });
        };
        dismiss.onclick = function () { act(all, note, function () { return desk('dismiss', { id: r.id }); }); };
        remove.onclick = function () {
          ask('remove @' + p.handle + " from surr? her account is erased and her handle is gone for good. this can't be undone.", 'remove', 'cancel').then(function (yes) {
            if (yes) act(all, note, function () { return desk('remove', { id: r.id }); });
          });
        };
        bottom = [note, h('div', { class: 'acts dock' }, main, dismiss, remove, later())];
      }

      show(itemBar(), head, facts, frozenLine,
        r.detail ? h('div', { class: 'quote', text: r.detail }) : null,
        folds.length ? h('div', { class: 'acts left' }, folds.map(function (f) { return f.btn; })) : null,
        folds.map(function (f) { return f.box; }),
        h('div', { class: 'grow' }),
        bottom);
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { report(id); }); });
  }

  /* ---------- the list: one person at a time ---------- */

  // Her link, as she typed it: a web address (with https://, www. or a path),
  // or an instagram handle (lou.berlin is a handle, not a site). Only http(s)
  // ever becomes a link; anything else is shown as plain text.
  function linkHref(v) {
    var s = String(v || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^www\.[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(s) || /^[a-z0-9.-]+\.[a-z]{2,}\/\S*$/i.test(s)) return 'https://' + s;
    var handle = s.replace(/^@/, '');
    return /^[a-z0-9._]{1,30}$/i.test(handle) ? 'https://www.instagram.com/' + handle + '/' : null;
  }

  function person(id) {
    var my = ++gen;
    desk('person', { id: id }).then(function (p) {
      if (my !== gen) return;
      if (!p) { advance(); return; }
      if (p.state !== 'waiting') {
        show(itemBar(), h('p', { class: 'line', text: 'code sent by ' + (p.sent_by || '') + ' · ' + (p.sent_at ? stamp(p.sent_at) : '') }),
          h('div', { class: 'acts left' }, later()));
        return;
      }
      var href = p.link ? linkHref(p.link) : null;
      var linkBit = !p.link ? 'no link'
        : href ? h('a', { class: 'link', href: href, target: '_blank', rel: 'noopener noreferrer', text: p.link })
        : h('b', { text: p.link });
      var note = h('p', { class: 'line err', hidden: true });
      // A returning person (sent a code before, unused, asked again) gets
      // the same code again: the button says so. A coded person already holds
      // a code: no send button at all (the server refuses her too).
      var send = h('button', { class: 'btn go', type: 'button', text: p.again ? 'send it again' : 'send a code', disabled: !p.can_send });
      var pass = h('button', { class: 'btn', type: 'button', text: 'not now' });
      send.onclick = function () {
        var mine = gen;
        send.disabled = pass.disabled = true;
        note.hidden = true;
        desk('send', { id: p.id }).then(function () {
          if (mine !== gen) return;
          note.textContent = 'code sent.';
          note.className = 'line';
          note.hidden = false;
          setTimeout(function () { if (mine === gen) advance(); }, 1200);
        }).catch(function (err) {
          if (mine !== gen || guard(err)) return;
          function again(text) {
            send.disabled = pass.disabled = false;
            note.textContent = text;
            note.className = 'line err';
            note.hidden = false;
          }
          if (err && err.message === 'email_failed') { again(COPY.emailFailed); return; }
          // The answer was lost, not necessarily the send: look again before
          // offering the button, so a code that went out is never sent twice.
          desk('person', { id: p.id }).then(function (now) {
            if (mine !== gen) return;
            if (now && now.state === 'sent') {
              note.textContent = 'code sent.';
              note.className = 'line';
              note.hidden = false;
              setTimeout(function () { if (mine === gen) advance(); }, 1200);
            } else {
              again(COPY.failed);
            }
          }).catch(function (e2) { if (mine === gen && !guard(e2)) again(COPY.failed); });
        });
      };
      pass.onclick = function () {
        act([send, pass], note, function () { return desk('pass', { id: p.id }); });
      };
      show(itemBar(),
        h('div', { class: 'who' }, h('strong', { text: p.email })),
        h('div', { class: 'facts' }, h('div', null, p.city || '', ' · ', 'joined ' + day(p.joined), ' · ', linkBit),
          p.again ? h('div', null, 'sent a code ' + day(p.sent_at) + ' · not used · asked again ' + day(p.asked_again_at)) : null,
          p.coded ? h('div', null, 'coded · already has a code') : null),
        h('div', { class: 'grow' }),
        p.coded || p.can_send ? null : h('p', { class: 'line', text: 'no link to the app yet.' }),
        note,
        h('div', { class: 'acts dock' }, p.coded ? null : send, pass));
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { person(id); }); });
  }

  /* ---------- feedback: one note (or take-down) at a time ---------- */

  var QUOTE_WISH = { username: 'quote me, with my name', anonymous: 'quote me, no name' };

  function feedbackItem(item) {
    if (item && item.kind === 'takedown') { takedown(item); return; }
    note(item && item.id);
  }

  function takedown(item) {
    ++gen;
    var msg = h('p', { class: 'line err', hidden: true });
    var done = h('button', { class: 'btn go', type: 'button', text: 'done' });
    done.onclick = function () {
      act([done], msg, function () { return desk('takedown', { id: item.id }); });
    };
    show(itemBar(),
      h('div', { class: 'who' }, h('strong', { text: 'take this quote down' })),
      h('p', { class: 'line', text: 'she has left surr. remove it from the website, then tap done.' }),
      h('div', { class: 'quote it', text: item.words || '' }),
      h('div', { class: 'grow' }),
      msg,
      h('div', { class: 'acts dock' }, done));
  }

  function note(id) {
    var my = ++gen;
    desk('note', { id: id }).then(function (n) {
      if (my !== gen) return;
      if (!n || (n.state !== 'new' && !n.reply)) { advance(); return; }
      var compliment = n.category === 'compliment';
      var wish = compliment ? QUOTE_WISH[n.quote] : null;
      var meta = [since(n.at) + ' ago', n.app_version ? 'build ' + n.app_version : null, n.screen ? 'screen ' + n.screen : null].filter(Boolean).join(' · ');
      var shot = safeImg(n.screenshot_url);
      var msg = h('p', { class: 'line err', hidden: true });
      var keep = wish ? h('button', { class: 'btn go', type: 'button', text: 'keep as a quote' }) : null;
      var done = h('button', { class: 'btn', type: 'button', text: 'done' });
      var send = h('button', { class: 'btn go', type: 'button', text: 'send a line →', disabled: true });
      var all = [keep, send, done].filter(Boolean);
      if (keep) keep.onclick = function () { act(all, msg, function () { return desk('keep', { id: n.id }); }); };
      done.onclick = function () { act(all, msg, function () { return desk('done', { id: n.id }); }); };
      // The one line back: the box until it goes, then the line and when it
      // went. A note with a line shows it on open; nothing more can be done to it.
      var box = h('input', { class: 'oneline', type: 'text', maxlength: '200', placeholder: 'fixed in build …', 'aria-label': 'a line back' });
      var slot = h('div', null, box);
      function sent(line, whenAt) {
        slot.textContent = '';
        add(slot, h('div', { class: 'quote', text: line }));
        add(slot, h('p', { class: 'line', text: 'sent ' + since(whenAt) + ' ago' }));
        all.forEach(function (b) { b.disabled = true; });
        send.hidden = true;
      }
      box.oninput = function () { send.disabled = !box.value.trim(); };
      send.onclick = function () {
        var line = box.value.trim();
        if (!line) return;
        var mine = gen;
        all.forEach(function (b) { b.disabled = true; });
        box.disabled = true;
        msg.hidden = true;
        desk('reply', { id: n.id, line: line }).then(function (r) {
          if (mine === gen) sent(r.reply, r.replied_at);
        }).catch(function (err) {
          if (mine !== gen || guard(err)) return;
          all.forEach(function (b) { b.disabled = false; });
          box.disabled = false;
          msg.textContent = COPY.failed;
          msg.hidden = false;
        });
      };
      if (n.reply) sent(n.reply, n.replied_at);
      show(itemBar(),
        h('div', { class: 'row' },
          h('div', { class: 't' }, h('strong', { text: at(n.handle) }), h('span', { text: meta })),
          h('span', { class: 'tag', text: n.category })),
        wish ? h('p', { class: 'line', text: wish }) : null,
        h('div', { class: 'quote' + (compliment ? ' it' : ''), text: n.body }),
        shot ? h('a', { class: 'ph shot', href: shot, target: '_blank', rel: 'noopener noreferrer' },
          h('img', { src: shot, alt: 'screenshot' }), h('span', { text: 'screenshot' })) : null,
        slot,
        h('div', { class: 'grow' }),
        msg,
        h('div', { class: 'acts dock' }, all));
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { note(id); }); });
  }

  /* ---------- the back pages: one taken-down ad at a time ---------- */

  // The ad as posted, when it came down, how many took it down, and the
  // poster's address (shown here and nowhere else). `put it back` puts it up
  // again for good; `ban this email` stops that address placing or answering
  // ads, and flags an application from it.
  function backPagesItem(ad) {
    ++gen;
    var msg = h('p', { class: 'line err', hidden: true });
    var putBack = h('button', { class: 'btn go', type: 'button', text: 'put it back' });
    var ban = h('button', { class: 'btn', type: 'button', text: 'ban this email' });
    var banned = h('p', { class: 'line', text: ad.banned ? 'banned · ' + ad.email : '' });
    banned.hidden = !ad.banned;
    if (ad.banned) ban.hidden = true;
    putBack.onclick = function () {
      act([putBack, ban], msg, function () { return desk('back_pages_decide', { id: ad.id, decision: 'put_back' }); });
    };
    ban.onclick = function () {
      var mine = gen;
      putBack.disabled = ban.disabled = true;
      msg.hidden = true;
      desk('back_pages_decide', { id: ad.id, decision: 'ban' }).then(function (r) {
        if (mine !== gen) return;
        ad.banned = true;
        banned.textContent = 'banned · ' + ((r && r.banned) || ad.email);
        banned.hidden = false;
        ban.hidden = true;
        // Banned ads leave the pile: show it, then move on.
        setTimeout(function () { if (mine === gen) advance(); }, 1200);
      }).catch(function (err) {
        if (mine !== gen || guard(err)) return;
        putBack.disabled = ban.disabled = false;
        msg.textContent = COPY.failed;
        msg.hidden = false;
      });
    };
    show(itemBar(),
      h('div', { class: 'facts' },
        h('div', { text: ad.place + ' · ' + ad.at_time }),
        h('div', null, h('b', { text: ad.headline }))),
      h('div', { class: 'quote', text: ad.body }),
      h('div', { class: 'facts' },
        h('div', { text: 'taken down ' + since(ad.hidden_at) + ' ago' + (ad.takedowns > 1 ? ' · ' + ad.takedowns + ' take-downs' : '') }),
        h('div', { text: ad.email })),
      banned,
      run.line ? h('p', { class: 'line', text: run.line }) : null,
      h('div', { class: 'grow' }),
      msg,
      h('div', { class: 'acts dock' }, putBack, ban, later()));
  }

  /* ---------- events from organisers (organiser-events) ---------- */

  // `sat 19 dec` and `22:00` from the event's own wall clock (`YYYY-MM-DDTHH:MM`, as typed at the place).
  var WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  function evDay(local) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(local || '');
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return WEEK[d.getUTCDay()] + ' ' + (+m[3]) + ' ' + MONTHS[+m[2] - 1];
  }
  function evTime(local) { var m = /T(\d{2}:\d{2})/.exec(local || ''); return m ? m[1] : ''; }
  function evName(e) { return String(e.title || '').toLowerCase(); }
  // The city it belongs to: worked out from the pin (the cities table), else the city as typed.
  function evCity(e) { return String((e.city && e.city.name) || e.city_text || '').toLowerCase(); }
  // `52.4861, 13.4290` (a comma or a space between); anything else is not a place.
  function parsePin(v) {
    var m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(v || ''));
    if (!m) return null;
    var lat = +m[1], lng = +m[2];
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
    return { lat: lat, lng: lng };
  }
  var EV_DONE = { yes: 'yes', no: 'no', down: 'taken down' };
  function evDecided(e) {
    show(itemBar(), h('p', { class: 'line', text: (EV_DONE[e.state] || e.state) + ' by ' + (e.decided_by || '') + ' · ' + stamp(e.decided_at) }),
      h('div', { class: 'acts left' }, run.single ? h('a', { class: 'link', href: '#events', text: 'events →' }) : later()));
  }

  // The two lists under the pile: what is on the map and what is saved for a city, each with `link` (copies the event's
  // page) and `take down` (asks once). A row the organiser changed says `changed {since} ago` (brief
  // event-pages-and-own-changes): the desk edits nothing, it only sees the change and can still take it down.
  function upLists(box, my) {
    desk('events_up').then(function (rows) {
      if (my !== gen) return;
      rows = rows || [];
      function list(title, items) {
        if (!items.length) return null;
        return [h('div', { class: 'kick', text: title }), items.map(function (r) {
          var b = h('button', { class: 'link', type: 'button', text: 'take down' });
          b.onclick = function () {
            ask('take ' + evName(r) + ' down?', 'take down', 'keep').then(function (yes) {
              if (!yes) return;
              b.disabled = true;
              desk('event_down', { id: r.id }).then(function () {
                if (my === gen) { box.textContent = ''; upLists(box, my); }
              }).catch(function (err) {
                if (my !== gen || guard(err)) return;
                b.disabled = false;
                b.textContent = COPY.failed;
              });
            });
          };
          // `link` copies the event's own page (getsurr.com/e/{code}); `copied` for two seconds
          var page = 'https://getsurr.com/e/' + String(r.id || '').replace(/^ev-/, '');
          var c = h('button', { class: 'link w', type: 'button', text: 'link' });
          var ct;
          c.onclick = function () {
            copyText(page).then(function () {
              c.textContent = 'copied';
              clearTimeout(ct);
              ct = setTimeout(function () { c.textContent = 'link'; }, 2000);
            }).catch(function () { /* nothing copied; the button stays `link` */ });
          };
          var when = evDay(r.starts_local) + ' · ' + String(r.city || '').toLowerCase() +
            (r.changed_at ? ' · changed ' + since(r.changed_at) + ' ago' : '');
          return h('div', { class: 'row' },
            h('div', { class: 't' }, h('strong', { text: evName(r) }), h('span', { text: when })),
            h('div', { class: 'evacts' }, c, b));
        })];
      }
      add(box, list('// on the map', rows.filter(function (r) { return r.on_map; })));
      add(box, list('// saved for a city', rows.filter(function (r) { return !r.on_map; })));
    }).catch(function (err) { if (my === gen) guard(err); });
  }

  function eventItem(id) {
    var my = ++gen;
    desk('event', { id: id }).then(function (e) {
      if (my !== gen) return;
      if (!e) { advance(); return; }
      if (e.state !== 'waiting') { evDecided(e); return; }
      var src = eventImg(e.flyer_url);
      var flyer = h(src ? 'a' : 'div', { class: 'ph flyer', href: src, target: src ? '_blank' : null, rel: src ? 'noopener noreferrer' : null },
        src ? h('img', { src: src, alt: 'flyer' }) : h('span', { text: 'flyer' }));
      var when = evDay(e.starts_local) + ' · ' + evTime(e.starts_local) + (e.ends_local ? ' to ' + evTime(e.ends_local) : '');
      var link = e.link ? linkHref(e.link) : null;
      var told = [];
      if (e.who_for) told.push(h('div', { class: 'lbl', text: "who it's for" }), h('div', { class: 'said', text: e.who_for }));
      if (e.note) told.push(h('div', { class: 'lbl', text: 'their note' }), h('div', { class: 'said', text: e.note }));
      var ig = e.sender_instagram ? h('a', { href: 'https://www.instagram.com/' + e.sender_instagram + '/', target: '_blank', rel: 'noopener noreferrer', text: '@' + e.sender_instagram }) : null;
      var pinned = e.lat != null && e.lng != null;
      var city = evCity(e);
      var state = pinned
        ? h('div', { class: 'state', text: city + (e.city && e.city.map_open ? ' · goes on the map now' : " · saved until " + city + "'s map opens") })
        : null;
      var note = h('p', { class: 'line err', hidden: true });
      var pin;
      if (pinned) {
        var osm = 'https://www.openstreetmap.org/?mlat=' + e.lat + '&mlon=' + e.lng + '#map=17/' + e.lat + '/' + e.lng;
        pin = h('div', { class: 'facts' }, 'pin: ' + (e.pin_label || e.lat + ', ' + e.lng) + ' · ',
          h('a', { href: osm, target: '_blank', rel: 'noopener noreferrer', text: 'check in maps →' }));
      } else {
        var field = h('input', { class: 'pinfield', type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', placeholder: '52.4861, 13.4290', 'aria-label': 'coordinates' });
        var save = function () {
          var c = parsePin(field.value);
          if (!c) { note.textContent = COPY.failed; note.hidden = false; return; }
          field.disabled = true; note.hidden = true;
          desk('event_pin', { id: e.id, lat: c.lat, lng: c.lng }).then(function () {
            if (my === gen) eventItem(id);
          }).catch(function (err) {
            if (my !== gen || guard(err)) return;
            field.disabled = false;
            note.textContent = COPY.failed; note.hidden = false;
          });
        };
        field.onkeydown = function (ev) { if (ev.key === 'Enter') save(); };
        field.onchange = save;
        pin = h('div', { class: 'facts' }, h('div', { text: 'no pin found. paste the coordinates from a maps app' }), field);
      }
      var yes = h('button', { class: 'btn go', type: 'button', text: 'yes', disabled: !pinned });
      var no = h('button', { class: 'btn', type: 'button', text: 'no' });
      function decide(d) {
        var mine = gen;
        yes.disabled = no.disabled = true;
        note.hidden = true;
        desk('event_decide', { id: e.id, decision: d }).then(function (r) {
          if (mine !== gen) return;
          // another window decided first: say who, no buttons
          if (r && r.state !== d) { evDecided(r); return; }
          advance();
        }).catch(function (err) {
          if (mine !== gen || guard(err)) return;
          yes.disabled = !pinned; no.disabled = false;
          note.textContent = COPY.failed; note.hidden = false;
        });
      }
      yes.onclick = function () { decide('yes'); };
      no.onclick = function () {
        ask('no to ' + evName(e) + '?', 'no', 'keep').then(function (ok) { if (ok) decide('no'); });
      };
      var up = h('div');
      show(itemBar(),
        flyer,
        h('div', { class: 'who' }, h('strong', { text: e.title })),
        h('div', { class: 'facts' },
          h('div', { text: when }),
          h('div', { text: [e.place_name, e.address, e.city_text].filter(Boolean).join(' · ') }),
          e.door ? h('div', { text: 'door ' + e.door }) : null,
          link ? h('div', null, h('a', { href: link, target: '_blank', rel: 'noopener noreferrer', text: e.link })) : (e.link ? h('div', { text: e.link }) : null)),
        e.blurb ? h('div', { class: 'quote', text: e.blurb }) : null,
        told.length ? h('div', { class: 'facts told' }, told) : null,
        h('div', { class: 'facts' },
          h('div', { text: e.sender_kind === 'tip' ? 'a tip · not their event · ' + since(e.created_at) + ' ago' : 'sent by ' + (e.sender_name || '') + ' · their event · ' + since(e.created_at) + ' ago' }),
          e.sender_email ? h('div', { text: e.sender_email }) : null,
          ig ? h('div', null, ig) : null,
          e.open_to_more ? h('div', { text: 'open to doing something together' }) : null),
        state,
        pin,
        up,
        h('div', { class: 'grow' }),
        note,
        h('div', { class: 'acts dock' }, yes, no, later()));
      upLists(up, my);
    }).catch(function (err) { if (my === gen && !guard(err)) failed(function () { eventItem(id); }); });
  }

  /* ---------- kept quotes ---------- */

  // The older select-and-copy first, while the tap still counts; the
  // clipboard only when that is refused.
  function copyText(text) {
    return copyOld(text).catch(function () {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
      throw new Error('copy');
    });
  }
  function copyOld(text) {
    return new Promise(function (resolve, reject) {
      var t = h('textarea', { readonly: true, class: 'offscreen' });
      t.value = text;
      document.body.appendChild(t);
      t.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(t);
      if (ok) resolve(); else reject(new Error('copy'));
    });
  }

  function quotesView() {
    var my = ++gen;
    desk('quotes').then(function (list) {
      if (my !== gen) return;
      var rows = (list || []).map(function (q) {
        var credit = q.credit ? '@' + q.credit : 'no name';
        var btn = h('button', { class: 'btn', type: 'button', text: 'copy' });
        btn.onclick = function () {
          copyText(q.credit ? q.words + '\n— @' + q.credit : q.words).then(function () {
            btn.textContent = 'copied';
            setTimeout(function () { btn.textContent = 'copy'; }, 1500);
          }).catch(function () { /* nothing copied; the button stays `copy` */ });
        };
        return h('div', { class: 'kept' },
          h('div', { class: 'quote it', text: q.words }),
          h('div', { class: 'acts left' }, h('span', { class: 'credit', text: credit }), btn));
      });
      show(h('div', { class: 'bar' }, h('a', { class: 'back', href: '#', text: '‹ the desk' }), h('span', { text: 'quotes' })),
        rows.length ? rows : h('p', { class: 'line', text: 'nothing yet.' }));
    }).catch(function (err) { if (my === gen && !guard(err)) failed(quotesView); });
  }

  /* ---------- routing ---------- */

  var DEEP = new RegExp('^#(application|report)-(' + UUID + ')$');
  var DEEP_EVENT = /^#event-(ev-[a-z0-9]{10})$/;
  var DEEP_SHARING = new RegExp('^#sharing-(' + UUID + ')$');
  function route() {
    if (!sheet.hidden) document.getElementById('sheet-no').click();
    if (!session) { login(); return; }
    var hash = location.hash;
    var m = DEEP.exec(hash);
    var ev = DEEP_EVENT.exec(hash);
    if (m) openOne(m[1] + 's', m[2]);
    else if (ev) openOne('events', ev[1]);
    else if (hash === '#events') openPile('events');
    else if (hash === '#applications') applicationsList(false);
    else if (hash === '#list') listGate(function () { openPile('list'); });
    else if (/^#(reports|feedback)$/.test(hash)) openPile(hash.slice(1));
    else if (hash === '#quotes') quotesView();
    else if (hash === '#history') historyView();
    else if (hash === '#cities') listGate(citiesView);
    else if (hash === '#day-ones') dayOnesView();
    else if (hash === '#sharing') sharingView(true);
    else if (DEEP_SHARING.test(hash)) sharingPerson(DEEP_SHARING.exec(hash)[1]);
    else if (hash === '#back-pages') openPile('back_pages');
    else home();
  }
  window.addEventListener('hashchange', route);
  route();
})();
