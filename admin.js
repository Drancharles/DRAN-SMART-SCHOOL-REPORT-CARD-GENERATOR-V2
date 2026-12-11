/* BUSAGWA REPORT CARD GENERATOR V1.190 - administrator dashboard */
(function () {
  'use strict';
  const B = window.B;
  const { $, $$, esc } = B;
  const A = (B.A = { tab: 'overview', q: '' });

  B.pages.adminLogin = () => {
    $('#app').innerHTML = `
    <div class="authwrap">
      <div class="authside">
        <a class="brand" href="#/"><span class="logo">${B.logoSvg(26)}</span><span><b>BUSAGWA</b><small>Administrator</small></span></a>
        <div><h2>Administrator access</h2><p>Manage registered schools, review login activity and block abuse.</p></div>
        <div class="small" style="opacity:.6">${B.version}</div>
      </div>
      <div class="authmain">
        <a href="#/" class="small muted" style="margin-bottom:10px">← Back to home</a>
        <h2>Admin login</h2>
        <form id="aForm" class="stack">
          <label class="f"><span>Username</span><input type="text" id="a_user" autocomplete="username" autocapitalize="off"></label>
          <label class="f"><span>Password</span><input type="password" id="a_pass" autocomplete="current-password"></label>
          <div id="aErr"></div>
          <button class="btn gold lg" id="aBtn" type="submit">Log in</button>
        </form>
      </div>
    </div>`;
    $('#a_user').focus();
    $('#aForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#aBtn');
      btn.disabled = true;
      $('#aErr').innerHTML = '';
      try {
        const r = await B.api('/admin/login', { method: 'POST', body: { username: $('#a_user').value, password: $('#a_pass').value } });
        B.adminToken = r.token;
        sessionStorage.setItem('busagwa_admin', r.token);
        B.adminName = r.username;
        location.hash = '#/admin/dash';
      } catch (ex) {
        $('#aErr').innerHTML = `<div class="alert err">${esc(ex.message)}</div>`;
        btn.disabled = false;
      }
    };
  };

  const TABS = [['overview', 'Overview'], ['schools', 'Schools'], ['payments', 'Payments'], ['pricing', 'Pricing'], ['activity', 'Login activity'], ['blocked', 'Blocked IPs'], ['account', 'Account']];

  B.pages.adminDash = async (tab) => {
    if (!B.adminToken) return (location.hash = '#/admin');
    A.tab = TABS.some((t) => t[0] === tab) ? tab : 'overview';
    $('#app').innerHTML = `
      <div class="adminbar">
        <a class="brand" href="#/admin/dash"><span class="logo">${B.logoSvg(24)}</span><span><b>BUSAGWA</b><small>Admin · ${B.version}</small></span></a>
        <div class="admintabs">${TABS.map((t) => `<a class="nav ${t[0] === A.tab ? 'on' : ''}" href="#/admin/dash/${t[0]}">${t[1]}</a>`).join('')}</div>
        <button class="btn ghost sm" id="aOut" style="color:#fff;border-color:rgba(255,255,255,.3)">Log out</button>
      </div>
      <div class="adminmain" id="amain"><div class="empty muted">Loading…</div></div>`;
    $('#aOut').onclick = () => B.adminLogout();
    try {
      await A[A.tab]($('#amain'));
    } catch (e) {
      if (B.adminToken) $('#amain').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    }
  };

  /* ------------------------------------------------------------ overview */
  A.overview = async (el) => {
    const d = await B.api('/admin/stats', { admin: true });
    const t = d.totals;
    el.innerHTML = `
      <div class="stats">
        <div class="stat"><div class="n">${t.schools}</div><div class="l">Registered schools</div></div>
        <div class="stat"><div class="n">${t.students}</div><div class="l">Students in total</div></div>
        <div class="stat"><div class="n">${t.marks}</div><div class="l">Marks recorded</div></div>
        <div class="stat dark"><div class="n">${t.new7}</div><div class="l">New schools (7 days)</div></div>
      </div>
      <div class="stats">
        <div class="stat"><div class="n">${t.subscribers}</div><div class="l">Paid subscribers</div></div>
        <div class="stat"><div class="n" style="color:${t.pending_payments ? 'var(--red)' : 'inherit'}">${t.pending_payments}</div><div class="l">Payments to approve</div></div>
        <div class="stat"><div class="n" style="font-size:22px">${Number(t.revenue).toLocaleString('en-US')}</div><div class="l">Revenue received (UGX)</div></div>
        <div class="stat"><div class="n">${t.expiring}</div><div class="l">Ending in 30 days</div></div>
      </div>
      <div class="stats">
        <div class="stat"><div class="n">${t.logins24}</div><div class="l">School logins (24h)</div></div>
        <div class="stat"><div class="n" style="color:${t.fails24 ? 'var(--red)' : 'inherit'}">${t.fails24}</div><div class="l">Failed attempts (24h)</div></div>
        <div class="stat"><div class="n">${t.blocked}</div><div class="l">Blocked schools</div></div>
        <div class="stat"><div class="n">${t.blocked_ips}</div><div class="l">Blocked IP addresses</div></div>
      </div>
      <div class="grid2" style="align-items:start">
        <div class="card"><div class="card-head"><h3>Newest schools</h3><span class="grow"></span><a class="btn ghost sm" href="#/admin/dash/schools">All schools</a></div>
          ${d.recent.length ? `<div class="table-wrap"><table class="t"><tr><th>School</th><th>Code</th><th>Registered</th></tr>${d.recent.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc(s.district || '')}</div></td><td class="mono">${esc(s.code)}${s.blocked ? ' <span class="pill red">blocked</span>' : ''}</td><td class="small">${B.fmtDate(s.created_at)}</td></tr>`).join('')}</table></div>` : '<div class="empty muted">No schools yet.</div>'}
        </div>
        <div class="card"><div class="card-head"><h3>Recent failed attempts</h3><span class="grow"></span><a class="btn ghost sm" href="#/admin/dash/activity">All activity</a></div>
          ${d.fails.length ? `<div class="table-wrap"><table class="t"><tr><th>Type</th><th>Tried</th><th>IP</th><th>When</th></tr>${d.fails.map((f) => `<tr><td><span class="pill ${f.kind === 'admin' ? 'red' : ''}">${esc(f.kind)}</span></td><td class="mono small">${esc(f.identifier)}</td><td class="mono small">${esc(f.ip)}</td><td class="small">${B.fmtDateTime(f.created_at)}</td></tr>`).join('')}</table></div>` : '<div class="empty muted">No failed attempts </div>'}
          ${d.topIps.length ? `<h4 style="margin-top:16px">Most failures (24h)</h4>${d.topIps.map((i) => `<div class="row" style="padding:6px 0;border-bottom:1px solid #eee8d6"><span class="mono grow">${esc(i.ip)}</span><span class="pill red">${i.fails} fails</span><button class="btn red sm" data-bip="${esc(i.ip)}">Block</button></div>`).join('')}` : ''}
        </div>
      </div>`;
    $$('[data-bip]', el).forEach((b) => (b.onclick = () => A.blockIp(b.dataset.bip, () => A.overview(el))));
  };

  /* ------------------------------------------------------------- schools */
  A.schools = async (el) => {
    el.innerHTML = `<div class="filters"><label class="f grow"><span>Search schools</span><input type="text" id="aq" placeholder="Name, code, email, district, phone" value="${esc(A.q)}"></label></div><div id="alist"></div>`;
    const load = async () => {
      const box = $('#alist');
      const r = await B.api('/admin/schools?q=' + encodeURIComponent(A.q), { admin: true });
      const list = r.schools;
      if (!list.length) return (box.innerHTML = '<div class="card empty"><p>No schools found.</p></div>');
      box.innerHTML = `<div class="small muted" style="margin-bottom:8px">${list.length} school${list.length === 1 ? '' : 's'}</div>
        <div class="table-wrap"><table class="t"><tr><th>School</th><th>Code</th><th>Contact</th><th>Levels</th><th>Students</th><th>Logins</th><th>Failed</th><th>Registered</th><th>Plan</th><th>Status</th><th></th></tr>
        ${list.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc(s.district || s.address || '')}</div></td>
          <td class="mono nowrap">${esc(s.code)}</td>
          <td class="small">${esc(s.phone)}<br>${esc(s.email)}</td>
          <td class="small">${(s.levels || []).map((l) => esc(B.LEVEL_LABEL[l] || l)).join(', ')}</td>
          <td>${s.students}</td><td>${s.login_count}</td><td>${s.failed_attempts ? `<span class="pill red">${s.failed_attempts}</span>` : 0}</td>
          <td class="small nowrap">${B.fmtDate(s.created_at)}</td>
          <td class="small nowrap">${A.planCell(s)}</td>
          <td>${s.blocked ? '<span class="pill red">Blocked</span>' : '<span class="pill green">Active</span>'}</td>
          <td class="nowrap right"><button class="btn ghost sm" data-view="${s.id}">Details</button>
            <button class="btn ${s.blocked ? 'green' : 'red'} sm" data-blk="${s.id}" data-b="${s.blocked ? 1 : 0}">${s.blocked ? 'Unblock' : 'Block'}</button></td></tr>`).join('')}
        </table></div>`;
      $$('[data-view]', box).forEach((b) => (b.onclick = () => A.schoolDetail(+b.dataset.view, load)));
      $$('[data-blk]', box).forEach((b) => (b.onclick = () => A.toggleBlock(+b.dataset.blk, b.dataset.b === '1', load)));
    };
    let t;
    $('#aq').oninput = (e) => { A.q = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
    await load();
  };

  A.plan = (s) => {
    const now = Date.now(), p = s.paid_until && new Date(s.paid_until).getTime(), t = s.trial_until && new Date(s.trial_until).getTime();
    if (p && p > now) return { k: 'Paid', cls: 'green', until: s.paid_until };
    if (!p && t && t > now) return { k: 'Trial', cls: 'gold', until: s.trial_until };
    return { k: 'Expired', cls: 'red', until: s.paid_until || s.trial_until };
  };
  A.planCell = (s) => { const p = A.plan(s); return `<span class="pill ${p.cls}">${p.k}</span><div class="small muted">${p.until ? B.fmtDate(p.until) : ''}</div>`; };

  A.toggleBlock = async (id, isBlocked, done) => {
    if (isBlocked) {
      await B.api(`/admin/schools/${id}/block`, { method: 'POST', admin: true, body: { blocked: false } });
      B.toast('School unblocked', 'ok');
      return done && done();
    }
    B.modal({
      title: 'Block this school?',
      size: 'sm',
      html: `<p style="margin-top:0">The school will not be able to log in until you unblock it.</p><label class="f"><span>Reason (optional)</span><input type="text" id="br" placeholder="e.g. Too many login attempts"></label>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        { label: 'Block school', cls: 'red', onClick: async (m) => { await B.api(`/admin/schools/${id}/block`, { method: 'POST', admin: true, body: { blocked: true, reason: $('#br', m.el).value } }); B.toast('School blocked', 'ok'); done && done(); } },
      ],
    });
  };

  A.schoolDetail = async (id, done) => {
    const d = await B.api('/admin/schools/' + id, { admin: true });
    const s = d.school;
    B.modal({
      title: esc(s.name),
      size: 'lg',
      html: `<div class="row" style="margin-bottom:12px">${s.badge ? `<img src="${esc(s.badge)}" alt="" style="width:64px;height:64px;object-fit:contain;border:1px solid var(--line);border-radius:12px;padding:4px">` : ''}
          <div class="grow"><div class="mono" style="font-size:22px;font-weight:800;letter-spacing:.1em">${esc(s.code)}</div>${s.blocked ? `<span class="pill red">Blocked</span> <span class="small muted">${esc(s.block_reason)}</span>` : '<span class="pill green">Active</span>'}</div>
          <button class="btn ghost sm" id="cpcode">Copy code</button></div>
        <div class="stats" style="grid-template-columns:repeat(4,1fr)">
          <div class="stat"><div class="n">${d.counts.students}</div><div class="l">Students</div></div>
          <div class="stat"><div class="n">${d.counts.classes}</div><div class="l">Classes</div></div>
          <div class="stat"><div class="n">${d.counts.subjects}</div><div class="l">Subjects</div></div>
          <div class="stat"><div class="n">${d.counts.marks}</div><div class="l">Marks</div></div></div>
        <div class="alert info" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="grow"><b>Subscription:</b> ${A.planCell({ paid_until: s.subscription.paid_until, trial_until: s.subscription.state === 'trial' ? s.subscription.until : null })}</span>
          <button class="btn gold sm" id="grant">Grant 1 year</button><button class="btn gold sm" id="free">Free for ever</button><button class="btn ghost sm" id="revoke">Revoke</button></div>
        <dl class="kv">
          <dt>Motto</dt><dd>${esc(s.motto || '—')}</dd><dt>Head teacher</dt><dd>${esc(s.headteacher || '—')}</dd>
          <dt>Email</dt><dd>${esc(s.email || '—')}</dd><dt>Phone</dt><dd>${esc(s.phone || '—')} ${esc(s.phone2 || '')}</dd>
          <dt>Address</dt><dd>${esc([s.po_box, s.address, s.district].filter(Boolean).join(', ') || '—')}</dd><dt>Website</dt><dd>${esc(s.website || '—')}</dd>
          <dt>Levels</dt><dd>${(s.levels || []).map((l) => esc(B.LEVEL_LABEL[l] || l)).join(', ')}</dd>
          <dt>Registered</dt><dd>${B.fmtDateTime(s.created_at)} from ${esc(s.reg_ip || '—')}</dd>
          <dt>Logins</dt><dd>${s.login_count} · last ${B.fmtDateTime(s.last_login)} from ${esc(s.last_ip || '—')}</dd></dl>
        ${d.perClass.length ? `<h4 style="margin-top:16px">Students per class</h4><div class="legend">${d.perClass.map((c) => `<span>${esc(c.name)}: ${c.students}</span>`).join('')}</div>` : ''}
        <h4 style="margin-top:16px">Recent login attempts</h4>
        ${d.attempts.length ? `<div class="table-wrap"><table class="t"><tr><th>When</th><th>Result</th><th>IP</th></tr>${d.attempts.map((a) => `<tr><td class="small">${B.fmtDateTime(a.created_at)}</td><td>${a.success ? '<span class="pill green">OK</span>' : '<span class="pill red">Failed</span>'}</td><td class="mono small">${esc(a.ip)}</td></tr>`).join('')}</table></div>` : '<div class="muted small">None yet.</div>'}`,
      buttons: [
        { label: 'Delete school', cls: 'ghost', close: false, onClick: async (m) => {
            if (!(await B.confirm(`Permanently delete <b>${esc(s.name)}</b> with ALL its students and marks? This cannot be undone.`, 'Delete forever'))) return;
            await B.api('/admin/schools/' + id, { method: 'DELETE', admin: true });
            B.toast('School deleted', 'ok'); m.close(); done && done();
        } },
        { label: 'Issue new code', cls: 'ghost', close: false, onClick: async (m) => {
            if (!(await B.confirm('Create a new login code? The old code will stop working immediately.', 'Issue new code', 'gold'))) return;
            const r = await B.api(`/admin/schools/${id}/reset-code`, { method: 'POST', admin: true });
            B.toast('New code: ' + r.code, 'ok'); m.close(); done && done(); A.schoolDetail(id, done);
        } },
        { label: s.blocked ? 'Unblock' : 'Block', cls: s.blocked ? 'green' : 'red', close: false, onClick: async (m) => { m.close(); A.toggleBlock(id, s.blocked, done); } },
        { label: 'Close', cls: 'ghost' },
      ],
      onOpen: (m) => {
        $('#cpcode', m.el).onclick = () => B.copy(s.code);
        $('#grant', m.el).onclick = async () => {
          if (!(await B.confirm('Give this school 1 more year of access without payment?', 'Grant 1 year', 'gold'))) return;
          await B.api(`/admin/schools/${id}/subscription`, { method: 'POST', admin: true, body: { action: 'grant', days: 365 } });
          B.toast('1 year granted', 'ok'); m.close(); done && done(); A.schoolDetail(id, done);
        };
        $('#free', m.el).onclick = async () => {
          if (!(await B.confirm('Give this school free access for 100 years (no payment needed)?', 'Free for ever', 'gold'))) return;
          await B.api(`/admin/schools/${id}/subscription`, { method: 'POST', admin: true, body: { action: 'grant', days: 36500, note: 'Free access (admin)' } });
          B.toast('Free access given', 'ok'); m.close(); done && done(); A.schoolDetail(id, done);
        };
        $('#revoke', m.el).onclick = async () => {
          if (!(await B.confirm('Remove this school\'s access? Their data is kept.', 'Revoke access'))) return;
          await B.api(`/admin/schools/${id}/subscription`, { method: 'POST', admin: true, body: { action: 'revoke' } });
          B.toast('Access revoked', 'ok'); m.close(); done && done(); A.schoolDetail(id, done);
        };
      },
    });
  };

  /* ------------------------------------------------------------ payments */
  A.payments = async (el) => {
    const f = A.pf || 'pending';
    el.innerHTML = `<div class="tabs">${[['pending', 'Waiting for approval'], ['all', 'All payments']].map((x) => `<button class="tab ${f === x[0] ? 'on' : ''}" data-f="${x[0]}">${x[1]}</button>`).join('')}</div><div id="plist"></div>`;
    $$('[data-f]', el).forEach((b) => (b.onclick = () => { A.pf = b.dataset.f; A.payments(el); }));
    const r = await B.api('/admin/payments?filter=' + f, { admin: true });
    const cls = { pending: 'gold', approved: 'green', rejected: 'red' };
    $('#plist').innerHTML = r.payments.length
      ? `<div class="table-wrap"><table class="t"><tr><th>Date</th><th>School</th><th>Amount</th><th>Method</th><th>Paid from</th><th>Transaction ID</th><th>Status</th><th></th></tr>
        ${r.payments.map((p) => `<tr><td class="small nowrap">${B.fmtDateTime(p.created_at)}</td><td><b>${esc(p.school_name)}</b><div class="small muted mono">${esc(p.school_code)}</div></td>
          <td class="nowrap">${B.money(p.amount, p.currency)}</td><td class="small">${esc(p.method === 'manual' ? p.network || 'Mobile Money' : p.method)}</td>
          <td class="mono small">${esc(p.phone || '—')}</td><td class="mono small">${esc(p.reference || '—')}</td>
          <td><span class="pill ${cls[p.status]}">${esc(p.status)}</span>${p.note ? `<div class="small muted">${esc(p.note)}</div>` : ''}</td>
          <td class="nowrap right">${p.status === 'pending' ? `<button class="btn green sm" data-ok="${p.id}">Approve</button> <button class="btn red sm" data-no="${p.id}">Reject</button>` : ''}</td></tr>`).join('')}</table></div>`
      : '<div class="card empty"><p>No payments here.</p></div>';
    $$('[data-ok]', el).forEach((b) => (b.onclick = async () => {
      if (!(await B.confirm('Approve this payment and give the school 1 year? Check that the money reached your phone first.', 'Approve', 'green'))) return;
      try { await B.api(`/admin/payments/${b.dataset.ok}/approve`, { method: 'POST', admin: true }); B.toast('Approved. School activated.', 'ok'); } catch (e) { B.toast(e.message, 'err'); }
      A.payments(el);
    }));
    $$('[data-no]', el).forEach((b) => (b.onclick = () => B.modal({
      title: 'Reject payment', size: 'sm',
      html: '<label class="f"><span>Reason (the school will see this)</span><input type="text" id="rn" placeholder="e.g. Transaction ID not found"></label>',
      buttons: [{ label: 'Cancel', cls: 'ghost' }, { label: 'Reject', cls: 'red', onClick: async (m) => { await B.api(`/admin/payments/${b.dataset.no}/reject`, { method: 'POST', admin: true, body: { note: $('#rn', m.el).value } }); A.payments(el); } }],
    })));
  };

  A.pricing = async (el) => {
    const r = await B.api('/admin/settings', { admin: true });
    const c = r.settings;
    el.innerHTML = `<div class="card" style="max-width:640px"><h3>Subscription settings</h3><div class="stack">
      <label class="f"><span>Price per year (${esc(c.currency)})</span><input type="number" id="s_price" value="${c.price}"></label>
      <label class="f"><span>Free trial days for new schools (0 = none)</span><input type="number" id="s_trial" value="${c.trial_days}"></label>
      <h4 style="margin:6px 0 0">Numbers schools pay to</h4>
      <div id="s_nums" class="stack"></div>
      <div><button class="btn ghost sm" id="s_add">Add number</button></div>
      <label class="f"><span>Instructions shown to schools</span><textarea id="s_ins" rows="3">${esc(c.instructions)}</textarea></label>
      <div class="alert info">Online card/mobile-money payment: <b>${r.gateway ? 'ON' : 'OFF'}</b>. ${r.gateway ? '' : 'It turns on when FLW_SECRET_KEY is added in Render.'}</div>
      <div id="s_err"></div><div><button class="btn gold" id="s_save">Save settings</button></div></div></div>`;
    const nums = (c.pay_numbers || []).map((n) => ({ ...n }));
    const paint = () => {
      $('#s_nums').innerHTML = nums.map((n, i) => `<div class="row" style="gap:8px;flex-wrap:wrap"><input type="text" data-i="${i}" data-k="number" value="${esc(n.number)}" placeholder="Number" style="flex:1;min-width:130px"><input type="text" data-i="${i}" data-k="name" value="${esc(n.name)}" placeholder="Name" style="flex:1;min-width:120px"><input type="text" data-i="${i}" data-k="network" value="${esc(n.network)}" placeholder="Network" style="flex:1;min-width:120px"><button class="btn red sm" data-rm="${i}">Remove</button></div>`).join('');
      $$('#s_nums input').forEach((x) => (x.oninput = () => (nums[+x.dataset.i][x.dataset.k] = x.value)));
      $$('[data-rm]', el).forEach((b) => (b.onclick = () => { nums.splice(+b.dataset.rm, 1); paint(); }));
    };
    paint();
    $('#s_add').onclick = () => { nums.push({ number: '', name: 'DRAN CHARLES', network: 'Mobile Money (MTN / Airtel)' }); paint(); };
    $('#s_save').onclick = async () => {
      try {
        await B.api('/admin/settings', { method: 'PUT', admin: true, body: { price: $('#s_price').value, trial_days: $('#s_trial').value, pay_numbers: nums, instructions: $('#s_ins').value } });
        B.meta = null; B.toast('Settings saved', 'ok'); $('#s_err').innerHTML = '';
      } catch (e) { $('#s_err').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
    };
  };

  /* ------------------------------------------------------------ activity */
  A.activity = async (el) => {
    const f = A.filter || 'all';
    el.innerHTML = `<div class="tabs">${[['all', 'All'], ['failed', 'Failed only'], ['success', 'Successful']].map((x) => `<button class="tab ${f === x[0] ? 'on' : ''}" data-f="${x[0]}">${x[1]}</button>`).join('')}</div><div id="alog"></div>`;
    $$('[data-f]', el).forEach((b) => (b.onclick = () => { A.filter = b.dataset.f; A.activity(el); }));
    const r = await B.api('/admin/attempts?filter=' + f, { admin: true });
    $('#alog').innerHTML = r.attempts.length
      ? `<div class="table-wrap"><table class="t"><tr><th>When</th><th>Type</th><th>Code / user tried</th><th>School</th><th>IP</th><th>Result</th><th></th></tr>
        ${r.attempts.map((a) => `<tr><td class="small nowrap">${B.fmtDateTime(a.created_at)}</td><td><span class="pill ${a.kind === 'admin' ? 'gold' : ''}">${esc(a.kind)}</span></td><td class="mono small">${esc(a.identifier)}</td><td>${esc(a.school_name || '—')}</td><td class="mono small">${esc(a.ip)}</td>
          <td>${a.success ? '<span class="pill green">OK</span>' : '<span class="pill red">Failed</span>'}</td>
          <td class="right">${a.ip_blocked ? '<span class="pill red">IP blocked</span>' : `<button class="btn red sm" data-bip="${esc(a.ip)}">Block IP</button>`}</td></tr>`).join('')}</table></div>`
      : '<div class="card empty"><p>No activity yet.</p></div>';
    $$('[data-bip]', el).forEach((b) => (b.onclick = () => A.blockIp(b.dataset.bip, () => A.activity(el))));
  };

  A.blockIp = (ip, done) => {
    B.modal({
      title: 'Block IP address',
      size: 'sm',
      html: `<p style="margin-top:0">Block <b class="mono">${esc(ip)}</b> from logging in or registering?</p><label class="f"><span>Reason</span><input type="text" id="ipr" value="Too many failed login attempts"></label>`,
      buttons: [
        { label: 'Cancel', cls: 'ghost' },
        { label: 'Block IP', cls: 'red', onClick: async (m) => { await B.api('/admin/block-ip', { method: 'POST', admin: true, body: { ip, reason: $('#ipr', m.el).value } }); B.toast('IP blocked', 'ok'); done && done(); } },
      ],
    });
  };

  A.blocked = async (el) => {
    const r = await B.api('/admin/blocked-ips', { admin: true });
    el.innerHTML = `<div class="card" style="margin-bottom:16px"><div class="row"><label class="f grow"><span>Block an IP address manually</span><input type="text" id="nip" placeholder="e.g. 41.210.12.34"></label><button class="btn red" id="nipb" style="align-self:end">Block</button></div>
      <p class="small muted" style="margin:8px 0 0">An IP is also blocked automatically after 60 failed login attempts in 24 hours. Too many wrong codes (8 for schools, 5 for admin) pauses logins from that IP for 15 minutes.</p></div>
      ${r.ips.length ? `<div class="table-wrap"><table class="t"><tr><th>IP address</th><th>Reason</th><th>Blocked on</th><th></th></tr>${r.ips.map((i) => `<tr><td class="mono">${esc(i.ip)}</td><td>${esc(i.reason)}</td><td class="small">${B.fmtDateTime(i.created_at)}</td><td class="right"><button class="btn green sm" data-un="${esc(i.ip)}">Unblock</button></td></tr>`).join('')}</table></div>` : '<div class="card empty"><p>No blocked IP addresses.</p></div>'}`;
    $('#nipb').onclick = async () => {
      const ip = $('#nip').value.trim();
      if (!ip) return;
      try { await B.api('/admin/block-ip', { method: 'POST', admin: true, body: { ip } }); B.toast('IP blocked', 'ok'); A.blocked(el); } catch (e) { B.toast(e.message, 'err'); }
    };
    $$('[data-un]', el).forEach((b) => (b.onclick = async () => { await B.api('/admin/block-ip/' + encodeURIComponent(b.dataset.un), { method: 'DELETE', admin: true }); B.toast('IP unblocked', 'ok'); A.blocked(el); }));
  };

  A.account = async (el) => {
    el.innerHTML = `<div class="card" style="max-width:460px"><h3>Change admin password</h3><div class="stack">
      <label class="f"><span>Current password</span><input type="password" id="pw0" autocomplete="current-password"></label>
      <label class="f"><span>New password (min 6 characters)</span><input type="password" id="pw1" autocomplete="new-password"></label>
      <label class="f"><span>Repeat new password</span><input type="password" id="pw2" autocomplete="new-password"></label>
      <div><button class="btn gold" id="pws">Update password</button></div></div></div>`;
    $('#pws').onclick = async () => {
      if ($('#pw1').value !== $('#pw2').value) return B.toast('The new passwords do not match.', 'err');
      try {
        await B.api('/admin/password', { method: 'POST', admin: true, body: { current: $('#pw0').value, next: $('#pw1').value } });
        B.toast('Password updated', 'ok');
        ['pw0', 'pw1', 'pw2'].forEach((i) => ($('#' + i).value = ''));
      } catch (e) { B.toast(e.message, 'err'); }
    };
  };
})();
