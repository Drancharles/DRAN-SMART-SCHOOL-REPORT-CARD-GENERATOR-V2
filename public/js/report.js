/* BUSAGWA REPORT CARD GENERATOR V1.190 - report cards: build, edit, print, PDF, image */
(function () {
  'use strict';
  const B = window.B;
  const S = B.S;
  const { $, $$, esc } = B;

  /* ---------------------------------------------------------- list view */
  S.views.reports = async (c) => {
    const classes = await S.load('classes');
    if (!classes.length) return S.needSetup(c, 'No classes yet', 'classes');
    const st = S.settings();
    const R = S.rep || (S.rep = { class_id: '', term: st.term, year: st.year });
    c.innerHTML = `
      <div class="card" style="margin-bottom:16px"><div class="grid4">
        <label class="f"><span>Class</span><select id="r_class">${B.classOptions(classes, R.class_id)}</select></label>
        <label class="f"><span>Term</span><select id="r_term">${B.termOptions(R.term)}</select></label>
        <label class="f"><span>Year</span><select id="r_year">${B.yearOptions(R.year)}</select></label>
        <div class="row" style="align-items:end"><button class="btn gold" id="r_go">Load report cards</button></div>
      </div></div><div id="rlist"></div>`;
    const load = async () => {
      R.class_id = $('#r_class').value;
      R.term = +$('#r_term').value;
      R.year = +$('#r_year').value;
      const box = $('#rlist');
      if (!R.class_id) return (box.innerHTML = '<div class="card empty"><div class="big">🧾</div><p>Choose a class to see its report cards.</p></div>');
      box.innerHTML = '<div class="empty muted">Calculating results…</div>';
      try {
        const d = await B.api(`/report?class_id=${R.class_id}&term=${R.term}&year=${R.year}`);
        S.repData = d;
        paint(d);
      } catch (e) {
        box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
      }
    };
    const paint = (d) => {
      const box = $('#rlist');
      const items = d.items;
      if (!items.length) return (box.innerHTML = `<div class="card empty"><div class="big">🧑‍🎓</div><p>This class has no students yet.</p><a class="btn gold" href="#/app/students">Add students</a></div>`);
      const withMarks = items.filter((i) => i.result.subjects_count > 0);
      const hasDiv = d.hasDivision;
      const isAL = d.scheme.key === 'ALEVEL';
      box.innerHTML = `
        <div class="row" style="margin-bottom:12px">
          <div class="grow"><b>${esc(d.class.name)}</b> · Term ${d.term} ${d.year} · ${withMarks.length}/${items.length} students have marks · Class average <b>${d.class_average}</b></div>
          <button class="btn ghost" id="allPrint" ${withMarks.length ? '' : 'disabled'}>🖨️ Print all</button>
          <button class="btn ghost" id="allPdf" ${withMarks.length ? '' : 'disabled'}>📄 PDF (all)</button>
        </div>
        ${withMarks.length < items.length ? `<div class="alert info" style="margin-bottom:12px">${items.length - withMarks.length} student(s) have no marks yet for this term. <a href="#/app/marks">Enter marks</a></div>` : ''}
        <div class="table-wrap"><table class="t"><tr><th>Pos</th><th>Student</th><th>Subjects</th><th>Total</th><th>Average</th><th>Grade</th>${hasDiv ? '<th>Agg</th><th>Div</th>' : ''}${isAL ? '<th>Points</th>' : ''}<th></th></tr>
        ${items.slice().sort((a, b) => (a.result.position || 9999) - (b.result.position || 9999) || a.student.name.localeCompare(b.student.name)).map((it) => {
          const r = it.result;
          return `<tr><td>${r.position || '—'}</td><td><b>${esc(it.student.name)}</b><div class="small muted mono">${esc(it.student.admission_no)}</div></td><td>${r.subjects_count}</td><td>${r.total}</td><td>${r.subjects_count ? r.average : '—'}</td><td><b>${esc(r.overall_grade || '—')}</b></td>${hasDiv ? `<td>${r.aggregate == null ? '—' : r.aggregate}</td><td>${r.division ? `<span class="pill gold">${esc(r.division)}</span>` : '—'}</td>` : ''}${isAL ? `<td>${r.points == null ? '—' : r.points}</td>` : ''}
            <td class="right nowrap"><button class="btn gold sm" data-open="${it.student.id}" ${r.subjects_count ? '' : 'disabled'}>Open / Edit</button></td></tr>`;
        }).join('')}</table></div>`;
      $$('[data-open]', box).forEach((b) => (b.onclick = () => B.openViewer(d, +b.dataset.open)));
      $('#allPrint').onclick = () => B.printCards(d, withMarks.map((i) => i.student.id));
      $('#allPdf').onclick = () => B.exportPdf(d, withMarks.map((i) => i.student.id), `${d.class.name}-Term${d.term}-${d.year}-reports.pdf`);
    };
    $('#r_go').onclick = load;
    ['r_class', 'r_term', 'r_year'].forEach((id) => ($('#' + id).onchange = load));
    if (R.class_id) load();
    else $('#rlist').innerHTML = '<div class="card empty"><div class="big">🧾</div><p>Choose a class to see its report cards.</p></div>';
  };

  /* --------------------------------------------------------- card html */
  const dash = (v) => (v == null || v === '' ? '' : v);
  const ageOf = (dob) => {
    if (!dob) return '';
    const d = new Date(dob);
    if (isNaN(d)) return '';
    return Math.floor((Date.now() - d) / 31557600000) + ' yrs';
  };
  const ordinal = (n) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };

  /**
   * Build the HTML for one report card. `opts` are viewer toggles:
   * { photo, watermark, bw, classAvg, teacher, key, accent }
   */
  B.cardHtml = (d, it, opts) => {
    const sc = d.school;
    const set = sc.settings;
    const st = it.student;
    const r = it.result;
    const meta = it.meta || {};
    const o = opts;
    const used = d.assessments.filter((a) => d.assessments_used.includes(a.id));
    const isAL = d.scheme.key === 'ALEVEL';
    const nursery = d.scheme.key === 'NURSERY';
    const termName = 'TERM ' + ['I', 'II', 'III'][d.term - 1];
    const title = (set.report_title || (nursery ? 'LEARNER PROGRESS REPORT' : 'END OF TERM REPORT')).toUpperCase();
    const v = (k, fallback) => (meta[k] != null && meta[k] !== '' ? meta[k] : fallback || '');
    const auto = it.auto;
    const rows = r.rows;

    const head = `<th class="l">${nursery ? 'Learning area' : 'Subject'}</th>${used.map((a) => `<th>${esc(a.short || a.name)}<br><span style="font-weight:500;opacity:.8">/${Number(a.out_of)}</span></th>`).join('')}<th>Final %</th><th>${isAL ? 'Grade' : 'Grade'}</th>${isAL ? '<th>Pts</th>' : ''}<th class="l">Remark</th>${o.classAvg ? '<th>Class avg</th>' : ''}${o.teacher ? '<th>Tr.</th>' : ''}`;
    const body = rows
      .map(
        (s) => `<tr><td class="l sub ed" contenteditable="true">${esc(s.name)}</td>${used.map((a) => `<td class="ed" contenteditable="true">${s.scores[a.id] ? s.scores[a.id].score : ''}</td>`).join('')}<td class="fin ed" contenteditable="true">${s.final}</td><td class="gr ed" contenteditable="true">${esc(s.grade)}</td>${isAL ? `<td class="ed" contenteditable="true">${s.points}</td>` : ''}<td class="l rm ed" contenteditable="true">${esc(s.remark)}</td>${o.classAvg ? `<td>${d.subject_stats[s.subject_id] ? d.subject_stats[s.subject_id].average : ''}</td>` : ''}${o.teacher ? `<td class="ed" contenteditable="true">${esc(s.teacher)}</td>` : ''}</tr>`
      )
      .join('');

    const sum = [];
    sum.push(['Total marks', r.total]);
    sum.push(['Average', r.average]);
    if (!nursery) sum.push(['Overall grade', r.overall_grade]);
    if (d.hasDivision && r.aggregate != null) {
      sum.push(['Aggregate', r.aggregate]);
      sum.push(['Division', r.division]);
    }
    if (isAL && r.points != null) sum.push(['Points', r.points]);
    sum.push(['Position', r.position ? `${ordinal(r.position)} / ${d.ranked_count}` : '—']);

    const keyHtml = d.scheme.ranges.map((g) => `<span><b>${esc(g.grade)}</b> ${g.from === g.to ? g.from : g.to + '-' + g.from}${g.remark ? ' ' + esc(g.remark) : ''}</span>`).join('');

    return `<div class="rc ${o.bw ? 'bw' : ''} ${o.photo ? '' : 'nophoto'}" style="--acc:${o.bw ? '#000' : o.accent};" data-sid="${st.id}">
      ${o.watermark && sc.badge ? `<div class="wm"><img src="${esc(sc.badge)}" alt=""></div>` : ''}
      <div class="rc-head">
        <div class="rc-badge">${sc.badge ? `<img src="${esc(sc.badge)}" alt="">` : ''}</div>
        <div class="rc-school">
          <h1 class="ed" contenteditable="true">${esc(sc.name)}</h1>
          ${sc.motto ? `<div class="mo ed" contenteditable="true">“${esc(sc.motto)}”</div>` : ''}
          <div class="ad ed" contenteditable="true">${[sc.po_box, sc.address, sc.district].filter(Boolean).map(esc).join(', ')}</div>
          <div class="ad ed" contenteditable="true">${[sc.phone && 'Tel: ' + sc.phone, sc.phone2, sc.email && 'Email: ' + sc.email, sc.website].filter(Boolean).map(esc).join(' | ')}</div>
        </div>
        <div class="rc-photo">${o.photo ? (st.photo ? `<img src="${esc(st.photo)}" alt="">` : 'PHOTO') : ''}</div>
      </div>
      <div class="rc-title"><span class="ed" contenteditable="true">${esc(title)}</span> — ${termName}, ${d.year}</div>
      <div class="rc-info">
        <div class="wide"><small>Name</small><b class="ed" contenteditable="true">${esc(st.name)}</b></div>
        <div><small>Admission No</small><b class="ed" contenteditable="true">${esc(st.admission_no)}</b></div>
        <div><small>Class</small><b class="ed" contenteditable="true">${esc(d.class.name)}</b></div>
        <div><small>Sex</small><b class="ed" contenteditable="true">${st.gender === 'F' ? 'Female' : st.gender === 'M' ? 'Male' : ''}</b></div>
        <div><small>Age</small><b class="ed" contenteditable="true">${esc(ageOf(st.dob))}</b></div>
        <div><small>House</small><b class="ed" contenteditable="true">${esc(dash(st.house))}</b></div>
        <div><small>Class teacher</small><b class="ed" contenteditable="true" data-f="class_teacher_name">${esc(v('class_teacher_name', d.class.class_teacher))}</b></div>
      </div>
      <table class="rc-t"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
      <div class="rc-sum">${sum.map((x) => `<div><small>${x[0]}</small><b class="ed" contenteditable="true">${esc(x[1])}</b></div>`).join('')}</div>
      <div class="rc-cm">
        <div class="c"><small>Class teacher's comment</small><span class="ed" contenteditable="true" data-f="class_teacher_comment">${esc(v('class_teacher_comment', auto.teacher))}</span></div>
        <div class="c"><small>Head teacher's comment</small><span class="ed" contenteditable="true" data-f="head_comment">${esc(v('head_comment', auto.head))}</span></div>
      </div>
      <div class="rc-foot">
        <div><small>Term ended</small><span class="ed" contenteditable="true" data-f="term_end">${esc(v('term_end', set.term_end))}</span>&nbsp;</div>
        <div><small>Next term begins</small><span class="ed" contenteditable="true" data-f="next_term">${esc(v('next_term', set.next_term))}</span>&nbsp;</div>
        <div><small>Next term fees</small><span class="ed" contenteditable="true" data-f="next_term_fees">${esc(v('next_term_fees', set.next_term_fees))}</span>&nbsp;</div>
        <div><small>Fees balance</small><span class="ed" contenteditable="true" data-f="fees_balance">${esc(v('fees_balance', set.fees_balance))}</span>&nbsp;</div>
        <div><small>Conduct</small><span class="ed" contenteditable="true" data-f="conduct">${esc(v('conduct'))}</span>&nbsp;</div>
        <div><small>Requirements</small><span class="ed" contenteditable="true" data-f="requirements">${esc(v('requirements', set.requirements))}</span>&nbsp;</div>
      </div>
      <div class="rc-sign">
        <div><div class="sg"></div><div class="ln">Class teacher's signature</div></div>
        <div><div class="sg">${set.stamp ? `<img src="${esc(set.stamp)}" alt="">` : ''}</div><div class="ln">School stamp</div></div>
        <div><div class="sg">${set.head_signature ? `<img src="${esc(set.head_signature)}" alt="">` : ''}</div><div class="ln ed" contenteditable="true">${esc(sc.headteacher ? 'Head teacher: ' + sc.headteacher : "Head teacher's signature")}</div></div>
      </div>
      ${o.key ? `<div class="rc-key"><b>Grading key:</b> ${keyHtml}</div>` : ''}
      <div class="rc-brand">Generated by BUSAGWA REPORT CARD GENERATOR ${B.version}</div>
    </div>`;
  };

  /* ------------------------------------------------------------ viewer */
  const V = (B.V = { d: null, ids: [], i: 0, opts: null });

  const defaultOpts = (set) => ({
    photo: set.show_photo !== false,
    watermark: set.show_watermark !== false,
    classAvg: !!set.show_class_avg,
    teacher: !!set.show_teacher,
    key: set.show_key !== false,
    bw: false,
    accent: '#12142b',
  });

  B.openViewer = (d, studentId) => {
    V.d = d;
    V.ids = d.items.filter((i) => i.result.subjects_count > 0).map((i) => i.student.id);
    V.i = Math.max(0, V.ids.indexOf(studentId));
    V.opts = V.opts || defaultOpts(d.school.settings);
    let rv = $('#rv');
    if (rv) rv.remove();
    rv = document.createElement('div');
    rv.id = 'rv';
    rv.innerHTML = `
      <div class="rv-bar">
        <button class="btn ghost sm" id="v_close">✕ Close</button>
        <b id="v_title"></b><span class="grow"></span>
        <button class="btn ghost sm" id="v_prev">‹ Prev</button><span class="small" id="v_pos" style="color:#cfd2ec"></span><button class="btn ghost sm" id="v_next">Next ›</button>
        <button class="btn ghost sm" id="v_save">💾 Save comments</button>
        <button class="btn gold sm" id="v_print">🖨️ Print</button>
        <button class="btn gold sm" id="v_pdf">📄 PDF</button>
        <button class="btn gold sm" id="v_img">🖼️ Image</button>
      </div>
      <div class="rv-opts">
        <label class="check"><input type="checkbox" id="o_photo"> Photo</label>
        <label class="check"><input type="checkbox" id="o_wm"> Watermark</label>
        <label class="check"><input type="checkbox" id="o_avg"> Class avg</label>
        <label class="check"><input type="checkbox" id="o_tr"> Teacher</label>
        <label class="check"><input type="checkbox" id="o_key"> Grading key</label>
        <label class="check"><input type="checkbox" id="o_bw"> Black &amp; white</label>
        <label class="check">Colour <input type="color" id="o_acc"></label>
        <button class="btn ghost sm" id="v_reset">↺ Reset edits</button>
      </div>
      <div class="rv-hint">✏️ Click any text on the report card to edit it. Edits are used for printing and downloads. Use “Save comments” to keep comments, dates and fees for this student.</div>
      <div class="rv-body"><div class="pagewrap" id="pagewrap"></div></div>`;
    document.body.appendChild(rv);
    document.body.style.overflow = 'hidden';

    const sync = () => {
      $('#o_photo').checked = V.opts.photo;
      $('#o_wm').checked = V.opts.watermark;
      $('#o_avg').checked = V.opts.classAvg;
      $('#o_tr').checked = V.opts.teacher;
      $('#o_key').checked = V.opts.key;
      $('#o_bw').checked = V.opts.bw;
      $('#o_acc').value = V.opts.accent;
    };
    sync();
    const bind = (id, key, prop) => ($('#' + id).onchange = (e) => { keepEdits(); V.opts[key] = prop ? e.target.value : e.target.checked; draw(); });
    bind('o_photo', 'photo'); bind('o_wm', 'watermark'); bind('o_avg', 'classAvg'); bind('o_tr', 'teacher'); bind('o_key', 'key'); bind('o_bw', 'bw'); bind('o_acc', 'accent', true);

    $('#v_close').onclick = closeViewer;
    $('#v_prev').onclick = () => go(-1);
    $('#v_next').onclick = () => go(1);
    $('#v_save').onclick = saveMeta;
    $('#v_print').onclick = () => { keepEdits(); B.printEl([currentCard()]); };
    $('#v_pdf').onclick = () => exportCurrent('pdf');
    $('#v_img').onclick = () => exportCurrent('png');
    $('#v_reset').onclick = () => { drafts.delete(V.ids[V.i]); draw(); B.toast('Edits reset', 'ok'); };
    window.addEventListener('resize', fit);
    document.addEventListener('keydown', keyNav);
    draw();
  };

  const drafts = new Map(); // studentId -> card innerHTML (unsaved edits)
  const keyNav = (e) => {
    if (e.key === 'Escape' && $('#rv') && !document.querySelector('.overlay')) closeViewer();
  };
  const closeViewer = () => {
    const rv = $('#rv');
    if (rv) rv.remove();
    document.body.style.overflow = '';
    window.removeEventListener('resize', fit);
    document.removeEventListener('keydown', keyNav);
    drafts.clear();
    if (location.hash.includes('reports') && S.rep && S.rep.class_id) S.render('reports');
  };
  const currentCard = () => $('#pagewrap .rc');
  const keepEdits = () => {
    const c = currentCard();
    if (c) drafts.set(V.ids[V.i], c.innerHTML);
  };
  const go = (n) => {
    keepEdits();
    const j = V.i + n;
    if (j < 0 || j >= V.ids.length) return;
    V.i = j;
    draw();
  };

  const draw = () => {
    const id = V.ids[V.i];
    const it = V.d.items.find((x) => x.student.id === id);
    const wrap = $('#pagewrap');
    wrap.innerHTML = B.cardHtml(V.d, it, V.opts);
    if (drafts.has(id)) currentCard().innerHTML = drafts.get(id);
    $('#v_title').textContent = it.student.name;
    $('#v_pos').textContent = `${V.i + 1} / ${V.ids.length}`;
    $('#v_prev').disabled = V.i === 0;
    $('#v_next').disabled = V.i === V.ids.length - 1;
    fit();
  };

  const fit = () => {
    const wrap = $('#pagewrap');
    const card = currentCard();
    if (!wrap || !card) return;
    const body = $('.rv-body');
    const pxW = (210 / 25.4) * 96;
    const pxH = (297 / 25.4) * 96;
    const scale = Math.min(1.2, (body.clientWidth - 16) / pxW);
    card.style.transform = `scale(${scale})`;
    wrap.style.width = pxW * scale + 'px';
    wrap.style.height = Math.max(card.scrollHeight, pxH) * scale + 'px';
  };

  const collectMeta = () => {
    const data = {};
    $$('#pagewrap [data-f]').forEach((el) => (data[el.dataset.f] = el.innerText.trim()));
    return data;
  };
  const saveMeta = async () => {
    keepEdits();
    const id = V.ids[V.i];
    try {
      await B.api('/report-meta', { method: 'PUT', body: { student_id: id, term: V.d.term, year: V.d.year, data: collectMeta() } });
      const it = V.d.items.find((x) => x.student.id === id);
      it.meta = Object.assign({}, it.meta, collectMeta());
      B.toast('Comments and details saved', 'ok');
    } catch (e) {
      B.toast(e.message, 'err');
    }
  };

  /* ------------------------------------------------------- print / export */
  const cleanClone = (card) => {
    const c = card.cloneNode(true);
    c.style.transform = 'none';
    $$('[contenteditable]', c).forEach((e) => e.removeAttribute('contenteditable'));
    return c;
  };

  B.printEl = (cards) => {
    const root = $('#print-root');
    root.innerHTML = '';
    cards.forEach((c) => root.appendChild(cleanClone(c)));
    const done = () => { root.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 150);
  };

  /** Render the cards for the given student ids off-screen (no viewer needed). */
  const offscreen = (d, ids) => {
    const holder = document.createElement('div');
    holder.className = 'exporting';
    const opts = V.opts || defaultOpts(d.school.settings);
    holder.innerHTML = ids.map((id) => B.cardHtml(d, d.items.find((x) => x.student.id === id), opts)).join('');
    document.body.appendChild(holder);
    return holder;
  };

  B.printCards = (d, ids) => {
    const h = offscreen(d, ids);
    B.printEl($$('.rc', h));
    h.remove();
  };

  const ensureLibs = async () => {
    for (let i = 0; i < 40 && !(window.html2canvas && window.jspdf); i++) await new Promise((r) => setTimeout(r, 150));
    if (!window.html2canvas || !window.jspdf) throw new Error('PDF/image tools could not load. Check your internet connection, or use Print and choose “Save as PDF”.');
  };
  const toCanvas = async (card) => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const el = cleanClone(card);
    const holder = document.createElement('div');
    holder.className = 'exporting';
    holder.appendChild(el);
    document.body.appendChild(holder);
    try {
      return await window.html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
    } finally {
      holder.remove();
    }
  };

  const safe = (s) => String(s).replace(/[^A-Za-z0-9 ._-]+/g, '').trim().replace(/\s+/g, '_') || 'report';

  B.exportPdf = async (d, ids, filename) => {
    const msg = B.modal({ title: 'Creating PDF…', size: 'sm', dismiss: false, html: '<p id="pgmsg" style="margin:4px 0">Preparing…</p><div class="bar"><i id="pgbar" style="width:0"></i></div>' });
    const h = offscreen(d, ids);
    try {
      await ensureLibs();
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
      const cards = $$('.rc', h);
      for (let i = 0; i < cards.length; i++) {
        $('#pgmsg').textContent = `Page ${i + 1} of ${cards.length}`;
        $('#pgbar').style.width = Math.round((i / cards.length) * 100) + '%';
        const cv = await toCanvas(cards[i]);
        if (i) pdf.addPage();
        pdf.addImage(cv.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, 210, 297);
      }
      pdf.save(filename);
      B.toast('PDF downloaded', 'ok');
    } catch (e) {
      B.toast(e.message, 'err');
    } finally {
      h.remove();
      msg.close();
    }
  };

  const exportCurrent = async (kind) => {
    keepEdits();
    const it = V.d.items.find((x) => x.student.id === V.ids[V.i]);
    const base = safe(`${it.student.name}_${V.d.class.name}_Term${V.d.term}_${V.d.year}`);
    const busy = B.modal({ title: kind === 'pdf' ? 'Creating PDF…' : 'Creating image…', size: 'sm', dismiss: false, html: '<p style="margin:4px 0">One moment…</p>' });
    try {
      await ensureLibs();
      const cv = await toCanvas(currentCard());
      if (kind === 'png') {
        cv.toBlob((b) => { B.download(b, base + '.png'); B.toast('Image downloaded', 'ok'); }, 'image/png');
      } else {
        const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
        pdf.addImage(cv.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297);
        pdf.save(base + '.pdf');
        B.toast('PDF downloaded', 'ok');
      }
    } catch (e) {
      B.toast(e.message, 'err');
    } finally {
      busy.close();
    }
  };
})();
