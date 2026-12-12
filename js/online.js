/* THK-Academic: TK Online Classroom = LINE group link of every class (ol_rooms via ol_list / ol_set).
   Staff only (owner, 12 Dec 2026, choice ก). Edit = THK-Academic admin or homeroom teacher of the room; the database decides. */
(function () {
  const { esc, icon } = UI;
  let rooms = null;
  const key = (x) => x.g + '/' + x.r;
  const canEdit = (x) => !Store.isExec() && (Store.isAdmin() || Store.myHomes.includes(key(x)));
  const okUrl = (u) => /^https:\/\/line\.me\/[A-Za-z0-9/_.~?=&%+-]+$/.test(u) && u.length <= 300;   // same rule as the database

  // computers: open the LINE PC app straight away (line://…); phones keep https (the LINE app takes it). Copy always gives https.
  const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent || ''));
  const appHref = (u, phone) => { const m = !phone && /^https:\/\/line\.me\/(?:R\/)?(ti\/.+)$/.exec(u || ''); return m ? 'line://' + m[1] : u; };
  async function load(force) {
    if (!rooms || force) rooms = (await Store.rpc('ol_list')) || [];
    return rooms;
  }
  // phone search "1/4", "ม.1/4", "4" (room) or a homeroom name
  function match(x, s) {
    if (!s) return true;
    const t = s.replace(/^ม\.?\s*/, '').trim();
    if (/^\d+\/\d+$/.test(t)) return key(x) === t;
    if (/^\d+$/.test(t)) return String(x.r) === t;
    return (x.adv || []).join(' ').includes(s);
  }
  function card(x) {
    const has = !!x.url, mine = Store.myHomes.includes(key(x));
    return `<div class="ol-card${has ? '' : ' off'}" data-k="${esc(key(x))}">
      <div class="ol-top"><b>ม.${esc(key(x))}</b>${mine ? '<span class="badge b-info">ห้องของฉัน</span>' : ''}${has ? '' : '<span class="badge b-neutral">รออัปเดต</span>'}</div>
      <div class="ol-adv muted small">${(x.adv || []).length ? esc(x.adv.join(' · ')) : 'ยังไม่มีครูที่ปรึกษาในระบบ'}</div>
      <div class="ol-acts">${has ? `<a class="btn green sm" href="${esc(appHref(x.url, isPhone()))}"${appHref(x.url, isPhone()) === x.url ? ' target="_blank" rel="noopener noreferrer"' : ''}>${icon('message-circle', 'i16')}เข้ากลุ่ม</a>
        <button type="button" class="btn secondary sm" data-copy="${esc(key(x))}" aria-label="คัดลอกลิงก์ ม.${esc(key(x))}">${icon('copy', 'i16')}คัดลอก</button>` : ''}
        ${canEdit(x) ? `<button type="button" class="btn ghost sm" data-edit="${esc(key(x))}" aria-label="แก้ลิงก์ ม.${esc(key(x))}">${icon('pencil', 'i16')}${has ? 'แก้' : 'ใส่ลิงก์'}</button>` : ''}</div></div>`;
  }

  async function page(q) {
    const tab = q.get('tab') || '';
    const tabs = (list) => `<div class="tabs"><a href="#/ol" class="${tab ? '' : 'on'}">ทั้งหมด</a>${[...new Set(list.map((x) => x.g))].map((g) => `<a href="#/ol?tab=${g}" class="${tab === String(g) ? 'on' : ''}">ม.${g}</a>`).join('')}${CL.tab('#/ol?tab=history', tab === 'history')}</div>`;
    if (tab === 'history') return App.setPage('TK Online Classroom', `${tabs(rooms || [])}<div style="margin-top:12px">${CL.html('ol')}</div>`);
    App.setPage('TK Online Classroom', `<div class="card"><div class="card-body">กำลังโหลด…</div></div>`);
    let list;
    try { list = await load(); } catch (e) { return App.setPage('TK Online Classroom', `<div class="card"><div class="card-body">${UI.empty('โหลดไม่สำเร็จ: ' + esc(e.message), 'triangle-alert')}</div></div>`); }
    const f = q.get('f') || '';
    const shown = tab ? list.filter((x) => String(x.g) === tab) : list;
    const done = shown.filter((x) => x.url).length;
    const base = '#/ol' + (tab ? '?tab=' + tab : '');
    const stat = (label, v, tone, ic, k) => `<a class="stat card${f === k ? ' on' : ''}" href="${esc(k ? base + (tab ? '&' : '?') + 'f=' + k : base)}"><div class="lbl"><span class="ic ${tone}">${icon(ic, 'i16')}</span>${esc(label)}</div><div class="val">${v}</div></a>`;
    const cards = shown.filter((x) => f === 'has' ? x.url : f === 'wait' ? !x.url : true);
    const mine = list.filter((x) => Store.myHomes.includes(key(x)));
    App.setPage('TK Online Classroom', `${tabs(list)}
      <div class="grid g3" style="margin-top:12px">
        ${stat('ห้องเรียน', shown.length, '', 'school', '')}${stat('มีลิงก์กลุ่ม LINE แล้ว', done, '', 'message-circle', 'has')}${stat('รออัปเดต', shown.length - done, 'amber', 'clock', 'wait')}</div>
      ${mine.some((x) => !x.url) ? `<div class="notice warn" style="margin-top:12px">ห้องที่ปรึกษาของคุณยังไม่มีลิงก์กลุ่ม LINE กด "ใส่ลิงก์" ที่การ์ดห้องของคุณ</div>` : ''}
      <div class="card" style="margin-top:12px"><div class="card-body">
        <input class="input" id="ol-q" type="search" placeholder="ค้นหาห้อง เช่น 1/4 หรือชื่อครูที่ปรึกษา" aria-label="ค้นหาห้อง">
        <p class="muted small" style="margin:8px 0 0">ครูคัดลอกลิงก์ไปส่งให้นักเรียนในห้อง · ใส่ / แก้ลิงก์ได้เฉพาะครูที่ปรึกษาของห้องนั้นและผู้ดูแล THK-Academic · บนคอมพิวเตอร์ "เข้ากลุ่ม" เปิดโปรแกรม LINE PC (ถ้าไม่ได้ติดตั้ง ให้กดคัดลอกแล้ววางในเบราว์เซอร์)</p></div></div>
      <div class="ol-grid" id="ol-grid" style="margin-top:12px">${cards.length ? cards.map(card).join('') : UI.empty('ไม่มีห้องในรายการนี้', 'school')}</div>`);
    const grid = document.getElementById('ol-grid');
    document.getElementById('ol-q').addEventListener('input', (e) => {
      const s = e.target.value.trim();
      grid.querySelectorAll('.ol-card').forEach((c) => { c.hidden = !match(list.find((x) => key(x) === c.dataset.k), s); });
    });
    grid.addEventListener('click', async (e) => {
      const cp = e.target.closest('[data-copy]'), ed = e.target.closest('[data-edit]');
      if (cp) {
        const x = list.find((r) => key(r) === cp.dataset.copy);
        try { await navigator.clipboard.writeText(x.url); UI.toast('คัดลอกลิงก์ ม.' + key(x) + ' แล้ว', 'success'); } catch (err) { UI.toast('คัดลอกไม่ได้ กดค้างที่ปุ่ม "เข้ากลุ่ม" แล้วเลือกคัดลอกลิงก์', 'error'); }
      }
      if (ed) edit(list.find((r) => key(r) === ed.dataset.edit), q);
    });
  }

  function edit(x, q) {
    UI.dialog({ title: `ลิงก์กลุ่ม LINE · ม.${key(x)}`, submitLabel: 'บันทึก',
      body: `<div class="field"><label>ลิงก์เชิญเข้ากลุ่ม</label><input class="input" name="url" type="url" maxlength="300" value="${esc(x.url || '')}" placeholder="https://line.me/R/ti/g/…"></div>
        <p class="muted small">ใน LINE: เปิดกลุ่ม → เชิญ → คัดลอกลิงก์ แล้ววางที่นี่ · เว้นว่างแล้วบันทึก = ลบลิงก์</p>
        ${x.by ? `<p class="muted small">แก้ล่าสุดโดย ${esc(x.by)}</p>` : ''}`,
      onSubmit: async (d) => {
        const u = (d.url || '').trim();
        if (u && !okUrl(u)) { UI.toast('ลิงก์ต้องขึ้นต้นด้วย https://line.me/', 'error'); return false; }
        if (!u && x.url && !(await UI.confirm(`ลบลิงก์กลุ่ม LINE ของ ม.${key(x)}?`, { title: 'ลบลิงก์', tone: 'danger', ok: 'ลบ' }))) return false;
        await Store.rpc('ol_set', { p_grade: x.g, p_room: x.r, p_url: u });
        await load(true); page(q);
      } });
  }
  // student page (role parent): own class card(s) from ol_my_class()
  function studentHtml(list) {
    if (!list || !list.length) return UI.empty('ไม่พบห้องเรียนของบัญชีนี้', 'school');
    return list.map((x) => `<div class="ol-card${x.url ? '' : ' off'}" style="margin-bottom:10px"><div class="ol-top"><b>ม.${esc(key(x))}</b>${list.length > 1 ? `<span class="muted small">${esc(x.name)}</span>` : ''}</div>
      ${x.url ? `<div class="ol-acts"><a class="btn green" href="${esc(appHref(x.url, isPhone()))}"${appHref(x.url, isPhone()) === x.url ? ' target="_blank" rel="noopener noreferrer"' : ''}>${icon('message-circle', 'i16')}เข้ากลุ่ม LINE ห้องเรียน</a>
        <button type="button" class="btn secondary" data-copyurl="${esc(x.url)}">${icon('copy', 'i16')}คัดลอกลิงก์</button></div>`
        : '<div class="muted">ครูที่ปรึกษายังไม่ได้ใส่ลิงก์กลุ่ม LINE ของห้อง ลองเข้ามาดูใหม่ภายหลัง</div>'}</div>`).join('');
  }
  function bindCopy(root) {
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-copyurl]'); if (!b) return;
      try { await navigator.clipboard.writeText(b.dataset.copyurl); UI.toast('คัดลอกลิงก์แล้ว', 'success'); } catch (err) { UI.toast('คัดลอกไม่ได้', 'error'); }
    });
  }
  window.OL = { studentHtml, bindCopy, page, match, okUrl, appHref, _reset: () => { rooms = null; } };
})();
