/**
 * THK-Academic — เก็บไฟล์ (รูปนิเทศ, PDF แผนการสอน, ไฟล์แนบข่าว) ใน Google Drive ของโรงเรียน และส่งไฟล์กลับให้หน้าเว็บเปิดดู
 * โปรเจกต์ Apps Script ของ THK-Academic เอง (แยกจากของ Student Life)
 *
 * ติดตั้ง (บัญชีเจ้าของโฟลเดอร์ Drive):
 *  1. script.google.com → โปรเจกต์ใหม่ → วางโค้ดนี้แทนของเดิม
 *  2. การตั้งค่าโปรเจกต์ → คุณสมบัติของสคริปต์ (Script properties) เพิ่ม 2 ค่า:
 *       ROOT_ID = รหัสโฟลเดอร์ "เก็บรูปภาพในระบบ" (ส่วนท้ายของลิงก์โฟลเดอร์)
 *       SECRET  = ค่าจาก SQL:  select secret from private.acad_drive_config;
 *  3. เลือกฟังก์ชัน authorize → เรียกใช้ → อนุญาต
 *  4. ทำให้ใช้งานได้ → การทำให้ใช้งานได้รายการใหม่ → เว็บแอป · เรียกใช้ในฐานะ: ฉัน · ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน → คัดลอก URL
 *  5. SQL:  update private.acad_drive_config set script_url = '<URL>' where id = 1;
 * ปลอดภัยเพราะทุกคำขอต้องมี SECRET ซึ่งรู้เฉพาะฐานข้อมูล ไม่มีรหัสใด ๆ อยู่ในโค้ดนี้
 */
function cfg_() {
  const p = PropertiesService.getScriptProperties();
  return { root: p.getProperty('ROOT_ID'), secret: p.getProperty('SECRET') };
}

function doPost(e) {
  try {
    const c = cfg_(), b = JSON.parse(e.postData.contents);
    if (!c.secret || !b || b.secret !== c.secret) return out_({ ok: false, error: 'forbidden' });
    if (b.action === 'ping') return out_({ ok: true, root: DriveApp.getFolderById(c.root).getName() });
    if (b.action === 'get') return get_(b.id);
    if (b.action === 'put') return put_(c.root, b);
    return out_({ ok: false, error: 'action' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

// only files this site put there (description = "<bucket>/<path>" of a THK-Academic bucket)
function get_(id) {
  const f = DriveApp.getFileById(String(id || ''));
  if (!/^(sv-photos|lesson-plans|acad-news|ss-signs)\//.test(f.getDescription() || '')) return out_({ ok: false, error: 'forbidden' });
  const blob = f.getBlob();
  return out_({ ok: true, mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) });
}

function put_(root, b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // two uploads at once must not create the same folder twice
  try {
    let folder = DriveApp.getFolderById(root);
    (b.folders || []).forEach(function (n) {
      n = String(n || '').trim();
      if (!n) return;
      const it = folder.getFoldersByName(n);
      folder = it.hasNext() ? it.next() : folder.createFolder(n);
    });
    // the same source file is stored only once (retries and earlier copies are safe)
    const files = folder.getFiles(), taken = {};
    let maxN = 0;
    while (files.hasNext()) {
      const f = files.next();
      if (f.isTrashed()) continue;
      if (b.source && f.getDescription() === b.source) return out_({ ok: true, id: f.getId(), name: f.getName(), existed: true });
      taken[f.getName()] = f;
      if (b.numbered && f.getName().indexOf(b.name) === 0) {
        const m = f.getName().slice(b.name.length).match(/^(\d+)\./);
        if (m) maxN = Math.max(maxN, Number(m[1]));
      }
    }
    const name = b.numbered ? b.name + (maxN + 1) + '.jpg' : (taken[b.name] ? b.name.replace(/(\.\w+)?$/, '_' + Date.now() + '$1') : b.name);
    const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b.data), b.mime || 'image/jpeg', name));
    if (b.source) file.setDescription(b.source);
    return out_({ ok: true, id: file.getId(), name: name });
  } finally {
    lock.releaseLock();
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** กดรันฟังก์ชันนี้ 1 ครั้งตอนติดตั้ง เพื่อให้ Google ขออนุญาตเข้าถึง Drive */
function authorize() {
  const c = cfg_();
  if (!c.root) throw new Error('ยังไม่ได้ตั้ง ROOT_ID: การตั้งค่าโปรเจกต์ (รูปเฟือง) → คุณสมบัติของสคริปต์ → เพิ่ม ROOT_ID');
  if (!c.secret) throw new Error('ยังไม่ได้ตั้ง SECRET: การตั้งค่าโปรเจกต์ (รูปเฟือง) → คุณสมบัติของสคริปต์ → เพิ่ม SECRET');
  Logger.log('โฟลเดอร์: ' + DriveApp.getFolderById(c.root).getName() + ' · พร้อมใช้งาน');
}
