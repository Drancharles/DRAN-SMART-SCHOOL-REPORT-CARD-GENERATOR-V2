/* BUSAGWA REPORT CARD GENERATOR V1.190 - router */
(function () {
  'use strict';
  const B = window.B;

  // return from the online payment page
  const payReturn = async () => {
    const q = new URLSearchParams(location.search);
    history.replaceState(null, '', '/#/app/billing');
    if (B.token && q.get('tx_ref')) {
      try {
        const r = await B.api('/subscription/gateway/verify', { method: 'POST', body: { tx_ref: q.get('tx_ref'), transaction_id: q.get('transaction_id'), status: q.get('status') } });
        B.toast(r.result === 'approved' ? 'Payment received. Your subscription is active.' : 'Payment was not completed.', r.result === 'approved' ? 'ok' : 'err');
      } catch (e) { B.toast(e.message, 'err'); }
    }
  };

  const route = async () => {
    if (location.pathname === '/pay-return') await payReturn();
    const rv = document.getElementById('rv');
    if (rv) rv.remove();
    document.body.style.overflow = '';
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
    const h = (location.hash || '#/').replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    const head = parts[0] || '';

    if (head === 'app') {
      if (!B.token) return (location.hash = '#/login');
      if (!document.getElementById('content')) B.school = B.school || null;
      return B.S.render(parts[1] || 'dashboard');
    }
    // leaving the school area: drop the shell so it is rebuilt next time
    if (head === 'admin') {
      if (parts[1] === 'dash') return B.pages.adminDash(parts[2]);
      if (B.adminToken) return (location.hash = '#/admin/dash');
      return B.pages.adminLogin();
    }
    if (head === 'login') return B.token ? (location.hash = '#/app/dashboard') : B.pages.login();
    if (head === 'register') return B.pages.register();
    B.pages.landing();
    window.scrollTo(0, 0);
  };

  window.addEventListener('hashchange', route);
  window.addEventListener('DOMContentLoaded', () => {
    B.loadMeta().catch(() => {});
    route();
  });
  if (document.readyState !== 'loading') {
    B.loadMeta().catch(() => {});
    route();
  }
})();
