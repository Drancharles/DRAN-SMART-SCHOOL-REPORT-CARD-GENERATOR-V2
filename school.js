/* BUSAGWA REPORT CARD GENERATOR V1.190 - school dashboard */
(function () {
  'use strict';
  const B = window.B;
  const { $, $$, esc } = B;
  const S = (B.S = { views: {}, m: null });

  const NAV = [
    { k: 'dashboard', i: '', l: 'Dashboard' },
    { k: 'students', i: '', l: 'Students' },
    { k: 'classes', i: '', l: 'Classes' },
    { k: 'subjects', i: '', l: 'Subjects' },
    { k: 'marks', i: '', l: 'Marks' },
    { k: 'reports', i: '', l: 'Report Cards' },
    { k: 'billing', i: '', l: 'Subscription' },
    { k: 'settings', i: '', l: 'Settings' },
    { k: 'help', i: '', l: 'Help' },
  ];
  const TITLES = { dashboard: 'Dashboard', students: 'Students', classes: 'Classes', subjects: 'Subjects', marks: 'Marks entry', reports: 'Report cards', billing: 'Subscription', settings: 'Settings', help: 'Help & support' };
  const LEVEL_LABEL = { nursery: 'Nursery', primary: 'Primary', olevel: 'O-Level', alevel: 'A-Level' };
  const TERM_NAMES = ['One', 'Two', 'Three'];
  B.TERM_NAMES = TERM_NAMES;
  B.LEVEL_LABEL = LEVEL_LABEL;

  /* ---------- data cache ---------- */
  const URLS = { classes: '/classes', subjects: '/subjects', assessments: '/assessments' };
  S.load = async (what, force) => {
    if (!force && B.cache[what]) return B.cache[what];
    const r = await B.api(URLS[what]);
    B.cache[what] = r[what];
    return B.cache[what];
  };
  S.invalidate = (...k) => k.forEach((x) => delete B.cache[x]);
  S.settings = () => Object.assign({ term: 1, year: new Date().getFullYear(), style: 'weighted' }, (B.school && B.school.settings) || {});

  /* ---------- grading helpers (mirror of the server) ---------- */
  S.scheme = (key) => {
    const base = (B.meta.schemes.find((s) => s.key === key) || B.meta.schemes[1]);
    const s = JSON.parse(JSON.stringify(base));
    const ov = (S.settings().grading || {})[s.key];
    if (Array.isArray(ov)) {
      s.bands.forEach((b) => {
        const o = ov.find((x) => x.grade === b.grade);
        if (o) {
          if (Number.isFinite(Number(o.min))) b.min = Number(o.min);
          if (o.remark) b.remark = o.remark;
        }
      });
      s.bands.sort((a, b) => b.min - a.min);
      s.bands[s.bands.length - 1].min = 0;
    }
    return s;
  };
  S.gradeOf = (scheme, pct) => {
    const p = Math.round(Number(pct) || 0);
    return scheme.bands.find((b) => p >= b.min) || scheme.bands[scheme.bands.length - 1];
  };
  S.combine = (entries, assessments, style) => {
    const items = entries
      .filter((e) => e.score !== '' && e.score != null && Number.isFinite(Number(e.score)))
      .map((e) => {
        const a = assessments.find((x) => x.id === e.assessment_id) || {};
        return { pct: (Number(e.score) / (Number(e.out_of) > 0 ? Number(e.out_of) : 100)) * 100, w: Number(a.weight) || 0, o: Number(a.sort_order) || 0 };
      });
    if (!items.length) return null;
    if (style === 'latest') return items.sort((a, b) => b.o - a.o)[0].pct;
    if (style === 'weighted') {
      const ws = items.reduce((s, i) => s + i.w, 0);
      if (ws > 0) return items.reduce((s, i) => s + i.pct * i.w, 0) / ws;
    }
    return items.reduce((s, i) => s + i.pct, 0) / items.length;
  };

  /* ---------- shell ---------- */
  S.render = async (view) => {
    if (!B.token) return (location.hash = '#/login');
    view = NAV.find((n) => n.k === view) ? view : 'dashboard';
    try {
      await B.loadMeta();
      B.school = (await B.api('/school')).school;
    } catch (e) {
      if (!B.token) return;
      $('#app').innerHTML = `<div class="authmain"><div class="alert err">${esc(e.message)}</div><p><a href="#/login">Back to login</a></p></div>`;
      return;
    }
    const sub = (B.school.subscription || {});
    if (sub.state === 'expired' && view !== 'billing' && view !== 'help') return (location.hash = '#/app/billing');
    if (!$('#content')) S.shell();
    S.paintSide();
    S.banner();
    $$('.nav[data-k]').forEach((n) => n.classList.toggle('on', n.dataset.k === view));
    $('#vt').textContent = TITLES[view];
    $('#side').classList.remove('open');
    const st = S.settings();
    $('#termPill').textContent = `Term ${st.term} · ${st.year}`;
    const c = $('#content');
    c.innerHTML = '<div class="empty muted">Loading…</div>';
    try {
      await S.views[view](c);
    } catch (e) {
      c.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    }
    window.scrollTo(0, 0);
  };

  S.shell = () => {
    $('#app').innerHTML = `
    <div class="shell">
      <aside class="side" id="side"></aside>
      <main class="main">
        <div class="mtop">
          <button class="btn ghost sm burger" id="burger" aria-label="Menu">☰</button>
          <h2 id="vt"></h2><span class="grow"></span>
          <span class="pill gold" id="termPill"></span>
        </div>
        <div id="subbar"></div>
        <div id="content"></div>
      </main>
    </div>`;
    $('#burger').onclick = () => $('#side').classList.toggle('open');
  };

  S.banner = () => {
    const sub = B.school.subscription || {};
    const bar = $('#subbar');
    if (!bar) return;
    let html = '';
    if (sub.state === 'trial') html = `<div class="subbar">Free trial: <b>${sub.days_left} day${sub.days_left === 1 ? '' : 's'} left</b>. <a href="#/app/billing">Subscribe now</a></div>`;
    else if (sub.state === 'active' && sub.days_left <= 30) html = `<div class="subbar">Your subscription ends in <b>${sub.days_left} day${sub.days_left === 1 ? '' : 's'}</b> (${B.fmtDate(sub.until)}). <a href="#/app/billing">Renew</a></div>`;
    else if (sub.state === 'expired') html = `<div class="subbar red">Your subscription has expired. <a href="#/app/billing">Renew to continue</a></div>`;
    bar.innerHTML = html;
  };

  S.paintSide = () => {
    const sc = B.school;
    $('#side').innerHTML = `
      <div class="sb"><div class="bd">${sc.badge ? `<img src="${esc(sc.badge)}" alt="">` : B.logoSvg(26)}</div>
        <div><b>${esc(sc.name)}</b><small>${esc(sc.code)}</small></div></div>
      ${NAV.map((n) => `<a class="nav" data-k="${n.k}" href="#/app/${n.k}">${n.l}</a>`).join('')}
      <span class="sp"></span>
      <button class="nav" id="logoutBtn">Log out</button>
      <span class="ver">BUSAGWA ${B.version}</span>`;
    $('#logoutBtn').onclick = () => B.logout();
  };

  /* ---------- reusable bits ---------- */
  const classOptions = (classes, sel, withAll) =>
    (withAll ? `<option value="">All classes</option>` : '<option value="">Choose class…</option>') +
    classes.map((c) => `<option value="${c.id}" ${String(sel) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const termOptions = (sel) => [1, 2, 3].map((t) => `<option value="${t}" ${+sel === t ? 'selected' : ''}>Term ${t}</option>`).join('');
  B.termOptions = termOptions;
  B.classOptions = classOptions;
  const schemeOptions = (sel) => B.meta.schemes.map((s) => `<option value="${s.key}" ${s.key === sel ? 'selected' : ''}>${esc(s.label)}</option>`).join('');
  const avatar = (st) => `<div class="avatar">${st.photo ? `<img src="${esc(st.photo)}" alt="">` : esc(B.initials(st.name))}</div>`;

  S.needSetup = (c, what, view) => {
    c.innerHTML = `<div class="card empty"><h3>${esc(what)}</h3><p>Set this up first, then come back.</p><a class="btn gold" href="#/app/${view}">Go there</a></div>`;
  };

  /* =========================================================== dashboard */
  S.views.dashboard = async (c) => {
    const d = await B.api('/dashboard');
    const sc = B.school;
    const noStudents = d.students === 0;
    c.innerHTML = `
      <div class="card" style="margin-bottom:18px;background:linear-gradient(120deg,var(--ink),var(--ink2));color:#fff;border:0">
        <div class="row">
          <div class="grow"><h3 style="color:#fff;margin-bottom:2px">Welcome, ${esc(sc.name)} </h3>
            <div style="opacity:.8">${esc(sc.motto || 'Let us build great report cards.')}</div></div>
          <div class="center"><div class="small" style="opacity:.7">Your login code</div><b class="mono" style="color:var(--gold);font-size:20px;letter-spacing:.1em">${esc(sc.code)}</b></div>
          <button class="btn gold sm" id="cpc">Copy code</button>
        </div>
      </div>
      <div class="stats">
        <div class="stat"><div class="n">${d.students}</div><div class="l">Students</div></div>
        <div class="stat"><div class="n">${d.classes}</div><div class="l">Classes</div></div>
        <div class="stat"><div class="n">${d.subjects}</div><div class="l">Subjects</div></div>
        <div class="stat dark"><div class="n">${d.marks}</div><div class="l">Marks entered · Term ${d.term} ${d.year}</div></div>
      </div>
      ${noStudents ? `<div class="alert info" style="margin-bottom:18px"><b>Getting started:</b> 1) Check your <a href="#/app/classes">classes</a> and <a href="#/app/subjects">subjects</a> · 2) <a href="#/app/students">Add students</a> · 3) <a href="#/app/marks">Enter marks</a> · 4) <a href="#/app/reports">Print report cards</a></div>` : ''}
      <div class="qa" style="margin-bottom:18px">
        <button data-go="students">Add student<small>Register learners</small></button>
        <button data-go="marks">Enter marks<small>By subject or student</small></button>
        <button data-go="reports">Report cards<small>Edit, print, PDF</small></button>
        <button data-go="settings">Settings<small>Terms, grading, badge</small></button>
      </div>
      <div class="grid2" style="align-items:start">
        <div class="card"><div class="card-head"><h3>Classes &amp; marks progress</h3></div>
          ${d.perClass.length ? `<div class="table-wrap"><table class="t"><tr><th>Class</th><th>Students</th><th>Marks entered</th></tr>
            ${d.perClass.map((r) => {
              const pct = r.students ? Math.round((r.with_marks / r.students) * 100) : 0;
              return `<tr><td><b>${esc(r.name)}</b></td><td>${r.students}</td><td><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar grow"><i style="width:${pct}%"></i></div><span class="small nowrap">${r.with_marks}/${r.students}</span></div></td></tr>`;
            }).join('')}</table></div>` : '<div class="empty muted">No classes yet.</div>'}
        </div>
        <div class="card"><div class="card-head"><h3>Recently added</h3><span class="grow"></span><a class="btn ghost sm" href="#/app/students">All students</a></div>
          ${d.recent.length ? d.recent.map((s) => `<div class="row" style="padding:8px 0;border-bottom:1px solid #eee8d6;flex-wrap:nowrap"><div class="avatar">${esc(B.initials(s.name))}</div><div class="grow"><b>${esc(s.name)}</b><div class="small muted">${esc(s.admission_no)} · ${esc(s.class_name || 'No class')}</div></div></div>`).join('') : '<div class="empty muted">No students yet.</div>'}
        </div>
      </div>`;
    $('#cpc', c).onclick = () => B.copy(sc.code);
    $$('[data-go]', c).forEach((b) => (b.onclick = () => (location.hash = '#/app/' + b.dataset.go)));
  };

  /* ============================================================= students */
  S.views.students = async (c) => {
    const classes = await S.load('classes');
    if (!classes.length) return S.needSetup(c, 'No classes yet', 'classes');
    const state = S.stu || (S.stu = { class_id: '', q: '' });
    c.innerHTML = `
      <div class="filters">
        <label class="f grow"><span>Search</span><input type="text" id="sq" placeholder="Name or admission number" value="${esc(state.q)}"></label>
        <label class="f"><span>Class</span><select id="sc">${classOptions(classes, state.class_id, true)}</select></label>
        <button class="btn gold" id="addStu">Add student</button>
        <button class="btn ghost" id="bulkStu">Bulk add</button>
        <button class="btn ghost" id="csvStu">Export</button>
      </div>
      <div id="stuList"></div>`;
    let list = [];
    const paint = () => {
      const box = $('#stuList');
      if (!list.length) {
        box.innerHTML = `<div class="card empty"><h3>No students found</h3><p>Add your first student to get started.</p></div>`;
        return;
      }
      box.innerHTML = `<div class="small muted" style="margin-bottom:8px">${list.length} student${list.length === 1 ? '' : 's'}</div>
        <div class="table-wrap"><table class="t"><tr><th></th><th>Adm. No</th><th>Name</th><th>Class</th><th>Sex</th><th>Guardian</th><th></th></tr>
        ${list.map((s) => `<tr><td>${avatar(s)}</td><td class="nowrap mono">${esc(s.admission_no)}</td><td><b>${esc(s.name)}</b></td><td>${esc(s.class_name || '—')}</td><td>${esc(s.gender || '—')}</td>
          <td>${esc(s.guardian || '')}<div class="small muted">${esc(s.guardian_phone || '')}</div></td>
          <td class="nowrap right"><button class="icon-btn" data-edit="${s.id}" title="Edit">Edit</button><button class="icon-btn" data-del="${s.id}" title="Delete">Delete</button></td></tr>`).join('')}
        </table></div>`;
      $$('[data-edit]', box).forEach((b) => (b.onclick = () => S.studentForm(list.find((x) => x.id === +b.dataset.edit), refresh)));
      $$('[data-del]', box).forEach(
        (b) =>
          (b.onclick = async () => {
            const s = list.find((x) => x.id === +b.dataset.del);
            if (!(await B.confirm(`Delete <b>${esc(s.name)}</b> and all their marks? This cannot be undone.`, 'Delete student'))) return;
            await B.api('/students/' + s.id, { method: 'DELETE' });
            B.toast('Student deleted', 'ok');
            refresh();
          })
      );
    };
    const refresh = async () => {
      const qs = new URLSearchParams();
      if (state.class_id) qs.set('class_id', state.class_id);
      if (state.q) qs.set('q', state.q);
      try {
        list = (await B.api('/students?' + qs)).students;
        paint();
      } catch (e) {
        B.toast(e.message, 'err');
      }
    };
    let t;
    $('#sq').oninput = (e) => {
      state.q = e.target.value;
      clearTimeout(t);
      t = setTimeout(refresh, 250);
    };
    $('#sc').onchange = (e) => {
      state.class_id = e.target.value;
      refresh();
    };
    $('#addStu').onclick = () => S.studentForm(null, refresh, state.class_id);
    $('#bulkStu').onclick = () => S.bulkForm(refresh, state.class_id);
    $('#csvStu').onclick = () => {
      const rows = [['Admission No', 'Name', 'Class', 'Sex', 'Date of birth', 'Guardian', 'Guardian phone']].concat(
        list.map((s) => [s.admission_no, s.name, s.class_name || '', s.gender, s.dob ? String(s.dob).slice(0, 10) : '', s.guardian, s.guardian_phone])
      );
      const csv = rows.map((r) => r.map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\n');
      B.download(new Blob(['﻿' + csv], { type: 'text/csv' }), 'students.csv');
    };
    await refresh();
  };

  S.studentForm = async (st, done, defClass) => {
    const classes = await S.load('classes');
    const isNew = !st;
    st = st || { name: '', admission_no: '', gender: '', dob: '', class_id: defClass || '', photo: '', guardian: '', guardian_phone: '', address: '', house: '' };
    let nextAdm = '';
    if (isNew) {
      try {
        nextAdm = (await B.api('/students/next-admission')).admission_no;
      } catch (e) {
        /* optional */
      }
    }
    B.modal({
      title: isNew ? 'Add student' : 'Edit student',
      size: 'lg',
      html: `<div class="stack">
        <div class="grid2">
          <label class="f"><span>Full name <em>*</em></span><input type="text" id="s_name" value="${esc(st.name)}" placeholder="e.g. NAKATO Sarah"></label>
          <label class="f"><span>Admission number <em>*</em></span><input type="text" id="s_adm" value="${esc(st.admission_no || nextAdm)}" placeholder="Auto if empty"></label>
        </div>
        <div class="grid3">
          <label class="f"><span>Class <em>*</em></span><select id="s_class">${classOptions(classes, st.class_id)}</select></label>
          <label class="f"><span>Sex</span><select id="s_gender"><option value="">—</option><option value="F" ${st.gender === 'F' ? 'selected' : ''}>Female</option><option value="M" ${st.gender === 'M' ? 'selected' : ''}>Male</option></select></label>
          <label class="f"><span>Date of birth</span><input type="date" id="s_dob" value="${st.dob ? String(st.dob).slice(0, 10) : ''}"></label>
        </div>
        <div class="grid3">
          <label class="f"><span>Parent / guardian</span><input type="text" id="s_g" value="${esc(st.guardian)}"></label>
          <label class="f"><span>Guardian phone</span><input type="tel" id="s_gp" value="${esc(st.guardian_phone)}"></label>
          <label class="f"><span>House / dormitory</span><input type="text" id="s_house" value="${esc(st.house)}"></label>
        </div>
        <label class="f"><span>Home address</span><input type="text" id="s_addr" value="${esc(st.address)}"></label>
        <div class="f"><span style="font-weight:600;font-size:13px">Photo (optional)</span>${B.imgField('photo', 'No photo', st.photo, { round: true, photo: true, hint: 'A clear passport-style picture works best.' })}</div>
      </div>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        {
          label: isNew ? 'Save student' : 'Save changes',
          cls: 'gold',
          close: false,
          onClick: async (m) => {
            const body = {
              name: $('#s_name', m.el).value,
              admission_no: $('#s_adm', m.el).value,
              class_id: $('#s_class', m.el).value,
              gender: $('#s_gender', m.el).value,
              dob: $('#s_dob', m.el).value,
              guardian: $('#s_g', m.el).value,
              guardian_phone: $('#s_gp', m.el).value,
              house: $('#s_house', m.el).value,
              address: $('#s_addr', m.el).value,
              photo: B.imgValue(m.el, 'photo'),
            };
            if (!body.name.trim()) throw new Error('Please enter the student name.');
            if (!body.class_id) throw new Error('Please choose a class.');
            await B.api(isNew ? '/students' : '/students/' + st.id, { method: isNew ? 'POST' : 'PUT', body });
            B.toast(isNew ? 'Student added' : 'Student updated', 'ok');
            m.close();
            done && done();
          },
        },
      ],
      onOpen: (m) => B.bindImgField(m.el, 'photo', { label: 'No photo', max: 260, type: 'image/jpeg', q: 0.8 }),
    });
  };

  S.bulkForm = async (done, defClass) => {
    const classes = await S.load('classes');
    B.modal({
      title: 'Bulk add students',
      html: `<div class="stack">
        <label class="f"><span>Class <em>*</em></span><select id="b_class">${classOptions(classes, defClass)}</select></label>
        <label class="f"><span>One student per line</span>
          <textarea id="b_text" rows="10" placeholder="NAKATO Sarah, F&#10;OKELLO David, M, 2026/0010&#10;MUGISHA Peter"></textarea></label>
        <div class="small muted">Format: <b>Name, Sex (M/F), Admission No</b> — sex and admission number are optional. Missing admission numbers are created automatically.</div>
      </div>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        {
          label: 'Add students',
          cls: 'gold',
          close: false,
          onClick: async (m) => {
            const class_id = $('#b_class', m.el).value;
            if (!class_id) throw new Error('Choose a class first.');
            const students = $('#b_text', m.el)
              .value.split('\n')
              .map((l) => l.split(/[,\t;]/).map((x) => x.trim()))
              .filter((p) => p[0])
              .map((p) => ({ name: p[0], gender: p[1] || '', admission_no: p[2] || '' }));
            if (!students.length) throw new Error('Type at least one student.');
            const r = await B.api('/students/bulk', { method: 'POST', body: { class_id, students } });
            B.toast(`${r.added} student(s) added${r.skipped.length ? `, ${r.skipped.length} skipped (duplicate numbers)` : ''}`, r.skipped.length ? '' : 'ok');
            m.close();
            done && done();
          },
        },
      ],
    });
  };

  /* ============================================================== classes */
  S.views.classes = async (c) => {
    const classes = await S.load('classes', true);
    const levels = B.meta.levels;
    c.innerHTML = `
      <div class="row" style="margin-bottom:14px"><p class="muted grow" style="margin:0">Each class uses a grading scheme. Change it if your school grades differently (for example S.4 on the traditional UCE scale).</p>
        <button class="btn gold" id="addCls">Add class / stream</button></div>
      ${levels
        .map((lv) => {
          const list = classes.filter((x) => x.level === lv.key);
          const missing = B.meta.classes[lv.key].filter((s) => !list.some((x) => x.name === s.name));
          return `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>${esc(lv.label)}</h3><span class="grow"></span>
            ${missing.length ? `<button class="btn ghost sm" data-std="${lv.key}">Add standard ${esc(lv.short)} classes</button>` : ''}</div>
            ${list.length ? `<div class="classgrid">${list.map((k) => `<div class="classcard">
              <div class="row"><h4 class="grow">${esc(k.name)}</h4><button class="icon-btn" data-delc="${k.id}" title="Delete class">Delete</button></div>
              <div class="cnt">${k.students} student${k.students === 1 ? '' : 's'}</div>
              <label class="f"><span>Grading scheme</span><select data-scheme="${k.id}">${schemeOptions(k.scheme)}</select></label>
              <label class="f"><span>Class teacher</span><input type="text" data-teacher="${k.id}" value="${esc(k.class_teacher)}" placeholder="Name"></label>
            </div>`).join('')}</div>` : '<div class="muted">No classes at this level.</div>'}
          </div>`;
        })
        .join('')}`;
    $('#addCls').onclick = () => S.classForm();
    $$('[data-std]', c).forEach(
      (b) =>
        (b.onclick = async () => {
          const lv = b.dataset.std;
          const have = classes.filter((x) => x.level === lv).map((x) => x.name);
          for (const s of B.meta.classes[lv]) if (!have.includes(s.name)) await B.api('/classes', { method: 'POST', body: { level: lv, name: s.name } });
          S.invalidate('classes');
          B.toast('Classes added', 'ok');
          S.render('classes');
        })
    );
    $$('[data-scheme]', c).forEach(
      (s) =>
        (s.onchange = async () => {
          await B.api('/classes/' + s.dataset.scheme, { method: 'PUT', body: { scheme: s.value } });
          S.invalidate('classes');
          B.toast('Grading scheme updated', 'ok');
        })
    );
    $$('[data-teacher]', c).forEach(
      (s) =>
        (s.onchange = async () => {
          await B.api('/classes/' + s.dataset.teacher, { method: 'PUT', body: { class_teacher: s.value } });
          S.invalidate('classes');
          B.toast('Saved', 'ok');
        })
    );
    $$('[data-delc]', c).forEach(
      (b) =>
        (b.onclick = async () => {
          if (!(await B.confirm('Delete this class?', 'Delete'))) return;
          try {
            await B.api('/classes/' + b.dataset.delc, { method: 'DELETE' });
            S.invalidate('classes');
            S.render('classes');
          } catch (e) {
            B.toast(e.message, 'err');
          }
        })
    );
  };

  S.classForm = () => {
    const lv0 = (B.school.levels && B.school.levels[0]) || 'primary';
    const baseOpts = (lv) => B.meta.classes[lv].map((x) => `<option>${esc(x.name)}</option>`).join('') + '<option value="__custom">Other (type a name)…</option>';
    B.modal({
      title: 'Add class or stream',
      size: 'sm',
      html: `<div class="stack">
        <label class="f"><span>Level</span><select id="c_lv">${B.meta.levels.map((l) => `<option value="${l.key}" ${l.key === lv0 ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select></label>
        <label class="f"><span>Class</span><select id="c_base">${baseOpts(lv0)}</select></label>
        <label class="f hide" id="c_cw"><span>Custom class name</span><input type="text" id="c_custom" placeholder="e.g. Reception"></label>
        <label class="f"><span>Stream (optional)</span><input type="text" id="c_stream" placeholder="e.g. A, Blue, North"></label>
      </div>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        {
          label: 'Add class',
          cls: 'gold',
          close: false,
          onClick: async (m) => {
            const level = $('#c_lv', m.el).value;
            let name = $('#c_base', m.el).value;
            if (name === '__custom') name = $('#c_custom', m.el).value.trim();
            if (!name) throw new Error('Type the class name.');
            await B.api('/classes', { method: 'POST', body: { level, name, stream: $('#c_stream', m.el).value } });
            S.invalidate('classes');
            m.close();
            B.toast('Class added', 'ok');
            S.render('classes');
          },
        },
      ],
      onOpen: (m) => {
        $('#c_lv', m.el).onchange = (e) => ($('#c_base', m.el).innerHTML = baseOpts(e.target.value));
        $('#c_base', m.el).onchange = (e) => $('#c_cw', m.el).classList.toggle('hide', e.target.value !== '__custom');
      },
    });
  };

  /* ============================================================= subjects */
  S.views.subjects = async (c) => {
    const subjects = await S.load('subjects', true);
    const lv = S.subLevel || (B.school.levels && B.school.levels[0]) || 'primary';
    S.subLevel = lv;
    const list = subjects.filter((s) => s.level === lv);
    c.innerHTML = `
      <div class="tabs">${B.meta.levels.map((l) => `<button class="tab ${l.key === lv ? 'on' : ''}" data-lv="${l.key}">${esc(l.short)}</button>`).join('')}</div>
      <div class="row" style="margin-bottom:14px">
        <p class="muted grow" style="margin:0">${list.length} subject${list.length === 1 ? '' : 's'} at ${esc(LEVEL_LABEL[lv])}. A subject appears on a report card only when the student has marks in it.</p>
        <button class="btn gold" id="addSub">Add subject</button>
        <button class="btn ghost" id="catSub">Pick from Uganda curriculum</button>
      </div>
      ${list.length ? `<div class="table-wrap"><table class="t"><tr><th>Subject</th><th>Code</th><th>Type</th><th>Teacher</th><th></th></tr>
        ${list.map((s) => `<tr><td><b>${esc(s.name)}</b></td><td class="mono">${esc(s.code)}</td>
          <td>${s.is_core ? '<span class="pill gold">PLE core</span> ' : ''}${s.is_subsidiary ? '<span class="pill">Subsidiary</span>' : ''}</td>
          <td>${esc(s.teacher || '—')}</td>
          <td class="nowrap right"><button class="icon-btn" data-edit="${s.id}">Edit</button><button class="icon-btn" data-del="${s.id}">Delete</button></td></tr>`).join('')}
        </table></div>` : `<div class="card empty"><h3>No subjects at this level</h3><p>Pick from the Uganda curriculum list or add your own.</p></div>`}`;
    $$('[data-lv]', c).forEach((b) => (b.onclick = () => { S.subLevel = b.dataset.lv; S.render('subjects'); }));
    $('#addSub').onclick = () => S.subjectForm(null, lv);
    $('#catSub').onclick = () => S.catalogForm(lv, subjects);
    $$('[data-edit]', c).forEach((b) => (b.onclick = () => S.subjectForm(subjects.find((x) => x.id === +b.dataset.edit), lv)));
    $$('[data-del]', c).forEach(
      (b) =>
        (b.onclick = async () => {
          const s = subjects.find((x) => x.id === +b.dataset.del);
          if (!(await B.confirm(`Delete <b>${esc(s.name)}</b>? All marks recorded in this subject will also be deleted.`, 'Delete subject'))) return;
          await B.api('/subjects/' + s.id, { method: 'DELETE' });
          S.invalidate('subjects');
          S.render('subjects');
        })
    );
  };

  S.subjectForm = (sub, lv) => {
    const isNew = !sub;
    sub = sub || { name: '', code: '', teacher: '', is_core: false, is_subsidiary: false };
    B.modal({
      title: isNew ? 'Add subject' : 'Edit subject',
      size: 'sm',
      html: `<div class="stack">
        <label class="f"><span>Subject name <em>*</em></span><input type="text" id="u_name" value="${esc(sub.name)}"></label>
        <div class="grid2"><label class="f"><span>Short code</span><input type="text" id="u_code" value="${esc(sub.code)}" maxlength="12"></label>
        <label class="f"><span>Teacher initials</span><input type="text" id="u_t" value="${esc(sub.teacher)}" maxlength="40"></label></div>
        ${lv === 'primary' ? `<label class="check"><input type="checkbox" id="u_core" ${sub.is_core ? 'checked' : ''}> Counts in the PLE aggregate (English, Maths, Science, SST)</label>` : ''}
        ${lv === 'alevel' ? `<label class="check"><input type="checkbox" id="u_sub" ${sub.is_subsidiary ? 'checked' : ''}> Subsidiary subject (General Paper, Sub ICT, Sub Maths)</label>` : ''}
      </div>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        {
          label: 'Save',
          cls: 'gold',
          close: false,
          onClick: async (m) => {
            const body = {
              name: $('#u_name', m.el).value,
              code: $('#u_code', m.el).value,
              teacher: $('#u_t', m.el).value,
              level: lv,
              is_core: $('#u_core', m.el) ? $('#u_core', m.el).checked : false,
              is_subsidiary: $('#u_sub', m.el) ? $('#u_sub', m.el).checked : false,
            };
            if (!body.name.trim()) throw new Error('Subject name is required.');
            await B.api(isNew ? '/subjects' : '/subjects/' + sub.id, { method: isNew ? 'POST' : 'PUT', body });
            S.invalidate('subjects');
            m.close();
            S.render('subjects');
          },
        },
      ],
    });
  };

  S.catalogForm = (lv, existing) => {
    const have = new Set(existing.filter((s) => s.level === lv).map((s) => s.name));
    const items = B.meta.subjects[lv];
    B.modal({
      title: `Uganda ${esc(LEVEL_LABEL[lv])} subjects`,
      html: `<p class="muted" style="margin-top:0">Tick the subjects your school teaches. Already added subjects are greyed out.</p>
        <label class="check" style="margin-bottom:8px"><input type="checkbox" id="k_all"> Select all not yet added</label>
        <div class="grid2" style="gap:6px 14px">${items.map((s, i) => `<label class="check" style="${have.has(s.name) ? 'opacity:.45' : ''}"><input type="checkbox" data-n="${i}" ${have.has(s.name) ? 'checked disabled' : ''}> ${esc(s.name)}</label>`).join('')}</div>`,
      size: 'lg',
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        {
          label: 'Add selected subjects',
          cls: 'gold',
          close: false,
          onClick: async (m) => {
            const names = $$('input[data-n]:checked:not(:disabled)', m.el).map((i) => items[+i.dataset.n].name);
            if (!names.length) throw new Error('Tick at least one subject.');
            const r = await B.api('/subjects/load-defaults', { method: 'POST', body: { level: lv, names } });
            S.invalidate('subjects');
            B.toast(`${r.added} subject(s) added`, 'ok');
            m.close();
            S.render('subjects');
          },
        },
      ],
      onOpen: (m) => {
        $('#k_all', m.el).onchange = (e) => $$('input[data-n]:not(:disabled)', m.el).forEach((i) => (i.checked = e.target.checked));
      },
    });
  };

  /* =============================================================== marks */
  S.views.marks = async (c) => {
    const [classes, subjects, assessments] = await Promise.all([S.load('classes'), S.load('subjects'), S.load('assessments')]);
    if (!classes.length) return S.needSetup(c, 'No classes yet', 'classes');
    if (!assessments.length) return S.needSetup(c, 'No assessment types yet (BOT / Mid-term / End of term)', 'settings');
    const st = S.settings();
    const m = S.m || (S.m = { mode: 'subject', class_id: '', subject_id: '', assessment_id: assessments[assessments.length - 1].id, student_id: '', term: st.term, year: st.year });
    c.innerHTML = `
      <div class="tabs"><button class="tab ${m.mode === 'subject' ? 'on' : ''}" data-mode="subject">By subject (whole class)</button>
        <button class="tab ${m.mode === 'student' ? 'on' : ''}" data-mode="student">By student (all subjects)</button></div>
      <div class="card" id="mctl"></div>
      <div id="marea" style="margin-top:16px"></div>`;
    $$('[data-mode]', c).forEach((b) => (b.onclick = () => { m.mode = b.dataset.mode; S.render('marks'); }));
    if (m.mode === 'subject') S.marksBySubject(classes, subjects, assessments);
    else S.marksByStudent(classes, subjects, assessments);
  };

  const yearOptions = (sel) => {
    const y = new Date().getFullYear();
    return [y + 1, y, y - 1, y - 2, y - 3].map((v) => `<option ${+sel === v ? 'selected' : ''}>${v}</option>`).join('');
  };
  B.yearOptions = yearOptions;

  S.marksBySubject = (classes, subjects, assessments) => {
    const m = S.m;
    const ctl = $('#mctl');
    const subjFor = () => {
      const cls = classes.find((x) => x.id === +m.class_id);
      return cls ? subjects.filter((s) => s.level === cls.level) : [];
    };
    const drawCtl = () => {
      const subs = subjFor();
      if (!subs.some((s) => s.id === +m.subject_id)) m.subject_id = subs[0] ? subs[0].id : '';
      ctl.innerHTML = `<div class="grid4">
        <label class="f"><span>Class</span><select id="m_class">${classOptions(classes, m.class_id)}</select></label>
        <label class="f"><span>Subject</span><select id="m_sub">${subs.map((s) => `<option value="${s.id}" ${+m.subject_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('') || '<option value="">Choose class first</option>'}</select></label>
        <label class="f"><span>Assessment</span><select id="m_ass">${assessments.map((a) => `<option value="${a.id}" ${+m.assessment_id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label class="f"><span>Marked out of</span><input type="number" id="m_out" min="1" step="any" value="${esc(m.out_of || (assessments.find((a) => a.id === +m.assessment_id) || {}).out_of || 100)}"></label>
        <label class="f"><span>Term</span><select id="m_term">${termOptions(m.term)}</select></label>
        <label class="f"><span>Year</span><select id="m_year">${yearOptions(m.year)}</select></label>
      </div>`;
      $('#m_class').onchange = (e) => { m.class_id = e.target.value; drawCtl(); loadSheet(); };
      $('#m_sub').onchange = (e) => { m.subject_id = e.target.value; loadSheet(); };
      $('#m_ass').onchange = (e) => {
        m.assessment_id = e.target.value;
        m.out_of = (assessments.find((a) => a.id === +e.target.value) || {}).out_of || 100;
        $('#m_out').value = m.out_of;
        loadSheet();
      };
      $('#m_out').onchange = (e) => { m.out_of = e.target.value; recalcAll(); };
      $('#m_term').onchange = (e) => { m.term = +e.target.value; loadSheet(); };
      $('#m_year').onchange = (e) => { m.year = +e.target.value; loadSheet(); };
    };
    const area = $('#marea');
    let scheme;
    const gradeCell = (tr) => {
      const out = Number($('#m_out').value) || 100;
      const inp = $('input', tr);
      const v = inp.value;
      const g = $('.gr', tr);
      const p = $('.pc', tr);
      inp.classList.remove('bad');
      if (v === '') { g.textContent = ''; p.textContent = ''; return; }
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > out) { inp.classList.add('bad'); g.textContent = '?'; p.textContent = ''; return; }
      const pct = (n / out) * 100;
      p.textContent = Math.round(pct) + '%';
      g.textContent = S.gradeOf(scheme, pct).grade;
    };
    const recalcAll = () => $$('#sheet tbody tr').forEach(gradeCell);
    const loadSheet = async () => {
      if (!m.class_id || !m.subject_id || !m.assessment_id) {
        area.innerHTML = `<div class="card empty"><p>Choose a class and subject to start entering marks.</p></div>`;
        return;
      }
      area.innerHTML = '<div class="empty muted">Loading class list…</div>';
      try {
        const cls = classes.find((x) => x.id === +m.class_id);
        scheme = S.scheme(cls.scheme);
        const r = await B.api(`/marks?class_id=${m.class_id}&subject_id=${m.subject_id}&assessment_id=${m.assessment_id}&term=${m.term}&year=${m.year}`);
        if (r.marks.length && Number(r.marks[0].out_of) !== Number($('#m_out').value)) {
          m.out_of = Number(r.marks[0].out_of);
          $('#m_out').value = m.out_of;
        }
        const map = new Map(r.marks.map((x) => [x.student_id, x.score]));
        if (!r.students.length) {
          area.innerHTML = `<div class="card empty"><p>This class has no students yet.</p><a class="btn gold" href="#/app/students">Add students</a></div>`;
          return;
        }
        const sub = subjects.find((s) => s.id === +m.subject_id);
        area.innerHTML = `<div class="card"><div class="card-head"><h3>${esc(cls.name)} · ${esc(sub.name)}</h3><span class="grow"></span>
            <div class="legend">${scheme.bands.map((b) => `<span>${esc(b.grade)} ${b.min}+</span>`).join('')}</div></div>
          <div class="table-wrap sheet"><table class="t" id="sheet"><thead><tr><th>#</th><th>Adm. No</th><th>Student</th><th>Mark</th><th>%</th><th>Grade</th></tr></thead><tbody>
          ${r.students.map((s, i) => `<tr data-sid="${s.id}"><td>${i + 1}</td><td class="mono">${esc(s.admission_no)}</td><td><b>${esc(s.name)}</b></td>
            <td><input type="number" step="any" min="0" inputmode="decimal" value="${map.has(s.id) ? Number(map.get(s.id)) : ''}"></td><td class="pc muted"></td><td class="gr"></td></tr>`).join('')}
          </tbody></table></div>
          <div class="sticky-save"><span class="muted small grow">Leave a box empty if the student has no mark. Use Enter or ↓ to move down.</span>
            <button class="btn gold" id="saveMarks">Save marks</button></div></div>`;
        const inputs = $$('#sheet tbody input');
        inputs.forEach((inp, i) => {
          inp.addEventListener('input', () => gradeCell(inp.closest('tr')));
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); (inputs[i + 1] || inp).focus(); (inputs[i + 1] || inp).select(); }
            if (e.key === 'ArrowUp') { e.preventDefault(); (inputs[i - 1] || inp).focus(); }
          });
        });
        recalcAll();
        $('#saveMarks').onclick = async (e) => {
          const btn = e.target;
          if ($$('#sheet input.bad').length) return B.toast('Fix the red marks first (they must be between 0 and ' + $('#m_out').value + ').', 'err');
          btn.disabled = true;
          try {
            const entries = $$('#sheet tbody tr').map((tr) => ({ student_id: +tr.dataset.sid, score: $('input', tr).value }));
            const res = await B.api('/marks/bulk', { method: 'POST', body: { subject_id: +m.subject_id, assessment_id: +m.assessment_id, term: m.term, year: m.year, out_of: Number($('#m_out').value) || 100, entries } });
            B.toast(`Saved ${res.saved} mark(s)` + (res.cleared ? `, cleared ${res.cleared}` : ''), 'ok');
          } catch (ex) {
            B.toast(ex.message, 'err');
          }
          btn.disabled = false;
        };
      } catch (e) {
        area.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
      }
    };
    drawCtl();
    loadSheet();
  };

  S.marksByStudent = async (classes, subjects, assessments) => {
    const m = S.m;
    const ctl = $('#mctl');
    const area = $('#marea');
    let students = [];
    const style = S.settings().style;
    const loadStudents = async () => {
      students = m.class_id ? (await B.api('/students?class_id=' + m.class_id)).students : [];
      if (!students.some((s) => s.id === +m.student_id)) m.student_id = students[0] ? students[0].id : '';
    };
    const drawCtl = () => {
      ctl.innerHTML = `<div class="grid4">
        <label class="f"><span>Class</span><select id="m_class">${classOptions(classes, m.class_id)}</select></label>
        <label class="f"><span>Student</span><select id="m_stu">${students.map((s) => `<option value="${s.id}" ${+m.student_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('') || '<option value="">—</option>'}</select></label>
        <label class="f"><span>Term</span><select id="m_term">${termOptions(m.term)}</select></label>
        <label class="f"><span>Year</span><select id="m_year">${yearOptions(m.year)}</select></label></div>
        <div class="row" style="margin-top:10px"><button class="btn ghost sm" id="pv">‹ Previous</button><button class="btn ghost sm" id="nx">Next ›</button><span class="small muted">${students.length ? `Student ${students.findIndex((s) => s.id === +m.student_id) + 1} of ${students.length}` : ''}</span></div>`;
      $('#m_class').onchange = async (e) => { m.class_id = e.target.value; await loadStudents(); drawCtl(); sheet(); };
      $('#m_stu').onchange = (e) => { m.student_id = e.target.value; drawCtl(); sheet(); };
      $('#m_term').onchange = (e) => { m.term = +e.target.value; sheet(); };
      $('#m_year').onchange = (e) => { m.year = +e.target.value; sheet(); };
      const step = (d) => {
        const i = students.findIndex((s) => s.id === +m.student_id) + d;
        if (students[i]) { m.student_id = students[i].id; drawCtl(); sheet(); }
      };
      $('#pv').onclick = () => step(-1);
      $('#nx').onclick = () => step(1);
    };
    const sheet = async () => {
      const cls = classes.find((x) => x.id === +m.class_id);
      if (!cls || !m.student_id) {
        area.innerHTML = `<div class="card empty"><p>Choose a class and a student.</p></div>`;
        return;
      }
      const scheme = S.scheme(cls.scheme);
      const subs = subjects.filter((s) => s.level === cls.level);
      if (!subs.length) return (area.innerHTML = `<div class="card empty"><p>No subjects at this level yet.</p><a class="btn gold" href="#/app/subjects">Add subjects</a></div>`);
      area.innerHTML = '<div class="empty muted">Loading…</div>';
      const r = await B.api(`/marks/student?student_id=${m.student_id}&term=${m.term}&year=${m.year}`);
      const key = (s, a) => `${s}_${a}`;
      const map = new Map(r.marks.map((x) => [key(x.subject_id, x.assessment_id), x]));
      const stu = students.find((s) => s.id === +m.student_id);
      area.innerHTML = `<div class="card"><div class="card-head"><h3>${esc(stu.name)}</h3><span class="pill">${esc(stu.admission_no)}</span><span class="grow"></span><span class="small muted">Term ${m.term} · ${m.year}</span></div>
        <div class="table-wrap sheet cellgrid"><table class="t" id="sheet"><thead><tr><th>Subject</th>${assessments.map((a) => `<th>${esc(a.short || a.name)}<br><span class="muted" style="text-transform:none">/${a.out_of}</span></th>`).join('')}<th>Final %</th><th>Grade</th></tr></thead><tbody>
        ${subs.map((s) => `<tr data-sub="${s.id}"><td><b>${esc(s.name)}</b></td>${assessments.map((a) => {
          const ex = map.get(key(s.id, a.id));
          return `<td><input type="number" step="any" min="0" data-a="${a.id}" data-out="${ex ? Number(ex.out_of) : Number(a.out_of)}" placeholder="/${ex ? Number(ex.out_of) : Number(a.out_of)}" value="${ex ? Number(ex.score) : ''}"></td>`;
        }).join('')}<td class="fin"><b></b></td><td class="gr"></td></tr>`).join('')}
        </tbody></table></div>
        <div class="sticky-save"><span class="muted small grow">Final mark uses your school's calculation style (${esc(style)}). Change it in Settings → Marks.</span><button class="btn gold" id="saveStu">Save marks</button></div></div>`;
      const calc = (tr) => {
        const entries = $$('input', tr).map((i) => ({ assessment_id: +i.dataset.a, score: i.value, out_of: +i.dataset.out }));
        let bad = false;
        $$('input', tr).forEach((i) => {
          const v = i.value;
          const ok = v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= +i.dataset.out);
          i.classList.toggle('bad', !ok);
          if (!ok) bad = true;
        });
        const f = bad ? null : S.combine(entries, assessments, style);
        $('.fin b', tr).textContent = f == null ? '' : Math.round(f);
        $('.gr', tr).textContent = f == null ? (bad ? '?' : '') : S.gradeOf(scheme, f).grade;
      };
      $$('#sheet tbody tr').forEach((tr) => {
        calc(tr);
        $$('input', tr).forEach((i) => i.addEventListener('input', () => calc(tr)));
      });
      $('#saveStu').onclick = async (e) => {
        if ($$('#sheet input.bad').length) return B.toast('Fix the red marks first.', 'err');
        e.target.disabled = true;
        try {
          const entries = [];
          $$('#sheet tbody tr').forEach((tr) => $$('input', tr).forEach((i) => entries.push({ subject_id: +tr.dataset.sub, assessment_id: +i.dataset.a, score: i.value, out_of: +i.dataset.out })));
          const res = await B.api('/marks/student', { method: 'POST', body: { student_id: +m.student_id, term: m.term, year: m.year, entries } });
          B.toast(`Saved ${res.saved} mark(s)`, 'ok');
        } catch (ex) {
          B.toast(ex.message, 'err');
        }
        e.target.disabled = false;
      };
    };
    await loadStudents();
    drawCtl();
    sheet();
  };

  /* ============================================================ settings */
  S.views.settings = async (c) => {
    const tab = S.setTab || 'profile';
    const tabs = [['profile', 'School profile'], ['reports', 'Report options'], ['marks', 'Marks & assessments'], ['grading', 'Grading scales'], ['account', 'Account']];
    c.innerHTML = `<div class="tabs">${tabs.map((t) => `<button class="tab ${t[0] === tab ? 'on' : ''}" data-t="${t[0]}">${t[1]}</button>`).join('')}</div><div id="setbody"></div>`;
    $$('[data-t]', c).forEach((b) => (b.onclick = () => { S.setTab = b.dataset.t; S.render('settings'); }));
    await S.setTabs[tab]($('#setbody'));
  };

  const saveSchool = async (body) => {
    const r = await B.api('/school', { method: 'PUT', body });
    B.school = r.school;
    S.paintSide();
    $$('.nav[data-k]').forEach((n) => n.classList.toggle('on', n.dataset.k === 'settings'));
    const st = S.settings();
    $('#termPill').textContent = `Term ${st.term} · ${st.year}`;
    return r.school;
  };

  S.setTabs = {
    profile: (el) => {
      const s = B.school;
      el.innerHTML = `<div class="card"><div class="stack">
        <div class="grid2"><label class="f"><span>School name</span><input type="text" id="p_name" value="${esc(s.name)}"></label>
          <label class="f"><span>Motto</span><input type="text" id="p_motto" value="${esc(s.motto)}"></label></div>
        <div class="grid3"><label class="f"><span>Email</span><input type="email" id="p_email" value="${esc(s.email)}"></label>
          <label class="f"><span>Phone</span><input type="tel" id="p_phone" value="${esc(s.phone)}"></label>
          <label class="f"><span>Alternative phone</span><input type="tel" id="p_phone2" value="${esc(s.phone2)}"></label></div>
        <div class="grid3"><label class="f"><span>Address</span><input type="text" id="p_addr" value="${esc(s.address)}"></label>
          <label class="f"><span>District</span><input type="text" id="p_dist" value="${esc(s.district)}"></label>
          <label class="f"><span>P.O. Box</span><input type="text" id="p_box" value="${esc(s.po_box)}"></label></div>
        <div class="grid2"><label class="f"><span>Website</span><input type="text" id="p_web" value="${esc(s.website)}"></label>
          <label class="f"><span>Head teacher / Principal</span><input type="text" id="p_head" value="${esc(s.headteacher)}"></label></div>
        <div class="grid3">
          <div class="f"><span style="font-weight:600;font-size:13px">School badge</span>${B.imgField('badge', 'Badge', s.badge, { hint: 'Shown on every report card.' })}</div>
          <div class="f"><span style="font-weight:600;font-size:13px">Head teacher signature</span>${B.imgField('sig', 'Signature', s.settings.head_signature, { hint: 'Photo of signature on white paper.' })}</div>
          <div class="f"><span style="font-weight:600;font-size:13px">School stamp</span>${B.imgField('stamp', 'Stamp', s.settings.stamp, { hint: 'Optional round stamp.' })}</div>
        </div>
        <div><button class="btn gold" id="saveProf">Save profile</button></div></div></div>`;
      B.bindImgField(el, 'badge', { label: 'Badge', max: 320, type: 'image/png' });
      B.bindImgField(el, 'sig', { label: 'Signature', max: 380, type: 'image/png' });
      B.bindImgField(el, 'stamp', { label: 'Stamp', max: 320, type: 'image/png' });
      $('#saveProf').onclick = async (e) => {
        e.target.disabled = true;
        try {
          await saveSchool({
            name: $('#p_name').value, motto: $('#p_motto').value, email: $('#p_email').value, phone: $('#p_phone').value, phone2: $('#p_phone2').value,
            address: $('#p_addr').value, district: $('#p_dist').value, po_box: $('#p_box').value, website: $('#p_web').value, headteacher: $('#p_head').value,
            badge: B.imgValue(el, 'badge'), settings: { head_signature: B.imgValue(el, 'sig'), stamp: B.imgValue(el, 'stamp') },
          });
          B.toast('Profile saved', 'ok');
        } catch (ex) {
          B.toast(ex.message, 'err');
        }
        e.target.disabled = false;
      };
    },

    reports: (el) => {
      const st = S.settings();
      const chk = (k, l) => `<label class="check"><input type="checkbox" id="o_${k}" ${st[k] ? 'checked' : ''}> ${l}</label>`;
      el.innerHTML = `<div class="card"><div class="stack">
        <div class="grid3"><label class="f"><span>Current term</span><select id="o_term">${termOptions(st.term)}</select></label>
          <label class="f"><span>Current year</span><select id="o_year">${yearOptions(st.year)}</select></label>
          <label class="f"><span>Report title (optional)</span><input type="text" id="o_title" value="${esc(st.report_title)}" placeholder="END OF TERM REPORT"></label></div>
        <div class="grid2"><label class="f"><span>Term ended on</span><input type="text" id="o_end" value="${esc(st.term_end)}" placeholder="e.g. 5th December 2026"></label>
          <label class="f"><span>Next term begins</span><input type="text" id="o_next" value="${esc(st.next_term)}" placeholder="e.g. 3rd February 2027"></label></div>
        <div class="grid2"><label class="f"><span>Next term school fees</span><input type="text" id="o_fees" value="${esc(st.next_term_fees)}" placeholder="e.g. UGX 350,000"></label>
          <label class="f"><span>Requirements / notes for parents</span><input type="text" id="o_req" value="${esc(st.requirements)}" placeholder="e.g. 2 reams of paper, 1 broom"></label></div>
        <div class="grid2" style="gap:8px">${chk('show_photo', 'Show learner photo')}${chk('show_watermark', 'Show badge watermark')}${chk('show_class_avg', 'Show class average column')}${chk('show_teacher', 'Show teacher initials column')}${chk('show_key', 'Show grading key at the bottom')}</div>
        <div><button class="btn gold" id="saveOpt">Save options</button></div></div></div>`;
      $('#saveOpt').onclick = async () => {
        const g = (k) => $('#o_' + k).checked;
        try {
          await saveSchool({ settings: { term: $('#o_term').value, year: $('#o_year').value, report_title: $('#o_title').value, term_end: $('#o_end').value, next_term: $('#o_next').value, next_term_fees: $('#o_fees').value, requirements: $('#o_req').value, show_photo: g('show_photo'), show_watermark: g('show_watermark'), show_class_avg: g('show_class_avg'), show_teacher: g('show_teacher'), show_key: g('show_key') } });
          if (S.m) { S.m.term = +$('#o_term').value; S.m.year = +$('#o_year').value; }
          B.toast('Report options saved', 'ok');
        } catch (ex) {
          B.toast(ex.message, 'err');
        }
      };
    },

    marks: async (el) => {
      const ass = await S.load('assessments', true);
      const st = S.settings();
      const total = ass.reduce((s, a) => s + Number(a.weight), 0);
      el.innerHTML = `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Assessment types (mark styles)</h3><span class="grow"></span><button class="btn gold sm" id="addAss">Add assessment</button></div>
        <p class="muted" style="margin-top:0">These are the columns teachers enter marks for (for example Beginning of Term, Mid Term, End of Term, Test, Project). Each has a default maximum mark and a weight.</p>
        <div class="table-wrap"><table class="t"><tr><th>Name</th><th>Short</th><th>Out of</th><th>Weight %</th><th></th></tr>
        ${ass.map((a) => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.short)}</td><td>${Number(a.out_of)}</td><td>${Number(a.weight)}</td><td class="right nowrap"><button class="icon-btn" data-ea="${a.id}">Edit</button><button class="icon-btn" data-da="${a.id}">Delete</button></td></tr>`).join('')}
        </table></div>
        <div class="small muted" style="margin-top:8px">Total weight of all types: <b>${total}</b>. Weights only matter for the “weighted” style, and only the assessments that have marks are used.</div></div>
        <div class="card"><h3>How the final subject mark is calculated</h3>
          <div class="stack"><label class="f"><span>Calculation style</span><select id="cs">
            <option value="weighted" ${st.style === 'weighted' ? 'selected' : ''}>Weighted (uses the weights above)</option>
            <option value="average" ${st.style === 'average' ? 'selected' : ''}>Simple average of all assessments entered</option>
            <option value="latest" ${st.style === 'latest' ? 'selected' : ''}>Latest assessment only (e.g. End of Term exam)</option></select></label>
          <div><button class="btn gold" id="saveCs">Save style</button></div></div></div>`;
      $('#saveCs').onclick = async () => { await saveSchool({ settings: { style: $('#cs').value } }); B.toast('Calculation style saved', 'ok'); };
      $('#addAss').onclick = () => S.assForm(null);
      $$('[data-ea]', el).forEach((b) => (b.onclick = () => S.assForm(ass.find((x) => x.id === +b.dataset.ea))));
      $$('[data-da]', el).forEach(
        (b) =>
          (b.onclick = async () => {
            if (!(await B.confirm('Delete this assessment type? All marks recorded under it will be deleted too.', 'Delete'))) return;
            await B.api('/assessments/' + b.dataset.da, { method: 'DELETE' });
            S.invalidate('assessments');
            S.render('settings');
          })
      );
    },

    grading: (el) => {
      const ov = S.settings().grading || {};
      el.innerHTML = `<div class="alert info" style="margin-bottom:14px">Mark ranges below are the usual Ugandan defaults. Your school can change the lowest mark for each grade. Changes apply to report cards immediately.</div>
        ${B.meta.schemes.map((sc) => {
          const cur = S.scheme(sc.key);
          return `<div class="card" style="margin-bottom:14px" data-sch="${sc.key}"><div class="card-head"><h3>${esc(sc.label)}</h3><span class="grow"></span><button class="btn ghost sm" data-reset="${sc.key}">Reset to default</button></div>
            <div class="table-wrap"><table class="t"><tr><th>Grade</th><th>Lowest mark</th><th>Meaning</th></tr>
            ${cur.bands.map((b) => `<tr><td><b>${esc(b.grade)}</b></td><td><input type="number" min="0" max="100" data-g="${esc(b.grade)}" value="${b.min}" style="width:90px" ${b.min === 0 && b === cur.bands[cur.bands.length - 1] ? 'disabled' : ''}></td><td><input type="text" data-r="${esc(b.grade)}" value="${esc(b.remark)}" maxlength="40"></td></tr>`).join('')}
            </table></div>
            ${sc.divisions ? `<div class="small muted" style="margin-top:8px">Divisions by aggregate: ${sc.divisions.map((d, i) => `${d.name} ${i === 0 ? 'up to' : 'to'} ${d.max}`).join(' · ')}</div>` : ''}
            <div style="margin-top:10px"><button class="btn gold sm" data-save="${sc.key}">Save ${esc(sc.key.replace('_', ' '))}</button></div></div>`;
        }).join('')}`;
      $$('[data-save]', el).forEach(
        (b) =>
          (b.onclick = async () => {
            const k = b.dataset.save;
            const card = $(`[data-sch="${k}"]`, el);
            const arr = $$('[data-g]', card).map((i) => ({ grade: i.dataset.g, min: Number(i.value) || 0, remark: $(`[data-r="${i.dataset.g}"]`, card).value }));
            const all = Object.assign({}, S.settings().grading || {}, { [k]: arr });
            await saveSchool({ settings: { grading: all } });
            B.toast('Grading scale saved', 'ok');
          })
      );
      $$('[data-reset]', el).forEach(
        (b) =>
          (b.onclick = async () => {
            const all = Object.assign({}, S.settings().grading || {});
            delete all[b.dataset.reset];
            await saveSchool({ settings: { grading: all } });
            B.toast('Reset to default', 'ok');
            S.render('settings');
          })
      );
      void ov;
    },

    account: (el) => {
      const s = B.school;
      el.innerHTML = `<div class="card"><h3>Your login code</h3>
        <div class="codebox">${esc(s.code)}</div>
        <div class="row" style="justify-content:center"><button class="btn ghost" id="cp">Copy code</button><button class="btn ghost" id="lo">Log out</button></div>
        <p class="muted center small">Registered ${B.fmtDate(s.created_at)} · Keep this code private. Lost it? Call ${B.support.name}: ${B.support.phones.map((p) => p.show).join(' / ')}</p></div>`;
      $('#cp').onclick = () => B.copy(s.code);
      $('#lo').onclick = () => B.logout();
    },
  };

  S.assForm = (a) => {
    const isNew = !a;
    a = a || { name: '', short: '', out_of: 100, weight: 0 };
    B.modal({
      title: isNew ? 'Add assessment type' : 'Edit assessment type',
      size: 'sm',
      html: `<div class="stack"><label class="f"><span>Name <em>*</em></span><input type="text" id="a_name" value="${esc(a.name)}" placeholder="e.g. Class Test 1"></label>
        <div class="grid3"><label class="f"><span>Short</span><input type="text" id="a_short" value="${esc(a.short)}" maxlength="8" placeholder="CT1"></label>
        <label class="f"><span>Out of</span><input type="number" id="a_out" value="${Number(a.out_of)}" min="1"></label>
        <label class="f"><span>Weight %</span><input type="number" id="a_w" value="${Number(a.weight)}" min="0" max="100"></label></div></div>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        {
          label: 'Save',
          cls: 'gold',
          close: false,
          onClick: async (m) => {
            const body = { name: $('#a_name', m.el).value, short: $('#a_short', m.el).value, out_of: $('#a_out', m.el).value, weight: $('#a_w', m.el).value };
            if (!body.name.trim()) throw new Error('Name is required.');
            await B.api(isNew ? '/assessments' : '/assessments/' + a.id, { method: isNew ? 'POST' : 'PUT', body });
            S.invalidate('assessments');
            m.close();
            S.render('settings');
          },
        },
      ],
    });
  };

  /* =============================================================== help */
  S.views.billing = async (c) => {
    const d = await B.api('/subscription');
    const sub = d.subscription, pr = d.pricing;
    B.school.subscription = sub;
    S.banner();
    const label = { active: 'Active', trial: 'Free trial', expired: 'Expired' }[sub.state];
    const cls = { active: 'green', trial: 'gold', expired: 'red' }[sub.state];
    const stLabel = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
    const stCls = { pending: 'gold', approved: 'green', rejected: 'red' };
    c.innerHTML = `
      <div class="card" style="margin-bottom:16px">
        <div class="row"><div class="grow"><div class="small muted">Subscription status</div>
          <div style="font-size:26px;font-weight:800">${label} <span class="pill ${cls}" style="vertical-align:middle">${sub.state === 'expired' ? 'Locked' : sub.days_left + ' days left'}</span></div>
          <div class="small muted">${sub.state === 'active' ? 'Valid until ' + B.fmtDate(sub.until) : sub.state === 'trial' ? 'Trial ends ' + B.fmtDate(sub.until) : 'Your data is safe. Renew to open it again.'}</div></div>
          <div style="text-align:right"><div class="small muted">Price for ${Math.round(pr.duration_days / 365) === 1 ? '1 year' : pr.duration_days + ' days'}</div><div style="font-size:26px;font-weight:800">${B.money(pr.price, pr.currency)}</div></div></div>
      </div>
      <div class="grid2" style="align-items:start">
        <div class="card"><h3>Pay by Mobile Money</h3>
          <ol class="small" style="padding-left:20px;margin:0 0 12px;display:grid;gap:6px">
            <li>Send <b>${B.money(pr.price, pr.currency)}</b> to one of these numbers:</li></ol>
          ${pr.pay_numbers.map((n) => `<div class="paynum"><div><b class="mono">${esc(n.number)}</b><div class="small muted">${esc(n.name)} · ${esc(n.network)}</div></div><button class="btn ghost sm" data-cp="${esc(n.number.replace(/\s/g, ''))}">Copy</button></div>`).join('')}
          <p class="small muted">${esc(pr.instructions)}</p>
          <div class="stack">
            <label class="f"><span>Network you used</span><select id="pn"><option>MTN Mobile Money</option><option>Airtel Money</option></select></label>
            <label class="f"><span>Phone number you paid from</span><input type="tel" id="pp" placeholder="07XXXXXXXX"></label>
            <label class="f"><span>Transaction ID (from the SMS)</span><input type="text" id="pr" placeholder="e.g. 12345678901" autocapitalize="characters"></label>
            <div id="perr"></div>
            <button class="btn gold" id="psend">I have paid — submit</button>
          </div>
          ${pr.gateway ? `<div style="border-top:1px solid var(--line);margin-top:16px;padding-top:16px"><button class="btn ghost" id="pgw">Pay online (card or mobile money)</button></div>` : ''}
        </div>
        <div class="card"><h3>Payment history</h3>
          ${d.payments.length ? `<div class="table-wrap"><table class="t"><tr><th>Date</th><th>Amount</th><th>Reference</th><th>Status</th></tr>${d.payments.map((p) => `<tr><td class="small nowrap">${B.fmtDate(p.created_at)}</td><td>${B.money(p.amount, p.currency)}</td><td class="mono small">${esc(p.reference || '—')}</td><td><span class="pill ${stCls[p.status]}">${stLabel[p.status]}</span>${p.note && p.status === 'rejected' ? `<div class="small muted">${esc(p.note)}</div>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty muted">No payments yet.</div>'}
          <p class="small muted" style="margin-bottom:0">Problem with a payment? Call ${B.support.name}: ${B.support.phones.map((p) => p.show).join(' / ')}.</p>
        </div>
      </div>`;
    $$('[data-cp]', c).forEach((b) => (b.onclick = () => B.copy(b.dataset.cp)));
    $('#psend').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      $('#perr').innerHTML = '';
      try {
        await B.api('/subscription/manual', { method: 'POST', body: { network: $('#pn').value, phone: $('#pp').value, reference: $('#pr').value } });
        B.toast('Submitted. We will confirm your payment shortly.', 'ok');
        S.views.billing(c);
      } catch (ex) {
        $('#perr').innerHTML = `<div class="alert err">${esc(ex.message)}</div>`;
        btn.disabled = false;
      }
    };
    const gw = $('#pgw');
    if (gw) gw.onclick = async () => {
      gw.disabled = true;
      try {
        const r = await B.api('/subscription/gateway/start', { method: 'POST' });
        location.href = r.link;
      } catch (ex) { B.toast(ex.message, 'err'); gw.disabled = false; }
    };
  };

  S.views.help = (c) => {
    c.innerHTML = `
      <div class="helpband" style="margin-bottom:18px"><div><h2>We are here to help</h2><p>Forgot your school code, stuck on a report card, or need your school set up? Contact <b>${B.support.name}</b>.</p></div><div class="contact">${B.contactHtml()}</div></div>
      <div class="grid2" style="align-items:start">
        <div class="card"><h3>Quick guide</h3><ol style="padding-left:20px;margin:0;display:grid;gap:8px">
          <li><b>Classes &amp; subjects:</b> your levels were loaded at sign-up. Add streams or extra subjects any time.</li>
          <li><b>Students:</b> add one by one (with photo) or paste a list with Bulk add.</li>
          <li><b>Marks:</b> choose the class, subject and assessment (BOT, Mid Term, End of Term…), type marks and save.</li>
          <li><b>Report cards:</b> choose class, term and year. Open a card, click any text to edit it, then print or download.</li>
          <li><b>Settings:</b> set the term dates, fees, grading scales, badge and signature.</li></ol></div>
        <div class="card"><h3>How grading works</h3><div class="stack small">
          <div><b>Nursery:</b> A–E descriptors (Excellent to Needs Support).</div>
          <div><b>Primary:</b> D1–F9. Aggregate = best 4 core subjects (English, Maths, Science, SST). Division I = 4–12, II = 13–23, III = 24–29, IV = 30–34, U = 35–36.</div>
          <div><b>O-Level (new curriculum):</b> A–E competency levels — Exceptional, Outstanding, Satisfactory, Basic, Elementary.</div>
          <div><b>O-Level (traditional UCE):</b> D1–F9 with aggregate of the best 8 subjects.</div>
          <div><b>A-Level:</b> principal subjects A=6, B=5, C=4, D=3, E=2, O=1, F=0 points; subsidiary subjects score 1 point for a pass.</div>
          <div class="muted">You can adjust the mark ranges in Settings → Grading scales to match your school.</div></div></div>
      </div>
      <p class="center muted small" style="margin-top:24px">BUSAGWA REPORT CARD GENERATOR <span class="ver">${B.version}</span></p>`;
  };
})();
