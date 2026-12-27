/* THK-Academic: sign-in (shared with Student Life), data, menu, router, bell.
   The database decides every right (RLS + sv_* RPCs); hidden buttons here are only for looks. */
(function () {
  const { esc, icon } = UI;

  /* ---- sign-in: the same storage as Student Life, so a person signed in there is signed in here (same github.io origin) ---- */
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* */ } } };
  const remembers = () => ls.get('sa-remember') !== '0';
  const authStorage = {
    getItem(k) { try { return (remembers() ? localStorage : sessionStorage).getItem(k); } catch (e) { return null; } },
    setItem(k, v) { try { (remembers() ? localStorage : sessionStorage).setItem(k, v); } catch (e) { /* */ } },
    removeItem(k) { try { localStorage.removeItem(k); } catch (e) { /* */ } try { sessionStorage.removeItem(k); } catch (e) { /* */ } },
  };
  const sb = window.supabase.createClient(SA_CONFIG.supabaseUrl, SA_CONFIG.supabaseKey, { auth: { storage: authStorage } });
  const urlCache = new Map(), fileWait = new Map(), ACAD_BUCKETS = ['sv-photos', 'lesson-plans', 'acad-news', 'ss-signs'];
  const LIGHT = 'id,room_code,homes,at_date,at_time,status,by_user,by_name,photos,term,created_at';

  const Store = window.Store = {
    sb, ls, profile: null, leader: false, arranger: false, subsToday: [], settings: null, rooms: [], myHomes: [], recent: [], notices: [],
    user() { return this.profile; },
    // isAdmin() = main admin of TK-Academic (DB: private.acad_admin, never Student Life role admin); isAdmin('rs') = also that menu's own admins (private.acad_menu)
    isAdmin(menu) { return !!this.profile && (this.profile.acad || (!!menu && (this.profile.menus || []).includes(menu))); },
    isExec() { return !!this.profile && this.profile.role === 'executive'; },
    seesAll() { return this.leader || this.isExec(); },
    canWrite() { return !this.isExec() || this.leader; },
    room(code) { return this.rooms.find((r) => r.code === code); },
    // signed links for <img data-pic="sv-photos:path">, reused 50 minutes
    forgetUrl(bucket, path) { urlCache.delete(bucket + ':' + path); },
    // THK-Academic files live in Google Drive (12 Dec 2026): edge function acad-drive checks the right and returns the bytes
    acadFile(bucket, path) {
      const k = bucket + ':' + path, c = urlCache.get(k);
      if (c && c.t > Date.now()) return Promise.resolve(c.u);
      // one download per file at a time: a second ask while it is coming shares it
      if (!fileWait.has(k)) fileWait.set(k, this.acadFetch(bucket, path, k, c).finally(() => fileWait.delete(k)));
      return fileWait.get(k);
    },
    async acadFetch(bucket, path, k, c) {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch(SA_CONFIG.supabaseUrl + '/functions/v1/acad-drive', { method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SA_CONFIG.supabaseKey, Authorization: 'Bearer ' + (session ? session.access_token : '') },
        body: JSON.stringify({ action: 'get', bucket, path }) });
      if (!res.ok) throw new Error('เปิดไฟล์ไม่สำเร็จ (' + res.status + ')');
      const u = URL.createObjectURL(await res.blob());
      if (c && /^blob:/.test(c.u)) URL.revokeObjectURL(c.u);   // replaced after 50 min: free the old copy
      urlCache.set(k, { u, t: Date.now() + 50 * 6e4 });
      return u;
    },
    async signedUrls(bucket, paths) {
      const now = Date.now(), out = new Map(), need = [];
      paths.forEach((p) => { const c = urlCache.get(bucket + ':' + p); if (c && c.t > now) out.set(p, c.u); else need.push(p); });
      if (need.length && ACAD_BUCKETS.includes(bucket)) {
        // from Drive, 4 at a time; a file that fails falls back to a signed link (it may still be in the bucket)
        const todo = [...new Set(need)], miss = [];
        await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
          for (let p; (p = todo.shift());) { try { out.set(p, await this.acadFile(bucket, p)); } catch (e) { miss.push(p); } }
        }));
        need.length = 0; need.push(...miss);
      }
      if (need.length) {
        const { data } = await sb.storage.from(bucket).createSignedUrls([...new Set(need)], 3600);
        (data || []).forEach((d) => { if (d.signedUrl) { out.set(d.path, d.signedUrl); const o = urlCache.get(bucket + ':' + d.path); if (o && /^blob:/.test(o.u)) URL.revokeObjectURL(o.u); urlCache.set(bucket + ':' + d.path, { u: d.signedUrl, t: now + 50 * 6e4 }); } });
      }
      return out;
    },
    // open problems (bell) + my own recent checks; full lists load on their page
    async loadRecent() {
      const me = this.profile.id;
      const { data, error } = await sb.from('sv_room_checks').select(LIGHT).or(`status.eq.open,by_user.eq.${me}`)
        .order('at_date', { ascending: false }).order('created_at', { ascending: false }).limit(300);
      if (error) throw error;
      this.recent = data || [];
    },
    async loadNotices() {
      // THK-Academic's own inbox (acad_notices); Student Life's 'notices' only until the acad_notices migration is run
      const own = () => sb.from('acad_notices').select('id,title,body,url,at,read_at').order('at', { ascending: false }).limit(30);
      let [n, mk] = await Promise.all([own(), sb.rpc('acad_bell_marks')]);
      if (n.error) n = await sb.from('notices').select('id,title,body,url,at,read_at').or('tag.like.sv-%,tag.like.sub-%').order('at', { ascending: false }).limit(30);
      this.notices = n.data || [];
      // marks kept per person in the DB (every device); a missing function leaves the per-device marks
      this.bellSync = !mk.error;
      if (this.bellSync && mk.data && typeof mk.data === 'object' && Object.keys(mk.data).length) ls.set('acad-bell:' + this.profile.id, JSON.stringify(mk.data));
    },
    // today's substitute items (bell: mine today; arrangers: still waiting)
    async loadSubs() {
      const d = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
      try { this.subsToday = (await this.rpc('ss_list', { p_from: d, p_to: d })) || []; } catch (e) { this.subsToday = []; }
    },
    async check(id) {
      const { data, error } = await sb.from('sv_room_checks').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data;
    },
    async termChecks(term) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('sv_room_checks').select('*').eq('term', term).order('at_date', { ascending: false }).range(from, from + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) return out;
      }
    },
    async rpc(fn, args) { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; },
    async upload(id, kind, blob) {
      const path = `${id}/${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`;
      const { error } = await sb.storage.from('sv-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) throw new Error('ส่งรูปไม่สำเร็จ: ' + error.message);
      return path;
    },
    // THK-Academic files: move into Drive (acad-drive); until its Apps Script is set up, copy as before (drive-sync) and keep the bucket file
    driveSync(path, bucket = 'sv-photos') {
      const old = () => sb.functions.invoke('drive-sync', { body: { bucket, path } }).catch(() => { /* the 15-minute retry copies it */ });
      if (!ACAD_BUCKETS.includes(bucket)) return old();
      sb.functions.invoke('acad-drive', { body: { action: 'put', bucket, path } }).then(({ data, error }) => { if (error || !data || !data.ok) old(); }, old);
    },
    lpInbox: null, signTodo: [], evTodo: 0, fuTodo: 0, fuBack: 0, fuIn: 0, fuRet: 0, nsTodo: 0,
    // one read for the small counts of several menus (a new menu's count goes into acad_todo, not a request of its own)
    async loadEv() { let t = {}; try { t = (await this.rpc('acad_todo')) || {}; } catch (e) { /* the bell just shows less */ } this.evTodo = t.ev || 0; this.fuTodo = t.fu || 0; this.fuBack = t.back || 0; this.fuIn = t.fug || 0; this.fuRet = t.fugb || 0; this.nsTodo = t.ns || 0; },
    async loadSigns() { try { this.signTodo = (await this.rpc('ss_sign_todo')) || []; } catch (e) { this.signTodo = []; } },
    async loadLp() { try { this.lpInbox = await this.rpc('lp_inbox'); } catch (e) { this.lpInbox = null; } },
  };

  /* ---- shell ---- */
  const $ = (s, r = document) => r.querySelector(s);
  let route = '';
  const waiting = () => Store.recent.filter((c) => c.status === 'open' && (c.homes || []).some((h) => Store.myHomes.includes(h)));
  function nav() {
    const is = (p) => route === p || route.startsWith(p + '?') || (p === 'sub' && route.startsWith('sub/')) || (p === 'sb' && route.startsWith('sb/'));
    const a = (href, ic, label) => `<a href="#/${href}" class="${is(href) ? 'active' : ''}">${icon(ic)}<span>${esc(label)}</span></a>`;
    // owner, 17 Dec 2026: back to TK Life's department chooser (same as Student Life)
    $('#nav').innerHTML = `<a href="../TK-Life/" class="nav-hub">${icon('arrow-left')}<span>กลับไปหน้าเลือกฝ่าย</span></a>` + a('', 'layout-dashboard', 'หน้าแรก') + a('news', 'megaphone', 'ข่าวสารและประกาศ') + a('cal', 'calendar', 'ปฏิทิน')
      + `<div class="nav-label">นิเทศภายในสถานศึกษา</div>${Store.canWrite() ? a('sv/new', 'clipboard-check', 'นิเทศบรรยากาศห้องเรียน') : ''}${a('sv/results', 'chart-column', 'ผลการนิเทศ')}${a('ns', 'presentation', 'นิเทศการจัดการเรียนรู้')}`
      + `<div class="nav-label">งานวิชาการ</div>${a('lp', 'file-text', 'แผนการสอน')}${a('rs', 'microscope', 'วิจัยในชั้นเรียน')}${a('fu', 'radar', 'TK Follow Up to Success')}${a('ev', 'clipboard-list', 'ประเมินการจัดสอบ')}${a('ol', 'message-circle', 'TK Online Classroom')}${a('mx', 'graduation-cap', 'ศูนย์สอบจำลอง')}`
      + `<div class="nav-label">ตารางสอน</div>${a('tt', 'calendar-days', 'ตารางสอน')}${a('sub', 'user-round-check', 'จัดสอนแทน')}`   // owner, 17 Dec 2026: no separate สอนแทนของฉัน item (#/sub opens that tab)
      // งานสารบรรณ = the school's central number register (shared js/saraban.js, master in THK-Repair; 27 Dec 2026)
      + (window.Sb && Sb.on() ? `<div class="nav-label">สารบรรณ</div>${a('sb', 'file-text', 'งานสารบรรณ' + (Sb.me.waiting ? ` (${Sb.me.waiting})` : ''))}` : '')
      + (Store.isAdmin('sv') ? `<div class="nav-label">ระบบ</div>${a('sv/settings', 'settings', 'ตั้งค่านิเทศ')}${Store.isAdmin() ? a('admins', 'shield-check', 'ผู้ดูแลเว็บ') : ''}` : '');
    // phone / tablet bottom bar (Student Life's tab bar): home · supervision · round menu button · bell · my substitute periods
    const sv = Store.canWrite() ? 'sv/new' : 'sv/results';
    const t = (href, ic, label, on) => `<a href="#/${href}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${icon(ic)}<span>${esc(label)}</span></a>`;
    $('#tabbar').innerHTML = `<a href="../TK-Life/" title="กลับไปหน้าเลือกฝ่าย (TK Life)">${icon('house')}<span>หน้าแรก</span></a>`
      + t(sv, 'clipboard-check', 'นิเทศ', route.startsWith('sv'))
      + `<button type="button" class="tb-main" data-action="toggle-nav" aria-label="เมนูทั้งหมด">${icon('layout-grid')}<span>เมนู</span></button>`
      + `<button type="button" class="tb-bell" data-action="bell" aria-label="การแจ้งเตือน">${icon('bell')}<span class="bell-n"></span><span>แจ้งเตือน</span></button>`
      + t('sub', 'calendar-check', 'สอนแทน', route.startsWith('sub'));
  }
  // bell marks per device (Student Life's bell-seen): a line counts again only when it grows; "ล้าง" hides notices up to now
  const bellKey = () => 'acad-bell:' + (Store.profile && Store.profile.id);
  const bellMarks = () => { try { return JSON.parse(ls.get(bellKey()) || '{}'); } catch (e) { return {}; } };
  function bellLines() {
    const w = waiting();
    const mySubs = Store.subsToday.filter((r) => r.status === 'assigned' && r.sub_user === Store.profile.id).length;
    const toPick = Store.arranger ? Store.subsToday.filter((r) => r.status === 'waiting').length : 0;
    const lines = {};
    if (mySubs) lines.sub = mySubs;
    if (toPick) lines.pick = toPick;
    w.forEach((c) => { lines['sv:' + c.id] = 1; });
    const lpWait = (Store.lpInbox && Store.lpInbox.wait) || 0, lpBack = !!(Store.lpInbox && Store.lpInbox.returned);
    if (lpWait) lines.lp = lpWait;
    if (lpBack) lines.lpr = 1;
    if (Store.signTodo.length) lines.sign = Store.signTodo.length;
    if (Store.evTodo) lines.ev = Store.evTodo;
    if (Store.nsTodo) lines.ns = Store.nsTodo;
    if (Store.fuTodo) lines.fu = Store.fuTodo;
    if (Store.fuBack) lines.fub = Store.fuBack;
    if (Store.fuIn) lines.fug = Store.fuIn;
    if (Store.fuRet) lines.fugb = Store.fuRet;
    if (window.Sb && Sb.on() && Sb.me.waiting) lines.sbw = Sb.me.waiting;   // งานสารบรรณ: requests waiting on the central clerk
    return { w, mySubs, toPick, lpWait, lpBack, lines };
  }
  function bellSeen(clear) {
    const m = bellMarks(), { lines } = bellLines(), newest = Store.notices.length ? Store.notices[0].at : null;
    m.seen = lines;
    if (newest && (!m.at || newest > m.at)) m.at = newest;
    if (clear) m.cleared = newest || new Date().toISOString();
    ls.set(bellKey(), JSON.stringify(m));
    if (!Store.bellSync) return;
    sb.rpc('acad_bell_mark', { p: m }).then(() => {}, () => {});
    if (clear && newest) sb.rpc('acad_bell_clear', { p_before: newest }).then(({ error }) => { if (!error) Store.notices = Store.notices.filter((n) => n.at > newest); }, () => {});
  }
  function bell() {
    const box = $('#bell-box'), m = bellMarks(), seen = m.seen || {};
    const { w, mySubs, toPick, lpWait, lpBack, lines } = bellLines();
    const shown = Store.notices.filter((n) => !m.cleared || n.at > m.cleared);
    let total = shown.filter((n) => !m.at || n.at > m.at).length;
    Object.keys(lines).forEach((k) => { total += Math.max(0, lines[k] - (seen[k] || 0)); });
    // a line that dropped lowers its mark, so new work on it counts again
    let low = false; Object.keys(seen).forEach((k) => { if ((lines[k] || 0) < seen[k]) { seen[k] = lines[k] || 0; low = true; } });
    if (low) { m.seen = seen; ls.set(bellKey(), JSON.stringify(m)); }
    const waitN = Object.keys(lines).length;
    document.querySelectorAll('.bell-btn .bell-n, #tabbar .bell-n').forEach((n) => { n.textContent = total ? String(total) : ''; });
    if (window.Push) Push.badge(total);
    const subLines = (mySubs ? `<a class="bell-item" href="#/sub">${icon('calendar-check', 'i16')}<span>วันนี้คุณมีคาบสอนแทน ${mySubs} คาบ</span></a>` : '')
      + (lpWait ? `<a class="bell-item" href="#/lp?tab=check">${icon('file-text', 'i16')}<span>แผนการสอนรอคุณตรวจ ${lpWait} ฉบับ</span></a>` : '')
      + (lpBack ? `<a class="bell-item" href="#/lp">${icon('undo-2', 'i16')}<span>แผนการสอนของคุณถูกส่งกลับให้แก้</span></a>` : '')
      + (Store.signTodo.length ? `<a class="bell-item" href="#/sub/form/${esc(Store.signTodo[0].leave_id)}">${icon('pen-line', 'i16')}<span>รอคุณลงลายมือชื่อแบบจัดสอนแทน / แลกคาบ ${Store.signTodo.length} รายการ</span></a>` : '')
      + (Store.evTodo ? `<a class="bell-item" href="#/ev">${icon('clipboard-list', 'i16')}<span>แบบประเมินการจัดสอบรอคุณตอบ</span></a>` : '')
      + (Store.nsTodo ? `<a class="bell-item" href="#/ns?tab=plan&who=me">${icon('presentation', 'i16')}<span>คำขอ / นัดนิเทศรอคุณตอบ ${Store.nsTodo} รายการ</span></a>` : '')
      + (Store.fuTodo ? `<a class="bell-item" href="#/fu?tab=status&s=check">${icon('radar', 'i16')}<span>TK Follow Up: รายงานรอคุณตรวจ ${Store.fuTodo} ฉบับ</span></a>` : '')
      + (Store.fuBack ? `<a class="bell-item" href="#/fu">${icon('undo-2', 'i16')}<span>TK Follow Up: รายงานของคุณถูกส่งกลับให้แก้ ${Store.fuBack} ฉบับ</span></a>` : '')
      + (Store.fuIn ? `<a class="bell-item" href="#/fu?tab=school">${icon('inbox', 'i16')}<span>TK Follow Up: รายงานกลุ่มสาระรอรับ ${Store.fuIn} รายการ</span></a>` : '')
      + (Store.fuRet ? `<a class="bell-item" href="#/fu?tab=group">${icon('undo-2', 'i16')}<span>TK Follow Up: งานวัดผลส่งรายงานกลุ่มกลับ ${Store.fuRet} รายการ</span></a>` : '')
      + (toPick ? `<a class="bell-item" href="#/sub?tab=day">${icon('user-round-check', 'i16')}<span>คาบที่ยังไม่ได้จัดครูสอนแทนวันนี้ ${toPick} คาบ</span></a>` : '');
    const sbLine = window.Sb && Sb.on() && Sb.me.waiting ? `<a class="bell-item" href="#/sb/queue">${icon('file-text', 'i16')}<span>งานสารบรรณ: รอธุรการกลางดำเนินการ ${Sb.me.waiting} เรื่อง</span></a>` : '';
    const clearBtn = (shown.length || total) ? '<button type="button" class="btn ghost sm" data-bell-clear>ล้างการแจ้งเตือน</button>' : '';
    box.innerHTML = `<div class="bell-head"><span>รอคุณดำเนินการ</span>${clearBtn}</div>${waitN ? subLines + sbLine + w.slice(0, 30).map((c) => `<a class="bell-item" href="#/sv/${esc(c.id)}">${icon('triangle-alert', 'i16')}<span>ห้อง ${esc(c.room_code)} พบเรื่องที่ต้องปรับปรุง · ${UI.fmtDate(c.at_date)}</span></a>`).join('') : '<div class="bell-empty muted small">ไม่มีรายการที่รอคุณ</div>'}
      ${shown.length ? `<div class="bell-head">ที่ได้รับล่าสุด</div>${shown.map((n) => `<a class="bell-item" href="${NOTICE_URL.test(n.url || '') ? esc(n.url) : '#/'}">${icon('bell', 'i16')}<span>${esc(n.title)} · ${esc(n.body || '')}<span class="muted small"> · ${UI.fmtDate(n.at, true)}</span></span></a>`).join('')}` : ''}`;
    UI.refreshIcons();
  }
  // menus that can have their own admins (acad_menu_admins); ปฏิทิน shares ข่าวสาร's
  const MENUS = [['news', 'ข่าวสารและประกาศ / ปฏิทิน'], ['sv', 'นิเทศบรรยากาศห้องเรียน'], ['ns', 'นิเทศการจัดการเรียนรู้'], ['lp', 'แผนการสอน'], ['rs', 'วิจัยในชั้นเรียน'], ['ev', 'ประเมินการจัดสอบ'], ['fu', 'TK Follow Up to Success'], ['ol', 'TK Online Classroom'], ['mx', 'ศูนย์สอบจำลอง'], ['tt', 'ตารางสอน'], ['sub', 'จัดสอนแทน']];
  const menuOf = (r) => { const k = String(r || '').split(/[\/?]/)[0]; return k === 'cal' ? 'news' : MENUS.some(([m]) => m === k) ? k : ''; };
  function setPage(title, html) {
    $('#page-title').textContent = title;
    const mk = Store.isAdmin() && menuOf(route);   // main admins: who looks after this menu
    $('#content').innerHTML = (mk ? `<div class="ma-link"><a class="btn ghost" href="#/admins?tab=menus&m=${mk}">${icon('user-cog', 'i16')}ผู้ดูแลเมนูนี้</a></div>` : '') + html;
    nav(); bell(); UI.refreshIcons(); UI.hydratePhotos($('#content')); UI.paginate($('#content')); if (window.Push) Push.fillAll($('#content')); if (window.CL) CL.fill();
    document.querySelector('.shell').classList.remove('nav-open');
    const on = $('#content .tabs a.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });   // phones: the chosen tab stays in sight
  }
  // bell notice links we open as they are (pages of this site); anything else goes home
  const NOTICE_URL = /^#\/(sv|ns|sub|lp|rs|ev|fu|news|cal|tt|ol|mx|sb|admins|academic)([\/?]|$)/;
  const lock = (title, text) => setPage(title, `<div class="card"><div class="card-body">${UI.empty(text, 'lock')}</div></div>`);

  // THK-Academic's own admins (DB: acad_admin_list / acad_admin_set); Student Life admins are NOT admins here unless ticked
  // ผู้ดูแลแต่ละเมนู (owner, 24 Dec 2026): admin rights of ONE menu; only main admins set it (DB: acad_menu_admin_set)
  async function menuAdmins(q, bar) {
    const out = (h) => setPage('ผู้ดูแลเว็บ', `${bar}<div class="card" style="margin-top:12px"><div class="card-body">${h}</div></div>`);
    out('กำลังโหลด…');
    let list, rows;
    try {
      const [l, r] = await Promise.all([Store.rpc('acad_admin_list'), sb.from('acad_menu_admins').select('menu,user_id')]);
      if (r.error) throw r.error; list = l || []; rows = r.data || [];
    } catch (e) { return out(UI.empty('โหลดไม่สำเร็จ: ' + (e.message || ''), 'triangle-alert')); }
    const nm = new Map(list.map((u) => [u.id, u.name || u.email])), cur = q.get('m');
    out(`<div class="notice info">${icon('info', 'i16')}<div>ผู้ดูแลเมนูตั้งค่าและจัดการได้เฉพาะเมนูที่ได้รับ ไม่เห็นหน้าผู้ดูแลเว็บ และตั้งผู้ดูแลคนอื่นไม่ได้ · ผู้ดูแลเว็บทำได้ทุกเมนูอยู่แล้ว แต่เลือกใส่ชื่อไว้ในเมนูที่รับผิดชอบได้ · 1 เมนูมีได้หลายคน และ 1 คนดูแลได้หลายเมนู</div></div>
      <div class="rs-list" id="ma" style="margin-top:12px">${MENUS.map(([k, label]) => { const us = rows.filter((x) => x.menu === k);
        return `<div class="rs-item${k === cur ? ' ma-on' : ''}" id="ma-${k}"><div class="rs-main"><b>${esc(label)}</b><div style="margin-top:6px">${us.map((x) => `<span class="chip ma-chip">${esc(nm.get(x.user_id) || 'บัญชีที่ไม่ได้ใช้งานแล้ว')}<button type="button" class="icon-btn" data-rm="${esc(x.user_id)}" data-m="${k}" aria-label="เอา ${esc(nm.get(x.user_id) || '')} ออกจากเมนู${esc(label)}">${icon('x', 'i16')}</button></span>`).join(' ') || '<span class="muted small">ยังไม่มี · ผู้ดูแลเว็บดูแลอยู่</span>'}</div></div>
          <div class="rs-act"><div class="find-sel"><select class="input" data-add="${k}" aria-label="เพิ่มผู้ดูแลเมนู${esc(label)}"><option value="">+ เพิ่มผู้ดูแล</option>${list.filter((u) => u.role !== 'executive' && !us.some((x) => x.user_id === u.id)).map((u) => `<option value="${esc(u.id)}">${esc(u.name || u.email)}${u.acad ? ' (ผู้ดูแลเว็บ)' : ''}</option>`).join('')}</select></div></div></div>`; }).join('')}</div>`);
    const at = cur && document.getElementById('ma-' + cur); if (at) at.scrollIntoView({ block: 'center' });
    const set = async (m, u, on) => {
      const label = MENUS.find(([k]) => k === m)[1], who = nm.get(u) || 'บัญชีนี้';
      if (!(await UI.confirm(on ? `ให้ ${who} เป็นผู้ดูแลเมนู${label}?` : `เอา ${who} ออกจากผู้ดูแลเมนู${label}?`, { title: 'ผู้ดูแลแต่ละเมนู', tone: on ? 'warn' : 'danger', ok: on ? 'ให้สิทธิ์' : 'เอาออก' }))) return false;
      try { await Store.rpc('acad_menu_admin_set', { p_menu: m, p_user: u, p_on: on }); UI.toast(on ? 'ให้สิทธิ์แล้ว' : 'เอาสิทธิ์ออกแล้ว', 'success'); menuAdmins(q, bar); return true; }
      catch (err) { UI.toast(err.message, 'error'); return false; }
    };
    $('#ma').addEventListener('change', async (e) => { const s = e.target.closest('[data-add]'); if (s && s.value && !(await set(s.dataset.add, s.value, true))) s.value = ''; });
    $('#ma').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) set(b.dataset.m, b.dataset.rm, false); });
  }
  async function admins(q) {
    const tab = q.get('tab'), hb = () => `<div class="tabs"><a href="#/admins" class="${tab ? '' : 'on'}">ผู้ดูแลเว็บ (ทุกเมนู)</a><a href="#/admins?tab=menus" class="${tab === 'menus' ? 'on' : ''}">ผู้ดูแลแต่ละเมนู</a>${CL.tab('#/admins?tab=history', tab === 'history')}</div>`;
    if (tab === 'menus') return menuAdmins(q, hb());
    if (q.get('tab') === 'history') return setPage('ผู้ดูแลเว็บ', `${hb(true)}<div style="margin-top:12px">${CL.html('admins')}</div>`);
    setPage('ผู้ดูแลเว็บ', `<div class="card"><div class="card-body">กำลังโหลด…</div></div>`);
    let list;
    try { list = await Store.rpc('acad_admin_list'); } catch (e) {
      setPage('ผู้ดูแลเว็บ', `${hb(false)}<div class="card" style="margin-top:12px"><div class="card-body">${UI.empty('โหลดรายชื่อไม่สำเร็จ: ' + (e.message || ''), 'triangle-alert')}<div style="text-align:center;margin-top:12px"><button type="button" class="btn primary" id="aretry">${icon('refresh-cw', 'i16')} ลองอีกครั้ง</button></div></div></div>`);
      $('#aretry').addEventListener('click', () => admins(q));
      return;
    }
    const me = Store.profile.id;
    setPage('ผู้ดูแลเว็บ', `${hb(false)}<div class="card" style="margin-top:12px"><div class="card-body"><div class="notice info">${icon('info', 'i16')}<div>ผู้ดูแล TK-Academic ตั้งค่านิเทศ แก้แบบนิเทศ / ห้อง ให้สิทธิ์ผู้บริหาร (นิเทศ) ยกเลิกใบนิเทศ และจับคู่ชื่อครูในตารางสอนได้ · แยกจากผู้ดูแล Student Life (ผู้ดูแล Student Life ไม่ได้เป็นผู้ดูแลที่นี่ ถ้าไม่ได้ติ๊กให้)</div></div>
      <div class="toolbar"><div class="field grow"><label>ค้นหา</label><input class="input" id="af" placeholder="ชื่อ / อีเมล"></div>
        <div class="field"><label>แสดง</label><select class="input" id="as"><option value="">ทุกคน</option><option value="1">เฉพาะผู้ดูแล</option></select></div></div>
      <div class="bulk-bar" id="pb" hidden><span>เลือก <b id="pn">0</b> คน</span><button type="button" class="btn primary" id="psend">${icon('bell', 'i16')} ส่งการแจ้งเตือน</button><button type="button" class="btn ghost" id="pclr">ล้างที่เลือก</button></div>
      <div class="muted small" style="margin:4px 0 8px">ส่งการแจ้งเตือน: ติ๊กช่องหน้าชื่อ หรือช่องบนหัวตารางเพื่อเลือกทุกคนที่แสดงอยู่ แล้วกด "ส่งการแจ้งเตือน" (ขึ้นในกระดิ่งของ TK-Academic และเด้งที่เครื่องที่เปิดการแจ้งเตือนไว้)</div>
      <div class="tbl-wrap"><table class="tbl" id="at"><thead><tr><th style="width:52px"><label class="pk-l"><input type="checkbox" id="pa" aria-label="เลือกทุกคนที่แสดงอยู่"></label></th><th>ชื่อ</th><th>บทบาท (Student Life)</th><th>ผู้ดูแล TK-Academic</th></tr></thead><tbody>
      ${(list || []).map((u) => `<tr data-s="${esc(((u.name || '') + ' ' + (u.email || '')).toLowerCase())}" data-a="${u.acad ? 1 : ''}"><td><label class="pk-l"><input type="checkbox" data-p="${esc(u.id)}" aria-label="เลือก ${esc(u.name || u.email)}"></label></td><td>${esc(u.name || u.email)}<div class="muted small">${esc(u.email || '')}</div></td><td>${esc(u.role)}</td>
        <td>${`<label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" data-u="${esc(u.id)}" ${u.acad ? 'checked' : ''} ${u.acad && u.id === me ? 'disabled title="เอาสิทธิ์ของตัวเองออกไม่ได้"' : u.acad && u.locked ? 'disabled title="เอาสิทธิ์ของบัญชีนี้ออกไม่ได้"' : ''}> ผู้ดูแล</label>`}</td></tr>`).join('')}</tbody></table></div></div></div>`);
    const shows = (tr) => { const s = $('#af').value.trim().toLowerCase(), only = $('#as').value; return !(s && !tr.dataset.s.includes(s)) && !(only && !tr.dataset.a); };
    const filt = () => UI.filterRows($('#at'), shows);
    // send a notification to the ticked people (all shown = header tick); DB: acad_push_many (THK-Academic admins only)
    const picked = new Set(), sync = () => { $('#pn').textContent = picked.size; $('#pb').hidden = !picked.size; };
    $('#at').addEventListener('change', (e) => {
      if (e.target.id === 'pa') $('#at').querySelectorAll('tbody tr').forEach((tr) => { const c = tr.querySelector('[data-p]'); if (shows(tr)) { c.checked = e.target.checked; picked[c.checked ? 'add' : 'delete'](c.dataset.p); } });
      else if (e.target.dataset.p) picked[e.target.checked ? 'add' : 'delete'](e.target.dataset.p);
      else return;
      sync();
    });
    $('#pclr').addEventListener('click', () => { picked.clear(); $('#at').querySelectorAll('[data-p], #pa').forEach((c) => { c.checked = false; }); sync(); });
    $('#psend').addEventListener('click', () => UI.dialog({ title: 'ส่งการแจ้งเตือน', submitLabel: 'ส่ง',
      body: `<p>ส่งถึง <b>${picked.size}</b> คน · ขึ้นในกระดิ่งของ TK-Academic และเด้งที่เครื่องที่เปิดการแจ้งเตือนของ TK-Academic ไว้</p>
        <div class="field"><label>หัวข้อ <span class="req">*</span></label><input class="input" name="title" required maxlength="80"></div>
        <div class="field"><label>ข้อความ</label><textarea class="input" name="body" rows="3" maxlength="300"></textarea></div>
        <p class="muted small">ไม่ใส่ข้อมูลส่วนตัวของนักเรียนในข้อความ</p>`,
      onSubmit: async (d) => {
        const r = await Store.rpc('acad_push_many', { p_users: [...picked], p_title: d.title, p_body: d.body || '' });
        UI.toast(`ส่งแล้ว ${r.people} คน · เด้งที่เครื่อง ${r.with_device} คน (คนที่เหลือเห็นในกระดิ่งของ TK-Academic)`, 'success');
        $('#pclr').click();
      } }));
    $('#af').addEventListener('input', filt); $('#as').addEventListener('change', filt);
    $('#at').addEventListener('change', async (e) => {
      const c = e.target.closest('[data-u]'); if (!c) return;
      const on = c.checked, name = c.closest('tr').querySelector('td').firstChild.textContent;
      if (!(await UI.confirm(on ? `ให้ ${name} เป็นผู้ดูแล TK-Academic?` : `เอาสิทธิ์ผู้ดูแล TK-Academic ของ ${name} ออก?`, { title: 'ผู้ดูแลเว็บ', tone: on ? 'warn' : 'danger', ok: on ? 'ให้สิทธิ์' : 'เอาสิทธิ์ออก' }))) { c.checked = !on; return; }
      c.disabled = true;
      try { await Store.rpc('acad_admin_set', { p_user: c.dataset.u, p_on: on }); c.closest('tr').dataset.a = on ? '1' : ''; UI.toast(on ? 'ให้สิทธิ์แล้ว' : 'เอาสิทธิ์ออกแล้ว', 'success'); }
      catch (err) { c.checked = !on; UI.toast(err.message, 'error'); } finally { c.disabled = false; }
    });
  }

  function render() {
    if (!Store.profile) return;   // signed out: the sign-in card stays (a link change must not draw a page)
    const h = location.hash.replace(/^#\/?/, ''), [path, qs] = h.split('?'), q = new URLSearchParams(qs || '');
    route = h;
    $('#bell-box').hidden = true;
    try {
      if (path === 'sv/new') return Store.canWrite() ? SV.form() : lock('นิเทศบรรยากาศห้องเรียน', 'ผู้บริหารดูผลได้อย่างเดียว (ผู้ดูแลให้สิทธิ์ "ผู้บริหาร (นิเทศ)" ได้)');
      if (path === 'sv/results') return SV.results(q);
      if (path === 'sv/settings') return Store.isAdmin('sv') ? SV.settings(q) : lock('ตั้งค่านิเทศ', 'เฉพาะผู้ดูแล TK-Academic');
      if (path.startsWith('sv/')) return SV.detail(path.slice(3));
      if (path === 'ns') return NS.page(q);
      if (path === 'lp') return LP.page(q);
      if (path === 'rs') return RS.page(q);
      if (path === 'ev') return EV.page(q);
      if (path === 'fu') return FU.page(q);
      if (path === 'tt') return TT.page(q);
      if (path === 'ol') return OL.page(q);
      if (path === 'mx') return MX.page(q);
      if (path === 'news') return News.newsPage(q);
      if (path === 'cal') return News.calPage(q);
      if (path === 'sub' || path === 'sub/mine' || path.startsWith('sub/leave/')) return SUB.page(q, path);
      if (path.startsWith('sub/form/')) return SUBF.page(path.slice(9));
      if (path === 'admins') return Store.isAdmin() ? admins(q) : lock('ผู้ดูแลเว็บ', 'เฉพาะผู้ดูแล TK-Academic');
      if (path === 'sb' || path.startsWith('sb/')) return window.Sb && Sb.on() ? Sb.route(path.slice(3), q) : lock('งานสารบรรณ', 'งานสารบรรณปิดให้บริการชั่วคราว');
      if (q.get('tab') === 'history') return setPage('หน้าแรก', `${CL.bar(['#/', 'ภาพรวม'], '#/?tab=history', true)}<div style="margin-top:12px">${CL.html('home')}</div>`);
      return Home.render();
    } catch (e) { UI.toast(e.message, 'error'); }
  }

  /* ---- start ---- */
  const GOOGLE_G = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  // dark mode: html.dark (css/academic.css), chosen per device; the inline script in index.html applies it before the first paint
  const themeBtn = () => '<button class="icon-btn theme-btn" data-action="theme" aria-label="โหมดมืด" aria-pressed="false"></button>';
  function syncTheme() {
    const dark = document.documentElement.classList.contains('dark');
    document.querySelectorAll('.theme-btn').forEach((b) => { b.innerHTML = icon(dark ? 'sun' : 'moon'); b.setAttribute('aria-pressed', String(dark)); b.setAttribute('aria-label', dark ? 'โหมดสว่าง' : 'โหมดมืด'); });
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#11151c' : '#2c5a86';
    UI.refreshIcons();
  }
  function signInScreen(msg, stu) {
    stu = stu ?? ls.get('acad-si') === 'stu';
    const g = $('#gate');
    g.hidden = false; document.querySelector('.shell').hidden = true;
    const field = (ic, inner, eye) => `<div class="input-ic">${icon(ic, 'i16')}${inner}${eye ? `<button type="button" class="eye" data-eye aria-label="แสดงรหัสผ่าน">${icon('eye', 'i16')}</button>` : ''}</div>`;
    g.innerHTML = `${themeBtn()}<div class="card" style="max-width:460px;width:100%;margin:auto;padding:28px">
      <div style="text-align:center"><img class="gate-logo" src="img/logo-full.png?v=20261227d" alt="โลโก้ TK Academic" width="220"><h2 style="margin:8px 0 0">TK-Academic</h2><div class="muted">งานวิชาการ · ใช้บัญชีเดียวกับ Student Life</div></div>
      <div class="seg si-tabs" role="tablist" style="display:flex;margin:16px 0 0"><button type="button" class="${stu ? '' : 'on'}" data-si="staff" role="tab" aria-selected="${!stu}">${icon('user-round', 'i16')}ครู / บุคลากร</button><button type="button" class="${stu ? 'on' : ''}" data-si="stu" role="tab" aria-selected="${stu}">${icon('graduation-cap', 'i16')}นักเรียน</button></div>
      ${msg ? `<div class="notice warn" style="margin-top:12px">${esc(msg)}</div>` : ''}
      <form class="login auth-form" id="si-s" novalidate style="margin:16px auto 0"${stu ? '' : ' hidden'}>
      <div class="field"><label>รหัสนักเรียน <span class="req">*</span></label>${field('id-card', `<input class="input" name="sid" required ${UI.numAttrs('sid')}>`)}</div>
      <div class="field"><label>เลขประจำตัวประชาชน <span class="req">*</span></label>${field('lock', `<input class="input" name="cid" required ${UI.numAttrs('cid')}>`)}</div>
      <button class="btn primary" type="submit">เข้าสู่ระบบ ${icon('arrow-right', 'i16')}</button>
      <p class="muted small" style="text-align:center;margin:0">ใช้รหัสเดียวกับการเข้าหน้านักเรียนใน Student Life · นักเรียนสมัครสอบจำลอง ดูข่าวสาร และกลุ่ม LINE ห้องเรียนของตัวเอง</p></form>
      <form class="login auth-form" id="si" novalidate style="margin:16px auto 0"${stu ? ' hidden' : ''}>
      <div class="field"><label>อีเมล <span class="req">*</span></label>${field('mail', '<input class="input" type="email" name="email" required autocomplete="email" placeholder="name@thk.ac.th">')}</div>
      <div class="field"><div class="field-head"><label>รหัสผ่าน <span class="req">*</span></label><a href="../Student-Affairs---Thk/">ลืมรหัสผ่าน?</a></div>${field('lock', '<input class="input" type="password" name="password" required autocomplete="current-password" placeholder="••••••••">', true)}</div>
      <label class="auth-remember" title="ถ้าปิดไว้ จะออกจากระบบเมื่อปิดเบราว์เซอร์ (เหมาะกับเครื่องที่ใช้ร่วมกัน)"><input type="checkbox" name="remember" ${remembers() ? 'checked' : ''}><span class="sw" aria-hidden="true"></span><span>จดจำฉัน 30 วัน</span></label>
      <button class="btn primary" type="submit">เข้าสู่ระบบ ${icon('arrow-right', 'i16')}</button>
      <div class="auth-or"><span>หรือ</span></div>
      <button type="button" class="btn auth-google" id="si-g"><span class="g">${GOOGLE_G}</span><span>เข้าสู่ระบบด้วยบัญชี Google</span></button>
      <p class="muted small" style="text-align:center;margin:0">ยังไม่มีบัญชี / ลืมรหัสผ่าน: ทำที่ <a href="../Student-Affairs---Thk/">Student Life</a> แล้วกลับมาที่หน้านี้</p></form></div>`;
    UI.refreshIcons(); syncTheme();
    g.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', () => {
      const i = b.parentElement.querySelector('input'), show = i.type === 'password';
      i.type = show ? 'text' : 'password'; b.setAttribute('aria-label', show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน');
      b.innerHTML = icon(show ? 'eye-off' : 'eye', 'i16'); UI.refreshIcons();
    }));
    $('#si').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target, b = f.querySelector('button[type=submit]');
      if (!f.checkValidity()) { f.reportValidity(); return; } b.disabled = true;
      ls.set('sa-remember', f.remember.checked ? '1' : '0');
      const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
      b.disabled = false;
      if (error) return UI.toast('อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'error');
      ls.set('sa-login-at', String(Date.now())); boot();
    });
    g.querySelectorAll('[data-si]').forEach((b) => b.addEventListener('click', () => { ls.set('acad-si', b.dataset.si); signInScreen('', b.dataset.si === 'stu'); }));
    $('#si-s').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target, b = f.querySelector('button[type=submit]');
      if (!f.checkValidity()) { f.reportValidity(); return; } b.disabled = true; b.textContent = 'กำลังเข้าสู่ระบบ…';
      try { await studentSignIn(f.sid.value.trim(), f.cid.value.trim().toUpperCase()); ls.set('sa-login-at', String(Date.now())); boot(); }
      catch (err) { b.disabled = false; b.innerHTML = 'เข้าสู่ระบบ ' + icon('arrow-right', 'i16'); UI.refreshIcons(); UI.toast(err.message, 'error'); }
    });
    $('#si-g').addEventListener('click', () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } }));
  }
  // students: the same hidden account as Student Life's นักเรียน tab (edge function parent-activate checks student id + national id)
  async function studentSignIn(studentId, cid) {
    let last;
    for (let n = 0; n < 3; n++) {
      try {
        const res = await fetch(SA_CONFIG.supabaseUrl + '/functions/v1/parent-activate', { method: 'POST', headers: { apikey: SA_CONFIG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ studentId, cid }) });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.token) {
          ls.set('sa-remember', '1');
          const r = await sb.auth.verifyOtp({ token_hash: body.token, type: 'email' });
          if (!r.error) return;
          last = new Error('เข้าสู่ระบบไม่สำเร็จ ลองอีกครั้ง');
        } else if (res.status === 429) throw Object.assign(new Error('ใส่ผิดหลายครั้ง ระบบล็อกไว้ชั่วคราว ลองใหม่ภายหลัง'), { final: true });
        else if (res.status === 403) throw Object.assign(new Error('บัญชีนี้ใช้ไม่ได้ (ไม่ได้อยู่ในสถานะกำลังศึกษา)'), { final: true });
        else if (res.status < 500) throw Object.assign(new Error('รหัสนักเรียนหรือเลขประจำตัวประชาชนไม่ถูกต้อง'), { final: true });
        else last = new Error('ระบบไม่ว่าง ลองอีกครั้ง');
      } catch (e) { if (e.final) throw e; last = last || new Error('เชื่อมต่อไม่ได้ ลองอีกครั้ง'); }
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500));
    }
    throw last;
  }
  // a student / parent account sees only its class LINE link (no staff menu)
  async function studentScreen(p) {
    const g = $('#gate');
    g.hidden = false; document.querySelector('.shell').hidden = true;
    g.innerHTML = `${themeBtn()}<div class="card" style="max-width:520px;width:100%;margin:auto;padding:24px">
      <div style="text-align:center"><img class="gate-logo" src="img/logo-full.png?v=20261227d" alt="โลโก้ TK Academic" width="180"><h2 style="margin:8px 0 0">TK-Academic</h2><div class="muted">ข่าวสาร ศูนย์สอบจำลอง และกลุ่ม LINE ห้องเรียนของฉัน</div></div>
      <div style="margin-top:16px">${window.Push ? Push.slot('แจ้งเมื่อมีข่าวสารและประกาศใหม่สำหรับระดับชั้นของคุณ') : ''}</div>
      <div id="acs-me" style="margin-top:16px">กำลังโหลด…</div>
      <div class="stu-acts"><button type="button" class="btn secondary" id="si-back">${icon('arrow-left', 'i16')}กลับ</button>
        <button type="button" class="btn ghost" id="si-out">${icon('log-out', 'i16')}ออกจากระบบ</button></div></div>`;
    UI.refreshIcons(); syncTheme();
    // กลับ: back to the page that opened this one (TK Life's icon); opened directly = TK Life's address
    $('#si-back').addEventListener('click', () => { if (history.length > 1 && document.referrer) history.back(); else location.href = '../TK-Life/'; });
    $('#si-out').addEventListener('click', () => sb.auth.signOut().then(() => { ls.set('acad-si', 'stu'); location.reload(); }));
    if (window.Push) { Push.register(); Push.fillAll(g); }   // students: TK-Academic news notifications (push_subscribe allows role parent)
    // the same module TK Life loads (js/student-module.js): news + class LINE group, rights decided by the database
    const newsId = () => (/[?&]id=([0-9a-f-]{36})/.exec(location.hash) || [])[1];
    const me = $('#acs-me'), r = await AcadStudent.render(me, { sb, newsId: newsId() });
    if (!r.shown) me.innerHTML = UI.empty('ยังไม่มีข่าวสารหรือกลุ่ม LINE ห้องเรียนสำหรับบัญชีนี้', 'school');
    if (/^#\/mx\b/.test(location.hash)) { const mx = document.getElementById('acs-mx'); if (mx) mx.scrollIntoView({ block: 'start' }); }   // the ศูนย์สอบจำลอง icon in TK Life opens here
    UI.refreshIcons();
    // a news notification tapped while this page is open only changes the hash: open that news now
    studentScreen.me = me;
    if (!studentScreen.hooked) { studentScreen.hooked = true; window.addEventListener('hashchange', () => { const id = newsId(), box = studentScreen.me; if (id && box && box.isConnected) AcadStudent.render(box, { sb, newsId: id }); }); }
  }
  async function boot() {
    // QR on the printed research form: open the PDF at once, signed in or not (edge function research-read)
    const qr = /^#\/rs\?f=([0-9a-f-]{36})$/i.exec(location.hash);
    if (qr) return location.replace(`${SA_CONFIG.supabaseUrl}/functions/v1/research-read?f=${qr[1]}`);
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return signInScreen();
      const uid = session.user.id;
      const [{ data: p, error }, { data: rr }, { data: st }, { data: rooms }, { data: tr }, { data: sr }, { data: sp }, { data: ap }, { data: ma }] = await Promise.all([
        sb.from('profiles').select('id,name,email,role,app_access').eq('id', uid).maybeSingle(),
        sb.from('sv_roles').select('role').eq('user_id', uid),
        sb.from('sv_settings').select('*').eq('id', 1).maybeSingle(),
        sb.from('sv_rooms').select('code,building,name,homes,active').order('code'),
        sb.from('teacher_rooms').select('grade,room').eq('user_id', uid),
        sb.from('ss_roles').select('user_id').eq('user_id', uid),
        sb.from('ss_people').select('dept').eq('user_id', uid).maybeSingle(),
        sb.from('acad_profiles').select('position').eq('user_id', uid).maybeSingle(),
        sb.from('acad_menu_admins').select('menu').eq('user_id', uid)]);
      if (error) throw error;
      if (p && p.role === 'parent') return studentScreen(p);
      if (p && p.role === 'intern') return signInScreen('บัญชีนักศึกษาฝึกประสบการณ์ใช้ได้เฉพาะเว็บ TK HR (student69-debug.github.io/TK-HR)');
      if (!p || ['pending', 'security', 'none'].includes(p.role)) return signInScreen(p && p.role === 'pending' ? 'บัญชีนี้รอผู้ดูแลอนุมัติใน Student Life' : 'ใช้ได้เฉพาะครู / บุคลากรที่อนุมัติแล้ว');
      Store.profile = { ...p, name: p.name || p.email, acad: !!(p.app_access && p.app_access.acad_admin === true), menus: (ma || []).map((x) => x.menu),
        dept: (sp && sp.dept) || '', position: (ap && ap.position) || '' };
      Store.leader = Store.isAdmin('sv') || (rr || []).length > 0;
      Store.arranger = Store.isAdmin('sub') || (sr || []).length > 0;
      Store.settings = st; Store.rooms = rooms || [];
      Store.myHomes = (tr || []).map((t) => `${t.grade}/${t.room}`);
      if (window.Sb) Sb.init({ sb, me: () => ({ id: Store.profile && Store.profile.id, name: Store.profile && Store.profile.name }), site: 'acad', dept: 'acad', base: '#/sb', setPage, render, nav });
      await Promise.all([Store.loadRecent(), Store.loadNotices(), Store.loadSubs(), Store.loadLp(), Store.loadSigns(), Store.loadEv(), window.Sb ? Sb.loadMe() : null]);
      $('#gate').hidden = true; document.querySelector('.shell').hidden = false;
      $('#user-name').textContent = Store.profile.name; syncTheme();
      myAvatar();
      if (window.Push) Push.register(); // installable app + notifications (sw.js)
      render();
    } catch (e) { signInScreen('เชื่อมต่อฐานข้อมูลไม่ได้: ' + (e.message || e)); }
  }
  // the teacher's own profile photo: staff-photos/<id>.jpg, the same file Student Life uses (storage: only the owner writes it); none = the initial
  function myAvatar() { $('#user-av').innerHTML = UI.staffAvatar(Store.profile.id, Store.profile.name); UI.hydratePhotos($('#user-av')); }
  function myPhotoDialog() {
    const u = Store.profile, path = u.id + '.jpg', st = sb.storage.from('staff-photos');
    const after = async (txt) => { Store.forgetUrl('staff-photos', path); myAvatar(); if (!route.split('?')[0]) render(); UI.toast(txt, 'success'); };
    let previewUrl;
    const releasePreview = () => { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null; };
    const d = UI.dialog({ onClose: releasePreview, title: 'รูปโปรไฟล์ของฉัน', size: 'sm', submitLabel: 'บันทึกรูป',
      body: `<div class="my-photo">${UI.staffAvatar(u.id, u.name, 'xl')}<div><b>${esc(u.name)}</b></div></div>
        <div class="field"><label>เลือกรูป (ถ่ายใหม่หรือจากคลังภาพ)</label><input class="input" type="file" name="pic" accept="image/*"></div>
        <div class="muted small">ระบบตัดเป็นสี่เหลี่ยมจัตุรัสตรงกลางภาพ · รูปเดียวกับใน Student Life · บุคลากรในระบบเห็นรูปนี้ (นักเรียน / ผู้ปกครองไม่เห็น) · สำเนาเก็บใน Google Drive ของโรงเรียน</div>
        <button type="button" class="btn ghost" data-my-photo-remove style="margin-top:10px">${icon('trash-2', 'i16')} ลบรูปของฉัน</button>`,
      onSubmit: async (v, form) => {
        const f = form.querySelector('[name=pic]').files[0];
        if (!f) { UI.toast('เลือกรูปก่อน'); return false; }
        const { error } = await st.upload(path, await UI.squareImage(f), { contentType: 'image/jpeg', upsert: true, cacheControl: '60' });
        if (error) throw error;
        Store.driveSync(path, 'staff-photos'); await after('บันทึกรูปโปรไฟล์แล้ว');
      } });
    UI.hydratePhotos(d.form);
    const pic = d.form.querySelector('[name=pic]'), prev = d.form.querySelector('.my-photo .avatar');
    pic.addEventListener('change', () => { const f = pic.files[0]; if (!f) return; let im = prev.querySelector('img'); if (!im) { im = document.createElement('img'); im.className = 'staff-pic'; prev.appendChild(im); } releasePreview(); previewUrl = URL.createObjectURL(f); im.src = previewUrl; });
    d.form.querySelector('[data-my-photo-remove]').addEventListener('click', async () => {
      if (!(await UI.confirm('รูปของคุณจะหายจากระบบ ทั้ง TK-Academic และ Student Life (กลับไปใช้ตัวอักษรแรกของชื่อ)', { title: 'ลบรูปโปรไฟล์?', tone: 'danger', ok: 'ลบรูป' }))) return;
      const { error } = await st.remove([path]);
      if (error) return UI.toast(error.message, 'error');
      d.form.querySelector('[data-close]').click(); await after('ลบรูปโปรไฟล์แล้ว');
    });
  }
  window.addEventListener('hashchange', render);
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (t && t.dataset.action === 'toggle-nav') document.querySelector('.shell').classList.toggle('nav-open');
    if (t && t.dataset.action === 'bell') { e.stopPropagation(); const b = $('#bell-box'); b.hidden = !b.hidden; if (!b.hidden) { bellSeen(false); bell(); b.hidden = false; } return; }
    if (e.target.closest('[data-bell-clear]')) { e.stopPropagation(); bellSeen(true); bell(); $('#bell-box').hidden = false; return; }
    if (t && t.dataset.action === 'theme') { const d = document.documentElement.classList.toggle('dark'); ls.set('acad-theme', d ? 'dark' : 'light'); syncTheme(); return; }
    if (t && t.dataset.action === 'my-photo') { myPhotoDialog(); return; }
    if (t && t.dataset.action === 'logout') { sb.auth.signOut().then(() => location.reload()); return; }
    if (!e.target.closest('.bell-wrap')) $('#bell-box').hidden = true;
  });
  // problems from other people: re-read every 60 s while the tab is shown; redraw only the home page / bell, never a form being filled
  setInterval(async () => {
    if (document.hidden || !Store.profile) return;
    const sig = () => JSON.stringify([Store.recent.map((c) => [c.id, c.status]), Store.notices.map((n) => n.id), Store.subsToday.map((r) => [r.id, r.status, r.sub_user]), Store.lpInbox, Store.signTodo, Store.evTodo, Store.fuTodo, Store.fuBack, Store.fuIn, Store.fuRet, Store.nsTodo, ls.get(bellKey())]), before = sig(), beforeIds = new Set(Store.notices.map((n) => n.id));
    try { await Promise.all([Store.loadRecent(), Store.loadNotices(), Store.loadSubs(), Store.loadLp(), Store.loadSigns(), Store.loadEv()]); } catch (e) { return; }
    if (sig() === before) return;
    // a newer งานสารบรรณ notice (a letter routed to ฝ่ายวิชาการ, a number issued): sb_me again for the menu / bell number
    if (window.Sb && Store.notices.some((n) => /^#\/sb([\/?]|$)/.test(n.url || '') && !beforeIds.has(n.id))) Sb.onNotice();
    if (!route.split('?')[0] && !$('#dialog-root').innerHTML) render(); else bell();
  }, 60000);
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.reload(); });
  window.App = { setPage, render, go: (h) => { location.hash = h; } };
  boot();
})();
