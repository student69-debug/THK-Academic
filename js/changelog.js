/* THK-Academic: ประวัติการเปลี่ยนแปลง ของแต่ละเมนู (owner, 12 Dec 2026: every menu has it, and every new menu / function
   adds a line here in the same change). Newest first is done by the page; add lines anywhere in the menu's list.
   Keys: home = ทั้งเว็บ, sv = นิเทศบรรยากาศห้องเรียน, lp = แผนการสอน, tt = ตารางสอน, sub = จัดสอนแทน, admins = ผู้ดูแลเว็บ. */
(function () {
  const { esc, icon, fmtDate } = UI;
  const LOG = {
    home: [
      ['2026-12-08', 'เปิดใช้เว็บ THK-Academic เข้าสู่ระบบด้วยบัญชีเดียวกับ Student Life'],
      ['2026-12-08', 'ติดตั้งเป็นแอปบนมือถือ / คอมพิวเตอร์ได้ และรับการแจ้งเตือนเด้งบนเครื่อง'],
      ['2026-12-09', 'หน้าเข้าสู่ระบบแบบใหม่ (ช่องมีไอคอน ปุ่มดูรหัสผ่าน จดจำฉัน ปุ่ม Google)'],
      ['2026-12-10', 'หน้าแรกใหม่: การ์ดสรุป กราฟ และตารางสอนแทนวันนี้'],
      ['2026-12-10', 'โหมดมืด (ปุ่มรูปพระจันทร์มุมขวาบน จำไว้ในเครื่อง)'],
      ['2026-12-11', 'หน้าตาแบบ Student Life ในสีของเว็บนี้ ตัวหนังสือใหญ่ขึ้น อ่านง่ายขึ้น'],
      ['2026-12-11', 'มือถือ / แท็บเล็ต: แถบเมนูด้านล่างจอ (หน้าแรก นิเทศ เมนู แจ้งเตือน สอนแทน)'],
      ['2026-12-11', 'กระดิ่ง: เปิดดูแล้วตัวเลขหาย · ปุ่ม "ล้างการแจ้งเตือน" ล้างได้ทุกเครื่อง'],
      ['2026-12-12', 'ทุกเมนูมีแท็บ "ประวัติการเปลี่ยนแปลง"'],
      ['2026-12-12', 'หน้ารายละเอียดใบนิเทศมีแท็บ "ประวัติการเปลี่ยนแปลง" ด้วย'],
      ['2026-12-12', 'แท็บประวัติการเปลี่ยนแปลงมีตาราง "ใคร ทำอะไร เมื่อไร" ของทุกเมนู (เฉพาะผู้ดูแล THK-Academic และผู้บริหาร)'],
      ['2026-12-12', 'ตารางประวัติ: การลบ / เอาออก / ยกเลิก เป็นป้ายสีแดง · บันทึกการแนบและลบไฟล์แผนการสอน'],
      ['2026-12-12', 'เมื่อเว็บมีเวอร์ชันใหม่ ขึ้นแถบ "มีระบบเวอร์ชันใหม่" พร้อมปุ่มโหลดใหม่ (เปิดหน้าใหม่ ๆ โหลดให้เอง)'],
      ['2026-12-12', 'ท้ายเมนูด้านซ้ายเป็น "พัฒนาโดย : กลุ่มบริหารวิชาการ โรงเรียนธรรมศาสตร์คลองหลวงวิทยาคม" พร้อมที่อยู่โรงเรียน'],
      ['2026-12-12', 'การแจ้งเตือนของ THK-Academic อยู่ในกระดิ่งของ THK-Academic เท่านั้น ไม่ไปขึ้นในเว็บ Student Life'],
      ['2026-12-12', 'มุมขวาบนแสดงรูปโปรไฟล์ของครูข้างชื่อ (ไม่มีรูป = อักษรแรกของชื่อ)'],
      ['2026-12-12', 'กดรูปมุมขวาบนเพื่อเปลี่ยนหรือลบรูปโปรไฟล์ได้ (รูปเดียวกับใน Student Life)'],
      ['2026-12-12', 'รูปนิเทศและไฟล์ PDF แผนการสอนเก็บที่ Google Drive ของโรงเรียน (เปิดดูได้เหมือนเดิม อาจช้าลงเล็กน้อย)'],
      ['2026-12-12', 'เมนูใหม่ TK Online Classroom: รวมลิงก์กลุ่ม LINE ของทุกห้อง (เฉพาะครู)'],
      ['2026-12-12', 'หน้าเข้าสู่ระบบมีแท็บ "นักเรียน" นักเรียนเข้าด้วยรหัสนักเรียน + เลขประจำตัวประชาชน แล้วเห็นลิงก์กลุ่ม LINE ห้องของตัวเอง'],
    ],
    sv: [
      ['2026-12-08', 'เปิดเมนูนิเทศห้องเรียน: บันทึกนิเทศ 5 ด้าน แนบรูป ใบรายงาน A4 พิมพ์ / PDF'],
      ['2026-12-08', 'ผลการนิเทศ: การ์ดสรุป กราฟรายด้าน ตัวกรอง ส่งออก Excel'],
      ['2026-12-08', 'พบปัญหา → แจ้งเตือนครูที่ปรึกษาห้องนั้น · ปุ่ม "แก้ไขแล้ว" พร้อมรูป'],
      ['2026-12-08', 'ตั้งค่านิเทศ (ผู้ดูแล): ช่วงเปิดนิเทศ แก้แบบนิเทศ ห้องที่นิเทศ ผู้บริหาร (นิเทศ)'],
      ['2026-12-11', 'เปลี่ยนชื่อเป็น "นิเทศบรรยากาศห้องเรียน" (เมนูและหัวข้อการแจ้งเตือน)'],
      ['2026-12-11', 'ตำแหน่งผู้นิเทศเพิ่ม หัวหน้ากลุ่ม หัวหน้างานนิเทศ หัวหน้าวัดผล'],
    ],
    lp: [
      ['2026-12-12', 'เปิดเมนูแผนการสอน: ครูอัปโหลด PDF ส่งให้ผู้ตรวจของกลุ่มสาระ ผู้ตรวจกดผ่าน / ส่งกลับให้แก้'],
      ['2026-12-12', 'ภาพรวม: สถานะทุกกลุ่มสาระ รายชื่อครู ส่งออก Excel'],
      ['2026-12-12', 'แจ้งเตือนครูที่ยังไม่ส่งก่อนกำหนด 7 / 3 / 1 วัน และวันครบกำหนด (08:00 น.)'],
      ['2026-12-12', 'ส่งภาคเรียนละ 1 ครั้ง และเพิ่ม "บันทึกหลังแผน" (ส่งได้เมื่อแผนผ่านแล้ว)'],
      ['2026-12-12', 'ผู้กำหนดเวลาส่ง: ผู้ดูแลให้สิทธิ์ครูกำหนดวันส่งแผน / บันทึกหลังแผนได้'],
      ['2026-12-12', 'ตั้งผู้ตรวจ: รายชื่อให้เลือกเฉพาะครูในกลุ่มสาระนั้น'],
    ],
    tt: [
      ['2026-12-12', 'ตารางแสดงทุกคาบของวันเหมือนตารางที่พิมพ์ (คาบที่ว่างก็ขึ้นเป็นช่องว่าง) · ตารางสอนตามครูพิมพ์ค้นหาชื่อครูได้'],
      ['2026-12-08', 'เปิดเมนูตารางสอน: ตารางเรียนตามห้อง ตารางสอนตามครู'],
      ['2026-12-08', 'ผู้ดูแลจับคู่ชื่อครูในตารางสอนกับบัญชีครู'],
    ],
    sub: [
      ['2026-12-09', 'เปิดเมนูจัดสอนแทน: บันทึกการลา / ไปราชการ ระบบดึงคาบจากตารางสอน'],
      ['2026-12-09', 'จัดครูแทนอัตโนมัติ หรือเลือกเองจากรายชื่อที่เรียงตามความเหมาะสม · สลับครูแทน'],
      ['2026-12-09', 'รายงานบันทึกข้อความ / ภาระงานสอนแทน พิมพ์และ PDF · เมนู "สอนแทนของฉัน" + แจ้งเตือน'],
      ['2026-12-09', 'กลุ่มสาระของครูนำเข้าจากรายชื่อครู (ครูกลุ่มเดียวกันได้คะแนนเพิ่ม)'],
      ['2026-12-11', 'หน้าต่างบันทึกการลา: เลือกกลุ่มสาระก่อนเลือกครู'],
      ['2026-12-11', 'รายชื่อครูครบทุกคน ครูที่ยังไม่มีตารางสอนมีป้ายบอก และระบบจัดอัตโนมัติจะข้าม'],
    ],
    ol: [
      ['2026-12-12', 'เปิดเมนู TK Online Classroom: ลิงก์กลุ่ม LINE ของทุกห้อง ค้นหาห้อง / ชื่อครูที่ปรึกษา ปุ่มเข้ากลุ่ม คัดลอกลิงก์'],
      ['2026-12-12', 'ครูที่ปรึกษาใส่ / แก้ลิงก์ห้องตัวเองได้ ผู้ดูแลแก้ได้ทุกห้อง ระบบรับเฉพาะลิงก์ https://line.me/'],
      ['2026-12-12', 'บนคอมพิวเตอร์ ปุ่ม "เข้ากลุ่ม" เปิดโปรแกรม LINE PC ทันที (มือถือเปิดแอป LINE ตามปกติ)'],
      ['2026-12-12', 'นักเรียนเข้า THK-Academic ได้ (แท็บ "นักเรียน" รหัสนักเรียน + เลขประจำตัวประชาชน ชุดเดียวกับ Student Life) เห็นเฉพาะลิงก์กลุ่ม LINE ห้องของตัวเอง'],
    ],
    admins: [
      ['2026-12-08', 'เปิดเมนูผู้ดูแลเว็บ: ให้ / เอาสิทธิ์ผู้ดูแล THK-Academic'],
      ['2026-12-08', 'ผู้ดูแล THK-Academic แยกจาก Student Life (ต้องติ๊กในเมนูนี้เท่านั้น)'],
      ['2026-12-12', 'ส่งการแจ้งเตือนถึงครูที่เลือก หรือทุกคนที่แสดงอยู่ (ติ๊กช่องหน้าชื่อ แล้วกด "ส่งการแจ้งเตือน")'],
    ],
  };

  const LABEL = 'ประวัติการเปลี่ยนแปลง';
  // one tab inside a menu's own tab bar
  const tab = (href, on) => `<a href="${esc(href)}" class="${on ? 'on' : ''}">${icon('history', 'i16')}&nbsp;${LABEL}</a>`;
  // a two-tab bar for menus that have no tabs of their own
  const bar = (main, href, on) => `<div class="tabs"><a href="${esc(main[0])}" class="${on ? '' : 'on'}">${esc(main[1])}</a>${tab(href, on)}</div>`;
  function html(key) {
    const by = new Map();
    (LOG[key] || []).forEach(([d, t]) => by.set(d, [...(by.get(d) || []), t]));
    const days = [...by].sort((a, b) => b[0].localeCompare(a[0]));
    const feat = days.length ? `<div class="card-body cl-list">${days.map(([d, ts]) => `<section><h3>${fmtDate(d)}</h3><ul>${ts.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>`).join('')}</div>`
      : `<div class="card-body">${UI.empty('ยังไม่มีประวัติ', 'history')}</div>`;
    // who did what (acad_history): THK-Academic admins + executives only — the database decides, this only hides the card
    const audit = canAudit() ? `<div class="card" id="cl-audit" data-menu="${esc(key)}" style="margin-bottom:16px"><div class="card-head"><h3>ประวัติการเปลี่ยนแปลง · ${esc(key === 'home' ? 'ทุกเมนู' : MENU[key] || key)}</h3>
        <input class="input cl-q" type="search" placeholder="ค้นหาชื่อ / การกระทำ / รายละเอียด" aria-label="ค้นหาประวัติ"></div><div class="cl-audit-body card-body">กำลังโหลด…</div></div>` : '';
    return `${audit}<div class="card"><div class="card-head"><h3>${icon('sparkles')} ฟีเจอร์ใหม่${key === 'home' ? 'ของเว็บ' : 'ของเมนูนี้'}</h3></div>${feat}</div>`;
  }

  const MENU = { sv: 'นิเทศบรรยากาศห้องเรียน', lp: 'แผนการสอน', tt: 'ตารางสอน', sub: 'จัดสอนแทน', ol: 'TK Online Classroom', admins: 'ผู้ดูแลเว็บ' };
  const canAudit = () => window.Store && (Store.isAdmin() || Store.isExec());
  const when = (ts) => { const d = new Date(Date.parse(ts) + 7 * 36e5).toISOString(); return `${fmtDate(d.slice(0, 10))} · ${d.slice(11, 16)} น.`; };
  // table of acad_history rows (newest first); key 'home' = every menu with a เมนู column
  function auditTable(rows, key) {
    if (!rows.length) return UI.empty('ยังไม่มีรายการ', 'history');
    const all = key === 'home';
    return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>เมื่อ</th><th>ผู้แก้ไข</th>${all ? '<th>เมนู</th>' : ''}<th>การกระทำ</th><th>รายละเอียด</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td style="white-space:nowrap">${when(r.at)}</td><td>${esc(r.by_name || 'ระบบ')}</td>${all ? `<td>${esc(MENU[r.menu] || r.menu)}</td>` : ''}
        <td><span class="badge ${/ลบ|เอาออก|เอาสิทธิ์ออก|ยกเลิก/.test(r.action + ' ' + (r.detail || '').slice(0, 14)) ? 'b-danger' : 'b-neutral'}">${esc(r.action)}</span></td><td>${esc(r.detail || '')}</td></tr>`).join('')}</tbody></table></div>`;
  }
  async function fill() {
    const box = document.getElementById('cl-audit'); if (!box || box.dataset.done) return;
    box.dataset.done = '1';
    const key = box.dataset.menu, body = box.querySelector('.cl-audit-body');
    let q = Store.sb.from('acad_history').select('at,menu,by_name,action,detail').order('at', { ascending: false }).limit(1000);
    if (key !== 'home') q = q.eq('menu', key);
    const { data, error } = await q;
    if (error) { body.innerHTML = UI.empty('โหลดไม่สำเร็จ: ' + esc(error.message), 'triangle-alert'); return; }
    const draw = () => {
      const s = box.querySelector('.cl-q').value.trim().toLowerCase();
      body.innerHTML = auditTable(s ? data.filter((r) => [r.by_name, r.action, r.detail].join(' ').toLowerCase().includes(s)) : data, key);
      UI.refreshIcons();
    };
    box.querySelector('.cl-q').addEventListener('input', draw);
    draw();
  }
  window.CL = { LOG, tab, bar, html, fill, auditTable };
})();
