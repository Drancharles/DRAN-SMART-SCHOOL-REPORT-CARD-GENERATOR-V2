/* BUSAGWA REPORT CARD GENERATOR V1.190 - core helpers + public pages */
(function () {
  'use strict';
  const B = (window.B = {
    version: 'V1.190',
    token: localStorage.getItem('busagwa_token') || '',
    adminToken: sessionStorage.getItem('busagwa_admin') || '',
    meta: null,
    school: null,
    cache: {},
    support: {
      name: 'DRAN CHARLES',
      phones: [
        { show: '0740 736 550', intl: '256740736550' },
        { show: '0756 222 160', intl: '256756222160' },
      ],
    },
  });

  /* ---------- tiny helpers ---------- */
  B.$ = (s, r) => (r || document).querySelector(s);
  B.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  B.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  B.initials = (n) =>
    String(n || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  B.fmtDate = (d) => {
    if (!d) return '—';
    const x = new Date(d);
    return isNaN(x) ? '—' : x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  B.fmtDateTime = (d) => {
    if (!d) return '—';
    const x = new Date(d);
    return isNaN(x) ? '—' : x.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  B.logoSvg = (s) =>
    `<svg width="${s || 24}" height="${s || 24}" viewBox="0 0 64 64"><text x="32" y="47" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="46" fill="#12142b">B</text></svg>`;

  B.toast = (msg, type) => {
    const t = document.createElement('div');
    t.className = 'toast ' + (type || '');
    t.textContent = msg;
    B.$('#toasts').appendChild(t);
    setTimeout(() => t.remove(), type === 'err' ? 6000 : 3200);
  };

  B.copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    B.toast('Copied: ' + text, 'ok');
  };

  B.download = (blobOrUrl, name) => {
    const a = document.createElement('a');
    a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  /* ---------- API ---------- */
  B.api = async (path, opts) => {
    const o = opts || {};
    const token = o.admin ? B.adminToken : B.token;
    let res;
    try {
      res = await fetch('/api' + path, {
        method: o.method || 'GET',
        headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
        body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
      });
    } catch (e) {
      throw new Error('Cannot reach the server. Check your internet connection.');
    }
    let data = {};
    try {
      data = await res.json();
    } catch (e) {
      /* no body */
    }
    if (!res.ok) {
      if (token && res.status === 401) {
        if (o.admin) B.adminLogout(true);
        else B.logout(true);
      }
      if (res.status === 403 && data.blocked && token) B.logout(true, data.error);
      if (res.status === 402 && data.expired && token && !o.admin && location.hash !== '#/app/billing') location.hash = '#/app/billing';
      const err = new Error(data.error || 'Request failed (' + res.status + ')');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  };

  B.logout = (silent, msg) => {
    localStorage.removeItem('busagwa_token');
    B.token = '';
    B.school = null;
    B.cache = {};
    if (msg) alert(msg);
    if (!silent) B.toast('Logged out', 'ok');
    location.hash = '#/login';
  };
  B.adminLogout = (silent) => {
    sessionStorage.removeItem('busagwa_admin');
    B.adminToken = '';
    if (!silent) B.toast('Admin logged out', 'ok');
    location.hash = '#/admin';
  };

  /* ---------- modal ---------- */
  B.modal = (o) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `<div class="modal ${o.size || ''}" role="dialog" aria-modal="true">
      <div class="modal-h"><h3>${o.title || ''}</h3><button class="icon-btn" data-x aria-label="Close">✕</button></div>
      <div class="modal-b">${o.html || ''}</div>
      ${o.buttons && o.buttons.length ? '<div class="modal-f"></div>' : ''}
    </div>`;
    document.body.appendChild(ov);
    const api = {
      el: ov,
      body: B.$('.modal-b', ov),
      close: () => ov.remove(),
    };
    B.$('[data-x]', ov).onclick = api.close;
    if (o.dismiss !== false) ov.addEventListener('mousedown', (e) => e.target === ov && api.close());
    const foot = B.$('.modal-f', ov);
    (o.buttons || []).forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + (b.cls || '');
      btn.textContent = b.label;
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const r = b.onClick ? await b.onClick(api, btn) : undefined;
          if (r !== false && b.close !== false) api.close();
        } catch (e) {
          B.toast(e.message, 'err');
        } finally {
          btn.disabled = false;
        }
      };
      foot.appendChild(btn);
    });
    if (o.onOpen) o.onOpen(api);
    return api;
  };

  B.confirm = (message, okLabel, cls) =>
    new Promise((resolve) => {
      B.modal({
        title: 'Please confirm',
        size: 'sm',
        html: `<p style="margin:6px 0 0">${message}</p>`,
        buttons: [
          { label: 'Cancel', cls: 'ghost', onClick: () => resolve(false) },
          { label: okLabel || 'Yes, continue', cls: cls || 'red', onClick: () => resolve(true) },
        ],
        dismiss: false,
      });
    });

  /* ---------- images ---------- */
  B.pickImage = (file, o) =>
    new Promise((resolve, reject) => {
      const opt = Object.assign({ max: 300, type: 'image/jpeg', q: 0.85 }, o || {});
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('Could not read that file'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That file is not a valid picture'));
        img.onload = () => {
          const s = Math.min(1, opt.max / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * s));
          const h = Math.max(1, Math.round(img.height * s));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          if (opt.type === 'image/jpeg') {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL(opt.type, opt.q));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });

  /** HTML for an image upload field. Read the value with B.imgValue(root, id). */
  B.imgField = (id, label, value, o) => {
    const opt = o || {};
    return `<div class="upload" data-img="${id}" data-val="${B.esc(value || '')}">
      <div class="thumb ${opt.round ? 'round' : ''} ${opt.photo ? 'photo' : ''}">${value ? `<img src="${B.esc(value)}" alt="">` : B.esc(label)}</div>
      <div class="stack" style="gap:8px">
        <div class="small muted">${opt.hint || ''}</div>
        <div class="row" style="gap:8px">
          <button type="button" class="btn ghost sm" data-pick>Choose picture</button>
          <button type="button" class="btn ghost sm ${value ? '' : 'hide'}" data-clear>Remove</button>
        </div>
        <input type="file" accept="image/*" hidden>
      </div></div>`;
  };
  B.bindImgField = (root, id, o) => {
    const opt = o || {};
    const w = B.$(`[data-img="${id}"]`, root);
    if (!w) return;
    const file = B.$('input[type=file]', w);
    const thumb = B.$('.thumb', w);
    const clear = B.$('[data-clear]', w);
    const set = (v) => {
      w.dataset.val = v || '';
      thumb.innerHTML = v ? `<img src="${v}" alt="">` : B.esc(opt.label || 'No picture');
      clear.classList.toggle('hide', !v);
    };
    B.$('[data-pick]', w).onclick = () => file.click();
    clear.onclick = () => set('');
    file.onchange = async () => {
      if (!file.files[0]) return;
      try {
        set(await B.pickImage(file.files[0], { max: opt.max || 300, type: opt.type || 'image/jpeg', q: opt.q || 0.82 }));
      } catch (e) {
        B.toast(e.message, 'err');
      }
      file.value = '';
    };
  };
  B.imgValue = (root, id) => {
    const w = B.$(`[data-img="${id}"]`, root);
    return w ? w.dataset.val || '' : '';
  };

  /* ---------- meta / grading helpers (client) ---------- */
  B.money = (n, cur) => (cur || 'UGX') + ' ' + Number(n || 0).toLocaleString('en-US');
  B.pricing = () => (B.meta && B.meta.pricing) || { price: 100000, currency: 'UGX', duration_days: 365, trial_days: 7 };

  B.loadMeta = async () => {
    if (!B.meta) B.meta = await B.api('/meta');
    return B.meta;
  };

  B.contactHtml = () =>
    B.support.phones
      .map(
        (p) => `<a href="tel:+${p.intl}"><span>${p.show}<small>Call ${B.support.name}</small></span></a>
        <a href="https://wa.me/${p.intl}" target="_blank" rel="noopener"><span>${p.show}<small>WhatsApp ${B.support.name}</small></span></a>`
      )
      .join('');

  /* ---------- public pages ---------- */
  B.pages = {};

  B.pages.landing = () => {
    const app = B.$('#app');
    app.innerHTML = `
    <div class="hero">
      <div class="flagbar"></div>
      <div class="topbar">
        <a class="brand" href="#/"><span class="logo">${B.logoSvg(26)}</span><span><b>BUSAGWA</b><small>Report Card Generator</small></span></a>
        <span class="grow"></span>
        <a class="btn ghost sm" href="#/login">School login</a>
        <a class="btn gold sm" href="#/register">Register school</a>
      </div>
      <div class="hero-in">
        <div>
          <span class="eyebrow">Made for Uganda · ${B.version}</span>
          <h1>Beautiful school <em>report cards</em> in minutes.</h1>
          <p class="lead">From Baby Class to Senior Six. Enter marks once and get accurate grades, aggregates, divisions, points and class positions — ready to print, save as PDF or download as an image.</p>
          <div class="cta">
            <a class="btn gold lg" href="#/register">Register your school — it's free</a>
            <a class="btn ghost lg" href="#/login">I have a school code</a>
          </div>
          <p class="small" style="opacity:.7;margin-top:18px">Your school gets a personal login code like <b class="mono" style="color:var(--gold)">BUS-BDB082FF</b></p>
        </div>
        <div class="mock" aria-hidden="true">
          <div class="mh"><i></i><div><b>SUNRISE PRIMARY SCHOOL</b><span>End of Term II Report · 2026</span></div></div>
          <table><tr><th>Subject</th><th>Mark</th><th>Grade</th></tr>
            <tr><td>English</td><td>86</td><td class="g">D2</td></tr>
            <tr><td>Mathematics</td><td>92</td><td class="g">D1</td></tr>
            <tr><td>Science</td><td>78</td><td class="g">C3</td></tr>
            <tr><td>Social Studies</td><td>81</td><td class="g">D2</td></tr></table>
          <div class="tot"><div><b>337</b>Total</div><div><b>84.3</b>Average</div><div><b>7</b>Aggregate</div><div><b>I</b>Division</div></div>
        </div>
      </div>
    </div>

    <section class="section">
      <h2>Everything a Ugandan school needs</h2>
      <p class="sub">Built around the Uganda curriculum and UNEB-style grading, so report cards look right the first time.</p>
      <div class="feat">
        <div class="card"><div class="ic"></div><h4>Register in 1 minute</h4><p>Sign up with your school name, motto, address and badge. You instantly receive your login code.</p></div>
        <div class="card"><div class="ic"></div><h4>All levels covered</h4><p>Nursery, Primary, O-Level (new & traditional) and A-Level — with the classes and subjects already loaded.</p></div>
        <div class="card"><div class="ic"></div><h4>Flexible marks entry</h4><p>BOT, Mid-Term, End of Term, tests and projects. Enter by subject for the whole class or by student.</p></div>
        <div class="card"><div class="ic"></div><h4>Automatic grading</h4><p>D1–F9, PLE aggregates and divisions, A–E competency levels and UACE points — calculated for you.</p></div>
        <div class="card"><div class="ic"></div><h4>Edit before printing</h4><p>Click any text on the report card to change it. Then print, save as PDF or download as a picture.</p></div>
        <div class="card"><div class="ic"></div><h4>Photos &amp; badges</h4><p>Add your school badge, learner photos and head teacher signature for a professional finish.</p></div>
      </div>
    </section>

    <section class="section" style="padding-top:0">
      <h2>Uganda education levels</h2>
      <p class="sub">Pick the levels your school teaches — we load the standard classes and subjects for each.</p>
      <div class="levels">
        <div class="lvl"><b>Nursery</b><span>Baby · Middle · Top<br>Pre-primary learning areas</span></div>
        <div class="lvl"><b>Primary</b><span>P.1 – P.7<br>D1–F9 · PLE divisions</span></div>
        <div class="lvl"><b>O-Level</b><span>S.1 – S.4<br>New curriculum A–E or UCE D1–F9</span></div>
        <div class="lvl"><b>A-Level</b><span>S.5 – S.6 Upper Secondary<br>A–F points · Subsidiaries</span></div>
      </div>
    </section>

    <section class="section" style="padding-top:0">
      <h2>How it works</h2>
      <p class="sub">Four simple steps from sign-up to printed report cards.</p>
      <div class="steps" style="margin-top:26px">
        <div class="step"><b>Register</b><p>Create your school profile and get your code.</p></div>
        <div class="step"><b>Add students</b><p>Create classes, then add students with photos.</p></div>
        <div class="step"><b>Enter marks</b><p>Choose a subject and record marks for each test.</p></div>
        <div class="step"><b>Print reports</b><p>Edit, then print, PDF or image — one or the whole class.</p></div>
      </div>
    </section>

    <section class="section" style="padding-top:0" id="pricing">
      <h2>Simple pricing</h2>
      <p class="sub">One plan. Pay once a year. Your login code works for the whole year.</p>
      <div class="pricebox">
        <div class="pp"><small>School subscription</small><b>${B.money(B.pricing().price, B.pricing().currency)}</b><span>per school, per year</span></div>
        <ul>
          <li>Unlimited students, classes and report cards</li>
          <li>All levels: Nursery, Primary, O-Level and A-Level</li>
          <li>Print, save as PDF or download as a picture</li>
          <li>Pay by MTN or Airtel Mobile Money</li>
          ${B.pricing().trial_days ? `<li><b>${B.pricing().trial_days}-day free trial</b> when you register</li>` : ''}
        </ul>
        <a class="btn gold lg" href="#/register">Register your school</a>
      </div>
    </section>

    <section class="section" style="padding-top:0">
      <div class="helpband">
        <div>
          <h2>Need help? Forgot your school code?</h2>
          <p>Contact <b>${B.support.name}</b> any time. We will help you recover your code, fix a problem or set up your school.</p>
        </div>
        <div class="contact">${B.contactHtml()}</div>
      </div>
    </section>

    <div class="foot">
      <div class="flagbar" style="max-width:220px;margin:0 auto 14px;border-radius:99px"></div>
      <b>BUSAGWA REPORT CARD GENERATOR</b> <span class="ver">${B.version}</span><br>
      Help: ${B.support.name} · ${B.support.phones.map((p) => p.show).join(' / ')}<br>
      <a href="#/admin" class="small muted">Administrator</a>
    </div>`;
  };

  B.pages.register = async () => {
    await B.loadMeta().catch(() => {});
    const levels = (B.meta && B.meta.levels) || [];
    const app = B.$('#app');
    app.innerHTML = `
    <div class="authwrap">
      <div class="authside">
        <a class="brand" href="#/"><span class="logo">${B.logoSvg(26)}</span><span><b>BUSAGWA</b><small>Report Card Generator</small></span></a>
        <div>
          <h2>Register your school</h2>
          <p>Fill in your school details once. We give you a personal code — keep it safe, it is how you log in every time.</p>
          <p class="small" style="opacity:.7">Forgot your code later? Call ${B.support.name}: ${B.support.phones.map((p) => p.show).join(' / ')}</p>
        </div>
        <div class="small" style="opacity:.6">${B.version}</div>
      </div>
      <div class="authmain">
        <a href="#/" class="small muted" style="margin-bottom:10px">← Back to home</a>
        <h2>School sign up</h2>
        <p class="muted" style="margin-top:0">Fields marked <b style="color:var(--red)">*</b> are required.</p>
        <form id="regForm" class="stack" autocomplete="off">
          <label class="f"><span>School name <em>*</em></span><input type="text" id="r_name" required placeholder="e.g. Sunrise Primary School" maxlength="150"></label>
          <label class="f"><span>School motto</span><input type="text" id="r_motto" placeholder="e.g. Hard work pays" maxlength="150"></label>
          <div class="f"><span style="font-weight:600;font-size:13px">Levels your school teaches <em style="color:var(--red);font-style:normal">*</em></span>
            <div class="level-pick" id="r_levels">${levels
              .map((l) => `<label><input type="checkbox" value="${l.key}"><span><b>${B.esc(l.short)}</b><small>${B.esc(l.desc)}</small></span></label>`)
              .join('')}</div></div>
          <div class="grid2">
            <label class="f"><span>School email <em>*</em></span><input type="email" id="r_email" required placeholder="school@example.com"></label>
            <label class="f"><span>Phone <em>*</em></span><input type="tel" id="r_phone" required placeholder="0700 000 000"></label>
          </div>
          <div class="grid2">
            <label class="f"><span>Alternative phone</span><input type="tel" id="r_phone2"></label>
            <label class="f"><span>Head teacher / Principal</span><input type="text" id="r_head" placeholder="Name"></label>
          </div>
          <label class="f"><span>Address <em>*</em></span><input type="text" id="r_address" required placeholder="Village / Town, Sub-county" maxlength="200"></label>
          <div class="grid3">
            <label class="f"><span>District</span><input type="text" id="r_district" placeholder="e.g. Wakiso"></label>
            <label class="f"><span>P.O. Box</span><input type="text" id="r_pobox" placeholder="P.O. Box 123"></label>
            <label class="f"><span>Website</span><input type="text" id="r_web" placeholder="optional"></label>
          </div>
          <div class="f"><span style="font-weight:600;font-size:13px">School badge (optional)</span>
            ${B.imgField('badge', 'Badge', '', { hint: 'PNG or JPG. It appears on every report card.' })}</div>
          <div id="regErr"></div>
          <button class="btn gold lg" id="regBtn" type="submit">Create my school account</button>
          <p class="small muted center">Already registered? <a href="#/login">Log in with your code</a></p>
        </form>
      </div>
    </div>`;
    B.bindImgField(app, 'badge', { label: 'Badge', max: 320, type: 'image/png' });
    B.$('#regForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = B.$('#regBtn');
      const err = B.$('#regErr');
      err.innerHTML = '';
      const lv = B.$$('#r_levels input:checked').map((i) => i.value);
      if (!lv.length) {
        err.innerHTML = '<div class="alert err">Select at least one level your school teaches.</div>';
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Creating account…';
      try {
        const r = await B.api('/register', {
          method: 'POST',
          body: {
            name: B.$('#r_name').value,
            motto: B.$('#r_motto').value,
            levels: lv,
            email: B.$('#r_email').value,
            phone: B.$('#r_phone').value,
            phone2: B.$('#r_phone2').value,
            headteacher: B.$('#r_head').value,
            address: B.$('#r_address').value,
            district: B.$('#r_district').value,
            po_box: B.$('#r_pobox').value,
            website: B.$('#r_web').value,
            badge: B.imgValue(app, 'badge'),
          },
        });
        B.token = r.token;
        localStorage.setItem('busagwa_token', r.token);
        B.school = r.school;
        B.cache = {};
        B.showCode(r.code, r.school.name);
      } catch (ex) {
        err.innerHTML = `<div class="alert err">${B.esc(ex.message)}</div>`;
        btn.disabled = false;
        btn.textContent = 'Create my school account';
      }
    };
  };

  B.showCode = (code, schoolName) => {
    B.modal({
      title: 'Welcome, ' + B.esc(schoolName),
      dismiss: false,
      html: `<p style="margin-top:0">Your school has been registered. This is your <b>login code</b>:</p>
        <div class="codebox" id="codeBox">${B.esc(code)}</div>
        <div class="row" style="justify-content:center;margin-bottom:10px">
          <button class="btn ghost sm" id="cpCode">Copy code</button>
          <button class="btn ghost sm" id="dlCode">Save as file</button>
        </div>
        ${B.pricing().trial_days ? `<div class="alert info" style="margin-bottom:10px"><b>Free trial:</b> you can use everything for ${B.pricing().trial_days} days. After that, a yearly subscription of ${B.money(B.pricing().price, B.pricing().currency)} keeps your code active.</div>` : ''}
        <div class="alert info"><b>Keep this code safe.</b> Write it down or take a screenshot. You need it every time you log in. If you ever forget it, call ${B.support.name}: ${B.support.phones.map((p) => p.show).join(' / ')}.</div>`,
      buttons: [{ label: 'Go to my dashboard →', cls: 'gold', onClick: () => { location.hash = '#/app/dashboard'; } }],
      onOpen: (m) => {
        B.$('#cpCode', m.el).onclick = () => B.copy(code);
        B.$('#dlCode', m.el).onclick = () =>
          B.download(
            new Blob([`BUSAGWA REPORT CARD GENERATOR ${B.version}\nSchool: ${schoolName}\nLogin code: ${code}\n\nKeep this code safe.\nHelp: ${B.support.name} ${B.support.phones.map((p) => p.show).join(' / ')}\n`], { type: 'text/plain' }),
            'busagwa-login-code.txt'
          );
      },
    });
  };

  B.pages.login = () => {
    const app = B.$('#app');
    app.innerHTML = `
    <div class="authwrap">
      <div class="authside">
        <a class="brand" href="#/"><span class="logo">${B.logoSvg(26)}</span><span><b>BUSAGWA</b><small>Report Card Generator</small></span></a>
        <div>
          <h2>Welcome back</h2>
          <p>Enter the school code you received when you registered, and continue where you stopped.</p>
          <p class="small" style="opacity:.75">Forgot your code?<br>Call or WhatsApp <b>${B.support.name}</b><br>${B.support.phones.map((p) => p.show).join(' / ')}</p>
        </div>
        <div class="small" style="opacity:.6">${B.version}</div>
      </div>
      <div class="authmain">
        <a href="#/" class="small muted" style="margin-bottom:10px">← Back to home</a>
        <h2>School login</h2>
        <p class="muted" style="margin-top:0">Enter your school code. It looks like <b class="mono">BUS-BDB082FF</b></p>
        <form id="loginForm" class="stack">
          <label class="f"><span>School code</span><input type="text" id="l_code" class="codeinput" value="BUS-" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
          <div id="loginErr"></div>
          <button class="btn gold lg" id="loginBtn" type="submit">Log in</button>
        </form>
        <div class="alert info" style="margin-top:18px">
          <b>Forgot your code?</b> Contact ${B.support.name}:
          ${B.support.phones.map((p) => `<a href="tel:+${p.intl}"><b>${p.show}</b></a>`).join(' / ')}
          · <a href="https://wa.me/${B.support.phones[0].intl}" target="_blank" rel="noopener">WhatsApp</a>
        </div>
        <p class="small muted center" style="margin-top:16px">New school? <a href="#/register">Register here</a></p>
      </div>
    </div>`;
    const input = B.$('#l_code');
    input.addEventListener('input', () => {
      let v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!v.startsWith('BUS')) v = 'BUS' + v.replace(/^B?U?S?/, '');
      v = v.slice(0, 11);
      input.value = v.length > 3 ? v.slice(0, 3) + '-' + v.slice(3) : 'BUS-';
    });
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    B.$('#loginForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = B.$('#loginBtn');
      const err = B.$('#loginErr');
      err.innerHTML = '';
      btn.disabled = true;
      btn.textContent = 'Checking…';
      try {
        const r = await B.api('/login', { method: 'POST', body: { code: input.value } });
        B.token = r.token;
        localStorage.setItem('busagwa_token', r.token);
        B.school = r.school;
        B.cache = {};
        location.hash = '#/app/dashboard';
      } catch (ex) {
        err.innerHTML = `<div class="alert err">${B.esc(ex.message)}</div>`;
        btn.disabled = false;
        btn.textContent = 'Log in';
      }
    };
  };
})();
