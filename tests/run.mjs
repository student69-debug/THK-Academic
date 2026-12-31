// node tests/run.mjs — pure helpers of js/supervise.js (no browser, no database)
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ctx = { window: {}, UI: { esc: (s) => String(s), icon: () => '', fmtDate: (s) => s }, console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../js/supervise.js', import.meta.url), 'utf8'), ctx);
const { togglePick, statusOf, formErrors, summary } = ctx.SV._test;
ctx.UI = { ...ctx.UI, esc: (s) => String(s).replace(/</g, '&lt;') };  // timetable.js reads esc when loaded
vm.runInContext(fs.readFileSync(new URL('../js/timetable.js', import.meta.url), 'utf8'), ctx);

const light = { id: 'light', title: 'แสง', options: [
  { id: 'l1', label: 'สว่างดี', ok: true, all: true }, { id: 'l2', label: 'หลอดไฟขาด', ok: false, count_unit: 'หลอด' },
  { id: 'l3', label: 'สวิตช์ชำรุด', ok: false }, { id: 'lx', label: 'อื่น ๆ', ok: false, other: true }] };
const media = { id: 'media', title: 'สื่อ', options: [{ id: 'm1', label: 'ทีวีใช้ได้', ok: true }, { id: 'm2', label: 'ทีวีเสีย', ok: false }, { id: 'm4', label: 'กระดานดี', ok: true }] };
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('togglePick: the all-fine option clears the problems, a problem clears all-fine', () => {
  let p = togglePick(light, {}, 'l2'); p = togglePick(light, p, 'l3');
  assert.deepEqual(Object.keys(p).sort(), ['l2', 'l3']);
  p = togglePick(light, p, 'l1'); assert.deepEqual(Object.keys(p), ['l1']);
  p = togglePick(light, p, 'l2'); assert.deepEqual(Object.keys(p), ['l2']);
  p = togglePick(light, p, 'l2'); assert.deepEqual(Object.keys(p), []);
  assert.deepEqual(Object.keys(togglePick(light, {}, 'zz')), []);
});
t('togglePick: several fine options may stand together (no all flag)', () => {
  let p = togglePick(media, {}, 'm1'); p = togglePick(media, p, 'm4');
  assert.deepEqual(Object.keys(p).sort(), ['m1', 'm4']);
});
t('statusOf: any problem pick = open', () => {
  assert.equal(statusOf([{ picks: [{ ok: true }] }, { picks: [{ ok: true }] }]), 'ok');
  assert.equal(statusOf([{ picks: [{ ok: true }] }, { picks: [{ ok: false }] }]), 'open');
});
t('formErrors: every aspect ticked, count 1–99 when a unit, other text required', () => {
  assert.equal(formErrors([light, media], { light: { l1: {} } }).length, 1);
  assert.ok(formErrors([light], { light: { l2: {} } })[0].includes('จำนวน'));
  assert.ok(formErrors([light], { light: { l2: { count: 0 } } })[0].includes('จำนวน'));
  assert.ok(formErrors([light], { light: { l2: { count: 100 } } })[0].includes('จำนวน'));
  assert.equal(formErrors([light], { light: { l2: { count: 3 } } }).length, 0);
  assert.ok(formErrors([light], { light: { lx: { other: '  ' } } })[0].includes('อื่น'));
  assert.equal(formErrors([light], { light: { lx: { other: 'ม่านขาด' } } }).length, 0);
});
t('summary: per aspect counts and broken totals, cancelled left out', () => {
  const c = (room, status, items) => ({ room_code: room, status, items });
  const s = summary([
    c('247', 'open', [{ id: 'light', ok: false, picks: [{ label: 'หลอดไฟขาด', ok: false, count: 2, unit: 'หลอด' }] }]),
    c('246', 'fixed', [{ id: 'light', ok: false, picks: [{ label: 'หลอดไฟขาด', ok: false, count: 1, unit: 'หลอด' }] }]),
    c('245', 'ok', [{ id: 'light', ok: true, picks: [{ label: 'สว่างดี', ok: true }] }]),
    c('244', 'cancelled', [{ id: 'light', ok: false, picks: [{ label: 'หลอดไฟขาด', ok: false, count: 9, unit: 'หลอด' }] }]),
  ], [light]);
  assert.deepEqual([s.aspects[0].ok, s.aspects[0].bad], [1, 2]);
  assert.equal(s.broken[0].total, 3);
  assert.equal(s.broken[0].rooms.join(), '247,246');
});
t('no browser pop-ups and no raw confirm/alert in js/', () => {
  for (const f of ['app.js', 'supervise.js', 'timetable.js', 'push.js', 'substitute.js', 'subform.js', 'signpad.js', 'home.js', 'lessonplan.js', 'lpform.js', 'news.js']) assert.ok(!/(^|[^.\w])(confirm|alert|prompt)\(/m.test(fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')), f);
});
t('phone bottom bar: inside the shell, filled by nav(), bell count copied, hidden on computers and in print', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../css/academic.css', import.meta.url), 'utf8');
  assert.ok(/<nav class="tabbar" id="tabbar"[^>]*><\/nav>\s*<\/div>/.test(html), 'tabbar is the last child of .shell (sign-in never shows it)');
  assert.ok(app.includes("$('#tabbar').innerHTML") && app.includes('#tabbar .bell-n') && app.includes('data-action="toggle-nav"'));
  assert.ok(/^\.tabbar\{display:none\}/m.test(css) && css.includes('@media print{.tabbar{display:none!important}}'));
});
t('bell: opening marks lines seen, a line counts again only when it grows, clear button stops the outside closer', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("'acad-bell:'") && app.includes('Math.max(0, lines[k] - (seen[k] || 0))'));
  assert.ok(app.includes('data-bell-clear') && /\[data-bell-clear\]'\)\) \{ e\.stopPropagation\(\); bellSeen\(true\)/.test(app));
  assert.ok(app.indexOf("closest('[data-bell-clear]')") < app.indexOf("closest('.bell-wrap')"), 'clear handled before the outside closer');
  assert.ok(app.includes("sb.rpc('acad_bell_marks')") && app.includes("sb.rpc('acad_bell_mark'") && app.includes("sb.rpc('acad_bell_clear'") && app.includes('if (!Store.bellSync) return;'), 'every device via the DB, per device when the function is missing');
});
t('every css/js/img link of index.html carries the same ?v= stamp', () => {
  const v = [...fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/(?:css|js|img)\/[\w.-]+\?v=(\w+)/g)].map((m) => m[1]);
  assert.ok(v.length >= 8); assert.equal(new Set(v).size, 1);
});
t('timetable name matching: subjects and grades shown after each printed name', () => {
  const m = ctx.TT._test.taughtText([{ teacher: 'ก', subject: 'คณิต พฐ', grade: 2 }, { teacher: 'ก', subject: 'คณิต พฐ', grade: 1 }, { teacher: 'ก', subject: 'คณิต พต', grade: 3 },
    { teacher: 'ข', subject: 'a', grade: 4 }, { teacher: 'ข', subject: 'b', grade: 4 }, { teacher: 'ข', subject: 'c', grade: 4 }, { teacher: 'ข', subject: 'd', grade: 4 }, { teacher: null, subject: 'x', grade: 1 }]);
  assert.equal(m.get('ก'), 'คณิต พฐ, คณิต พต · ม.1–ม.3');
  assert.equal(m.get('ข'), 'a, b, c +1 · ม.4');
  assert.equal(m.size, 2);
});
t('timetable grid: every school-day period (0–9) even when free, later periods only when used, breaks, class vs teacher view, text escaped', () => {
  const P = [0, 1, 2, 3, 10, 11].map((p) => ({ period: p, starts: '08:0' + p + ':00', ends: '08:3' + p + ':00' }));
  const S = [{ day: 1, period: 1, kind: 'class', subject: 'คณิต', teacher: 'ก', place: '247', grade: 1, room: 2 },
    { day: 1, period: 2, kind: 'break' }, { day: 2, period: 1, kind: 'activity', subject: 'ชุมนุม' }];
  const a = ctx.TT._test.grid(S, false, P), b = ctx.TT._test.grid(S, true, P);
  assert.ok(a.includes('>0<div') && a.includes('>3<div') && !a.includes('>10<div'));      // free periods 0 / 3 still shown, unused 10 not
  assert.ok(ctx.TT._test.grid([{ day: 1, period: 10, kind: 'class', subject: 'x' }], false, P).includes('>10<div'));
  assert.ok(a.includes('ครูก') && a.includes('พัก') && a.includes('tt-activity'));
  assert.ok(b.includes('ม.1/2') && !b.includes('ครูก'));
  assert.ok(!ctx.TT._test.grid([{ day: 1, period: 1, kind: 'class', subject: '<x>' }], false, P).includes('<x>'));
  const tsrc = fs.readFileSync(new URL('../js/timetable.js', import.meta.url), 'utf8');   // teacher view adds homeroom-class activities + clubs
  assert.ok(tsrc.includes("rpc('tt_teacher_homerooms'") && tsrc.includes("HR_ACT = ['ลส.นน.', 'ประชุมระดับ', 'ชุมนุม']") && tsrc.includes('taken.has(k)'));
  assert.ok(ctx.TT._test.grid([{ day: 1, period: 0, kind: 'homeroom', grade: 2, room: 1 }], true, P).includes('ม.2/1'));
});
t('timetable of a week: swaps / substitutions laid over the master timetable from the partner\'s signature, รออนุมัติ until approved', () => {
  const { overlay, weekOf } = ctx.TT._test;
  const w = weekOf('2026-12-23');   // a Wednesday
  assert.equal(w.join(','), '2026-12-21,2026-12-22,2026-12-23,2026-12-24,2026-12-25');
  const base = [{ day: 1, period: 5, kind: 'class', subject: 'วิทยาการคำนวณ', teacher: 'หนึ่ง', grade: 2, room: 1 },
    { day: 3, period: 3, kind: 'class', subject: 'คณิต', teacher: 'สมชาย', grade: 2, room: 1 }];
  const sw = { status: 'assigned', kind: 'swap', need_sign: true, signed_at: 'x', flow: 'published', form: true, day: '2026-12-21', period: 5, grade: 2, room: 1,
    subject: 'วิทยาการคำนวณ', orig_user: 'u1', orig_name: 'ครูหนึ่ง', sub_user: 'u2', sub_name: '<ครูสมชาย>', swap_day: '2026-12-23', swap_period: 3, swap_grade: 2, swap_room: 1, swap_subject: 'คณิต', swap_place: '245' };
  const at = (rows, d, p) => rows.find((r) => r.day === d && r.period === p);
  const c = overlay(base, [sw], w, { g: 2, r: 1 });
  assert.equal(at(c, 1, 5).subject, 'คณิต'); assert.equal(at(c, 1, 5).who, '<ครูสมชาย>'); assert.equal(at(c, 1, 5).st, 'รออนุมัติ');
  assert.equal(at(c, 3, 3).subject, 'วิทยาการคำนวณ'); assert.equal(at(c, 3, 3).who, 'ครูหนึ่ง');
  const one = overlay(base.slice(0, 1), [sw], w, { uids: new Set(['u1']) });
  assert.ok(at(one, 1, 5).away && at(one, 3, 3).subject === 'วิทยาการคำนวณ' && !at(one, 3, 3).away && at(one, 3, 3).place === '245');
  const two = overlay(base.slice(1), [sw], w, { uids: new Set(['u2']) });
  assert.ok(at(two, 3, 3).away && at(two, 1, 5).subject === 'คณิต');
  assert.equal(overlay(base, [{ ...sw, signed_at: null }], w, { g: 2, r: 1 })[0].chg, undefined, 'not shown before the partner signs');
  assert.equal(at(overlay(base, [{ ...sw, flow: 'signed' }], w, { g: 2, r: 1 }), 1, 5).st, 'อนุมัติแล้ว');
  assert.equal(overlay(base, [{ ...sw, day: '2027-01-04', swap_day: '2027-01-06' }], w, { g: 2, r: 1 })[0].chg, undefined, 'other week ignored');
  ctx.TT._test.grid([], false, []);   // reset periods
  const P = [1, 3, 5].map((p) => ({ period: p, starts: '08:00', ends: '09:00' }));
  const html = ctx.TT._test.grid(c, false, P, w);
  assert.ok(html.includes('tt-chg wait') && html.includes('แลกคาบ') && !html.includes('<ครูสมชาย>'), 'badge drawn, names escaped');
  const sf = fs.readFileSync(new URL('../js/subform.js', import.meta.url), 'utf8');
  assert.ok(/data-ssf-reject/.test(sf) && /p_role: 'row', p_item: x\.id, p_decision: 'deny'/.test(sf), 'partner refuse button calls ss_sign deny');
});
t('installable app: own cache names (one origin with Student Life), manifest icons exist, devices saved as academic', () => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes("'thk-acad-badge'") && sw.includes("'thk-acad-static'") && !/'sa-(badge|static)'/.test(sw));
  assert.ok(sw.includes(String.raw`/^#\//.test(d.url)`));   // only #/ routes are opened
  const m = JSON.parse(fs.readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(m.scope, './');
  for (const i of m.icons) assert.ok(fs.existsSync(new URL('../' + i.src.split('?')[0], import.meta.url)), i.src);
  assert.ok(fs.readFileSync(new URL('../js/push.js', import.meta.url), 'utf8').includes("p_app: 'academic'"));
});
vm.runInContext(fs.readFileSync(new URL('../js/substitute.js', import.meta.url), 'utf8'), ctx);
t('จัดสอนแทน: candidate tags follow the sample wording, busy shows only its reason', () => {
  const tagsOf = (c) => JSON.parse(JSON.stringify(ctx.SUB._test.tagsOf(c)));  // arrays from the vm context
  const f = tagsOf({ busy: '', daily: 1, total: 0, same_dept: true }).map((x) => x.text);
  assert.deepEqual(f, ['ครูว่างคาบนี้', 'ชั่วโมงสอนน้อย (1 คาบ/วัน)', 'กลุ่มสาระเดียวกัน', 'ยังไม่เคยสอนแทน']);
  assert.deepEqual(tagsOf({ busy: '', daily: 4, total: 3, same_dept: false }).map((x) => x.text), ['ครูว่างคาบนี้', 'สอนวันนี้ 4 คาบ', 'สอนแทนสะสม 3 คาบ']);
  assert.deepEqual(tagsOf({ busy: '', daily: 0, total: 0, same_dept: true, tt: false }).map((x) => x.text), ['ยังไม่มีตารางสอนในระบบ · ตรวจเองว่าว่าง', 'กลุ่มสาระเดียวกัน', 'ยังไม่เคยสอนแทน'], 'no timetable: never shown as free');
  assert.deepEqual(tagsOf({ busy: 'class', daily: 5, total: 0 }).map((x) => x.text), ['ติดสอนตามตารางคาบนี้']);
});
t('จัดสอนแทน: per-teacher counts only assigned rows; printed day sheet escapes text', () => {
  const { perTeacher, daySheet } = ctx.SUB._test;
  const rows = [{ status: 'assigned', sub_name: 'ข' }, { status: 'assigned', sub_name: 'ก' }, { status: 'assigned', sub_name: 'ข' }, { status: 'waiting', sub_name: null }, { status: 'none', sub_name: null }];
  assert.deepEqual(JSON.parse(JSON.stringify(perTeacher(rows))), [{ name: 'ข', n: 2 }, { name: 'ก', n: 1 }]);
  const html = daySheet('2026-12-14', [{ period: 1, grade: 1, room: 2, subject: '<b>x</b>', orig_name: 'ค', status: 'none', note: '<i>' }], [{ period: 1, starts: '08:30:00', ends: '09:20:00' }]);
  assert.ok(!html.includes('<b>x</b>') && !html.includes('<i>') && html.includes('คาบ 1 (08:30–09:20)') && html.includes('ไม่จัดครูแทน'));
});
t('จัดสอนแทน: choice text for สอนแทน / แลกคาบ / ไม่จัด / รอจัด (escaped) and the "nobody fits" reasons', () => {
  const { choiceText, reasonText } = ctx.SUB._test;
  assert.ok(!choiceText({ status: 'assigned', kind: 'sub', sub_name: '<b>' }).includes('<b>'));
  const s = choiceText({ status: 'assigned', kind: 'swap', sub_name: 'ข', swap_day: '2026-12-22', swap_period: 3, swap_subject: 'คณิต' });
  assert.ok(s.startsWith('แลกกับ ข · ') && s.includes('คาบ 3') && s.includes('คณิต'));
  assert.equal(choiceText({ status: 'none', kind: 'none', note: 'ใบงาน' }), 'ไม่จัด: ใบงาน');
  assert.equal(choiceText({ status: 'waiting' }), 'รอจัด');
  const r = reasonText({ same: { total: 8, free: 0, class: 6, leave: 1, sub: 1, swap: 0 }, other: { free: 0, total: 40 }, swap: { teachers: 5, options: 0 } });
  assert.ok(r.includes('ติดสอน 6') && r.includes('แลกคาบ') && r.includes('กลุ่มอื่นว่าง 0'));
});
t('สอนแทนของฉัน: covers + the classes the leave teacher takes back through a swap, each on its own day', () => {
  const { myRows } = ctx.SUB._test;
  const rows = [{ id: 'a', day: '2026-12-21', period: 2, grade: 1, room: 1, subject: 'คณิต', status: 'assigned', kind: 'sub', sub_user: 'me', orig_user: 'x', orig_name: 'ครูลา' },
    { id: 'b', day: '2026-12-21', period: 3, grade: 2, room: 4, subject: 'ไทย', status: 'assigned', kind: 'swap', sub_user: 'y', orig_user: 'me', orig_name: 'ฉัน', sub_name: 'ครูวาย',
      swap_day: '2026-12-23', swap_period: 5, swap_grade: 2, swap_room: 4, swap_subject: 'สังคม' },
    { id: 'c', day: '2026-12-22', period: 1, grade: 3, room: 1, status: 'waiting', sub_user: null, orig_user: 'z' }];
  const m = JSON.parse(JSON.stringify(myRows(rows, 'me')));
  assert.equal(m.length, 2);
  assert.deepEqual(m.map((r) => [r.day, r.period, r.subject]), [['2026-12-21', 2, 'คณิต'], ['2026-12-23', 5, 'สังคม']]);
  assert.ok(m[1].note.includes('แลกคาบ') && m[1].note.includes('ครูวาย'));
  assert.equal(JSON.parse(JSON.stringify(ctx.SUB._test.dayRows(rows, '2026-12-23'))).length, 0, 'a swap row stays on its own day in the day table');
});
vm.runInContext(fs.readFileSync(new URL('../js/subform.js', import.meta.url), 'utf8'), ctx);
t('แบบจัดสอนแทน: pages by day count (2 = page 1, 3 = page 2, 4 = page 1 twice), every period row printed, text escaped', () => {
  const { sizes, layoutOf, sheet } = ctx.SUBF._test;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((n) => JSON.parse(JSON.stringify(sizes(n)))), [[1], [2], [3], [2, 2], [3, 2], [3, 3], [3, 2, 2]]);
  assert.deepEqual([1, 2, 3].map(layoutOf), [1, 1, 2]);
  const item = (p, day, x) => ({ id: 'i' + p + day, day, period: p, grade: 1, room: 2, subject: '<b>วิชา</b>', starts: '08:30', ends: '09:20', status: 'assigned', kind: 'sub', sub_name: '<i>ครู</i>', ...x });
  const form = { leave: { name: '<s>ผู้ลา</s>', dept: 'คณิตศาสตร์', subject_kind: 'personal', from_date: '2026-12-21', to_date: '2026-12-24', days: 4, ways: ['sub'], position: 'ครู', rank: '' },
    items: [1, 2, 3, 4, 5, 6, 7].map((p) => item(p, '2026-12-21')).concat([item(1, '2026-12-22', { kind: 'swap', swap_day: '2026-12-25', swap_period: 4 }), item(2, '2026-12-23'), item(3, '2026-12-24')]),
    signs: [], heads: [], deputy: { name: 'นายยุทธนา กองโค' } };
  const h = sheet(form, new Map());
  assert.equal((h.match(/class="ssf-page"/g) || []).length, 2, 'four days = two pages');
  assert.equal((h.match(/class="ssf-row"/g) || []).length, 10, 'every period has its row (7 on the first day)');
  assert.ok(!h.includes('<b>วิชา</b>') && !h.includes('<i>ครู</i>') && !h.includes('<s>ผู้ลา</s>'));
  assert.ok(h.includes('นายยุทธนา กองโค') && h.includes('ปีการศึกษา ๒๕๖๙'));
  const one = sheet({ ...form, leave: { ...form.leave, to_date: '2026-12-21', days: 1 } }, new Map());
  assert.equal((one.match(/class="ssf-t[ "]/g) || []).length, 2, 'a one-day form prints the paper\'s two day tables, the second empty');
  assert.ok(one.includes('วัน........... ที่'));
  assert.ok(sheet({ ...form, heads: ['<u>หัวหน้า</u>'] }, new Map()).includes('&lt;u>หัวหน้า&lt;/u>'), 'the head of the กลุ่มสาระ is printed under the head line (escaped) before signing');
  assert.ok(one.includes('ครูผู้รับสอนแทน') && !one.includes('วันที่แลกคาบ'), 'sub only: no swap columns');
  assert.ok(fs.readFileSync(new URL('../js/subform.js', import.meta.url), 'utf8').includes('p_rev: l.rev'), 'signing sends the form revision it shows');
  const sj = fs.readFileSync(new URL('../js/substitute.js', import.meta.url), 'utf8');
  assert.ok(sj.includes("self ? Store.profile.id : v.user_id") && sj.includes("l.user_id !== Store.profile.id") && sj.includes("['leaves', arranger() ? 'การลา / ไปราชการ' : 'การลาของฉัน']"),
    'every teacher records / arranges only own leave (the database refuses others)');
});
vm.runInContext(fs.readFileSync(new URL('../js/home.js', import.meta.url), 'utf8'), ctx);
t('หน้าแรก: checks per week (Monday weeks, cancelled left out) and rooms done', () => {
  const { weekCounts, roomsDone } = ctx.Home._test;
  const c = [{ at_date: '2026-12-10', status: 'ok', room_code: 'A' }, { at_date: '2026-12-08', status: 'open', room_code: 'A' },
    { at_date: '2026-12-07', status: 'cancelled', room_code: 'B' }, { at_date: '2026-12-06', status: 'fixed', room_code: 'C' }, { at_date: '2026-10-01', status: 'ok', room_code: 'D' }];
  const w = JSON.parse(JSON.stringify(weekCounts(c, '2026-12-10')));
  assert.equal(w.length, 8); assert.equal(w[7].from, '2026-12-07'); assert.equal(w[7].n, 2); assert.equal(w[6].n, 1);
  assert.equal(w.reduce((a, x) => a + x.n, 0), 3);
  assert.equal(roomsDone(c), 3);
});
t('หน้าแรก: header line แผนก <กลุ่มสาระ> - <ตำแหน่ง>, executives = ผู้บริหาร; position dialog calls the own-row RPC', () => {
  const { roleLine } = ctx.Home._test;
  assert.equal(roleLine({ role: 'teacher', dept: 'คณิตศาสตร์', position: 'ครูผู้สอน' }), 'แผนก คณิตศาสตร์ - ครูผู้สอน');
  assert.equal(roleLine({ role: 'executive', dept: '', position: 'รองผู้อำนวยการกลุ่มบริหารวิชาการ' }), 'แผนก ผู้บริหาร - รองผู้อำนวยการกลุ่มบริหารวิชาการ');
  assert.equal(roleLine({ role: 'teacher', dept: '', position: '' }), '');
  assert.equal(roleLine({ role: 'teacher', dept: 'ภาษาไทย', position: '' }), 'แผนก ภาษาไทย');
  const src = fs.readFileSync(new URL('../js/home.js', import.meta.url), 'utf8');
  assert.ok(src.includes("acad_position_set") && src.includes('esc(roleLine(') && src.includes('esc(S.profile.name)'));
  assert.ok(fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').includes("from('acad_profiles')"));
  assert.ok(src.includes('class="hs"') && src.includes('prefers-reduced-motion') && src.includes('root.isConnected') && src.includes('News.homeData()'), 'slider: stops with the page, respects reduced motion');
  assert.ok(!src.includes('hm-kpis') && !src.includes('News.homeHtml'), 'old cards replaced');
});
vm.runInContext(fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8'), ctx);
t('แผนการสอน: PDF only, 20 MB, 10 files; send only an editable plan with a file; บันทึกหลังแผน after the plan passes; terms; names escaped', () => {
  const { fileErrors, canSend, canStartPost, late, fileList, terms } = ctx.LP._test, MB = 1048576;
  assert.equal(canStartPost({ status: 'passed' }), true); assert.equal(canStartPost({ status: 'sent' }), false); assert.equal(canStartPost(undefined), false);
  assert.equal(JSON.stringify(terms('2/2569')), JSON.stringify(['2/2569', '1/2569', '2/2568', '1/2568']));
  assert.equal(JSON.stringify(terms('1/2570')), JSON.stringify(['1/2570', '2/2569', '1/2569', '2/2568']));
  assert.ok(fileErrors([{ name: 'a.png', type: 'image/png', size: 1 }])[0].includes('PDF'));
  assert.ok(fileErrors([{ name: 'a.pdf', type: 'application/pdf', size: 21 * MB }])[0].includes('20 MB'));
  assert.ok(fileErrors([{ name: 'a.pdf', type: 'application/pdf', size: 1 }], 10)[0].includes('10 ไฟล์'));
  assert.equal(fileErrors([{ name: 'แผน.PDF', type: '', size: MB }]).length, 0);
  assert.equal(canSend({ status: 'draft', files: [] }), false);
  assert.equal(canSend({ status: 'returned', files: [{}] }), true);
  assert.equal(canSend({ status: 'passed', files: [{}] }), false);
  assert.equal(canSend({ status: 'sent', files: [{}] }), false);
  assert.equal(late({ sent_at: '2026-06-01T03:00:00Z' }, '2026-05-31'), true);
  assert.equal(late({ sent_at: '2026-05-30T03:00:00Z' }, '2026-05-31'), false);
  assert.equal(late(null, null), false);
  assert.ok(!fileList({ files: [{ path: 'x/a.pdf', name: '<b>x</b>.pdf', size: 1 }] }, false).includes('<b>'));
});
t('แผนการสอน: menu, route and bell lines are wired in app.js', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("a('lp', 'file-text', 'แผนการสอน')") && app.includes("if (path === 'lp') return LP.page(q);"));
  assert.ok(app.includes("rpc('lp_inbox')") && app.includes('lines.lp = lpWait') && app.includes('Store.loadLp(), Store.loadSigns()'));
  const lp = fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8');
  assert.ok(lp.includes("isManager() ? [['settings'") && lp.includes("Store.isAdmin('lp') ? settingsPage() : duePage()") && lp.includes("rpc('lp_due_save'") && lp.includes("rpc('lp_manager_set'"), 'ผู้กำหนดเวลาส่ง: due dates only');
});
vm.runInContext(fs.readFileSync(new URL('../js/research.js', import.meta.url), 'utf8'), ctx);
t('วิจัยในชั้นเรียน: item scores within the max, total, average of judges, groups, report escaped, wired in', () => {
  const { maxOf, scoreErrors, sumItems, avg, groupBy, sheet } = ctx.RS._test;
  const rub = [{ id: 'a', label: 'ชื่อเรื่อง', max: 10 }, { id: 'b', label: 'วิธีวิจัย', max: 20 }];
  assert.equal(maxOf(rub), 30);
  assert.equal(scoreErrors(rub, { a: '8', b: '15.5' }).length, 0);
  assert.ok(scoreErrors(rub, { a: '11', b: '1' })[0].includes('เกินคะแนนเต็ม'));
  assert.ok(scoreErrors(rub, { a: '', b: '1' })[0].includes('ใส่คะแนน'));
  assert.ok(scoreErrors(rub, { a: '-1', b: '1' }).length === 1, 'negative refused');
  assert.equal(sumItems(rub, { a: '8', b: '15.5' }), 23.5);
  assert.equal(avg([23.5, 30]), 26.75); assert.equal(avg([]), null); assert.equal(avg([null, 10]), 10);
  const rows = [{ dept: 'คณิต', status: 'sent', avg: 20 }, { dept: 'คณิต', status: 'sent', avg: 30 }, { dept: 'คณิต', status: 'none', avg: null }, { dept: null, status: 'sent', avg: null }];
  const g = groupBy(rows, (r) => r.dept), m = g.find((x) => x.name === 'คณิต');
  assert.ok(m.all === 3 && m.sent === 2 && m.scored === 2 && m.avg === 25);
  assert.ok(g.some((x) => x.name === 'ยังไม่ระบุกลุ่มสาระ'));
  const h = sheet({ term: '2/2569', rubric: rub }, [{ name: '<b>x</b>', title: '<i>t</i>', dept: 'คณิต', rank: 'ครู', status: 'sent', avg: 20 }], g, '');
  assert.ok(!h.includes('<b>x') && !h.includes('<i>t') && h.includes('คะแนนเต็ม 30'));
  // owner (23 Dec 2026): school form 20 × 5-4-3-2-1, quality levels by percent, printed form with QR
  const { level, formSheet, coverHtml, fileLink } = ctx.RS._test;
  ctx.UI.empty = (s) => s;
  // cover link: Canva only; shipped forms download directly, bucket files through a signed link
  assert(coverHtml({ cover_url: 'https://canva.link/abc' }).includes('href="https://canva.link/abc"'));
  assert(!coverHtml({ cover_url: 'javascript:alert(1)' }).includes('href='));
  assert(fileLink({ path: 'files/research/report-form-2569.docx', name: 'a.docx' }).includes('download=') && fs.existsSync(new URL('../files/research/report-form-2569.docx', import.meta.url)) && fs.existsSync(new URL('../files/research/report-form-2569.pdf', import.meta.url)));
  assert(fileLink({ path: 'forms/x.pdf', name: 'x' }).includes('data-f='));
  const { byJudge } = (ctx.window.RS || ctx.RS)._test, jr = [{ n: 1, judge_id: 'a' }, { n: 2, judge_id: 'b' }, { n: 3, judge_id: null }];
  assert.equal(byJudge(jr, 'a').length, 1); assert.equal(byJudge(jr, '').length, 3);
  const js = sheet({ term: '2/2569', rubric: [] }, [], [], '', '<b>j</b>'); assert.ok(js.includes('ผู้ตรวจ') && !js.includes('<b>j'));
  const one = fs.readFileSync(new URL('../db/migrations/20261224010000_rs_one_judge.sql', import.meta.url), 'utf8');
  assert.ok(one.includes('unique index rs_scores_one_judge on public.rs_scores (work_id)') && one.includes("'PT409'"), 'one judge per work, in the database');
  const bt = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), at = bt.indexOf('research-read?f=');
  assert.ok(at > 0 && at < bt.indexOf('if (!session) return signInScreen();'), 'the QR opens before sign-in');
  assert.equal(level(90, 100).n, 5); assert.equal(level(89.99, 100).n, 4); assert.equal(level(70, 100).n, 3); assert.equal(level(50, 100).n, 2); assert.equal(level(49.9, 100).text, '1 (กำลังพัฒนา)'); assert.equal(level(null, 100), null);
  const r5 = [{ id: 'q1', label: '<b>ข้อ</b>', max: 5 }, { id: 'q2', label: 'ข้อสอง', max: 5 }];
  const fh = formSheet({ term: '2/2569', rubric: r5 }, { id: 'w1', name: '<i>n</i>', title: 'เรื่อง' }, { items: { q1: 5, q2: 4 }, total: 9, note: '<s>x</s>', at: '2026-12-23T03:00:00Z', judge_name: 'กรรมการ' }, '<svg id="qr"></svg>');
  assert.ok(!fh.includes('<b>ข้อ') && !fh.includes('<i>n') && !fh.includes('<s>x') && fh.includes('<svg id="qr">') && fh.includes('&nbsp;5 (ยอดเยี่ยม)&nbsp;') && fh.includes('ระดับคุณภาพ') && !fh.includes('เก็บไว้ที่วิจัยกลุ่มสาระ'));
  assert.equal((fh.match(/✓/g) || []).length, 2 + 1, 'two ticks + the instruction line');
  const mig = fs.readFileSync(new URL('../db/migrations/20261223040000_rs_rubric_2569.sql', import.meta.url), 'utf8');
  assert.equal((mig.match(/^    '/gm) || []).length, 20, 'school rubric = 20 items');
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), rs = fs.readFileSync(new URL('../js/research.js', import.meta.url), 'utf8');
  assert.ok(app.includes("a('rs', 'microscope', 'วิจัยในชั้นเรียน')") && app.includes("if (path === 'rs') return RS.page(q);") && app.includes('|lp|rs|ev|fu|'));
  assert.ok(rs.includes("CL.html('rs')") && !/\.from\('rs_\w+'\)\.(insert|update|delete|upsert)/.test(rs), 'writes only through rs_* functions');
  assert.ok(!/(^|[^.\w])(confirm|alert|prompt)\(/m.test(rs), 'no browser pop-ups');
  const sql = fs.readFileSync(new URL('../db/migrations/20261223010000_classroom_research.sql', import.meta.url), 'utf8');
  assert.ok(/v > \(it->>'max'\)::numeric/.test(sql) && /w\.user_id <> auth\.uid\(\)/.test(sql) && !/'40001'/.test(sql), 'database: max per item, never own work');
});
vm.runInContext(fs.readFileSync(new URL('../js/news.js', import.meta.url), 'utf8'), ctx);
t('ข่าวสาร / ปฏิทิน: Monday-first month grid, multi-day events on every day, month shift across years, writes only through RPCs', () => {
  const { onDay, monthGrid, shiftMonth, monthTh } = (ctx.window.News || ctx.News)._test;
  const g = monthGrid('2026-12');
  assert.equal(g[0][0], ''); assert.equal(g[0][1], '2026-12-01');           // 1 Dec 2026 = Tuesday
  assert.ok(g.every((w) => w.length === 7)); assert.equal(g.flat().filter(Boolean).length, 31);
  assert.equal(monthGrid('2027-02').flat().filter(Boolean).length, 28);
  const ev = [{ id: 'a', start_date: '2026-12-30', end_date: '2027-01-02' }, { id: 'b', start_date: '2026-12-31', end_date: '2026-12-31' }];
  assert.equal(onDay(ev, '2027-01-01').length, 1); assert.equal(onDay(ev, '2026-12-31').length, 2); assert.equal(onDay(ev, '2027-01-03').length, 0);
  assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(monthTh('2026-12'), 'ธันวาคม 2569');
  const { norm } = (ctx.window.News || ctx.News)._test;
  const { audText } = (ctx.window.News || ctx.News)._test;
  assert.equal(audText({ aud_staff: true, aud_grades: [] }), 'ครูและบุคลากร');
  assert.equal(audText({ aud_staff: false, aud_grades: [4, 5, 6] }), 'นักเรียน ม.ปลาย');
  assert.equal(audText({ aud_staff: false, aud_members: true, aud_grades: [] }), 'สมาชิกวิชาการ');
  assert.equal(audText({ aud_staff: true, aud_members: true, aud_grades: [] }), 'ครูและบุคลากร');
  assert.equal(audText({ aud_staff: true, aud_grades: [3, 1, 2] }), 'ครูและบุคลากร · นักเรียน ม.ต้น');
  assert.equal(audText({ aud_staff: false, aud_grades: [1, 2, 3, 4, 5, 6] }), 'นักเรียนทุกระดับ');
  assert.equal(audText({ aud_staff: false, aud_grades: [2, 5] }), 'นักเรียน ม.2 ม.5');
  assert.equal(audText({}), 'ครูและบุคลากร');
  assert.equal(norm('นางสาวกรกมล  มงคล'), 'กรกมลมงคล'); assert.equal(norm('นายธนพล สังข์'), 'ธนพลสังข์'); assert.ok(norm('นางรุ่งตะวัน ส').includes('รุ่งตะวัน'));
  const src = fs.readFileSync(new URL('../js/news.js', import.meta.url), 'utf8');
  for (const k of ["'acad_news_save'", "'acad_news_delete'", "'acad_event_save'", "'acad_event_delete'", "'acad_editor_set'"]) assert.ok(src.includes(k), k);
  assert.ok(!/\.from\('acad_(news|events|editors)'\)\.(insert|update|delete|upsert)/.test(src), 'no direct writes');
  assert.ok(fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').includes("'acad-news'"), 'acad-news goes through acad-drive');
});
vm.runInContext(fs.readFileSync(new URL('../js/changelog.js', import.meta.url), 'utf8'), ctx);
t('ผู้ดูแลแต่ละเมนู: each page asks for its own menu, the database too, only main admins set it', () => {
  const rd = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  for (const [f, m] of Object.entries({ lessonplan: 'lp', mockexam: 'mx', news: 'news', online: 'ol', coach: 'ns', research: 'rs', examval: 'ev', followup: 'fu', substitute: 'sub', supervise: 'sv', timetable: 'tt' })) {
    const calls = rd(`js/${f}.js`).match(/\bS(?:tore)?\.isAdmin\([^)]*\)/g) || [];
    assert.ok(calls.length && calls.every((c) => c.endsWith(`.isAdmin('${m}')`)), f + ' ' + calls);
  }
  const app = rd('js/app.js'), fn = /isAdmin\(menu\) \{ (return .*?;) \}/.exec(app)[1], isAdmin = new Function('menu', fn);
  assert.equal(isAdmin.call({ profile: { acad: false, menus: ['rs'] } }, 'rs'), true); assert.equal(isAdmin.call({ profile: { acad: false, menus: ['rs'] } }, 'tt'), false);
  assert.equal(isAdmin.call({ profile: { acad: false, menus: ['rs'] } }), false); assert.equal(isAdmin.call({ profile: { acad: true } }, 'tt'), true); assert.equal(isAdmin.call({ profile: null }, 'rs'), false);
  assert.ok(app.includes("if (path === 'admins') return Store.isAdmin() ? admins(q)"), 'main admins only');
  const sql = rd('db/migrations/20261224020000_acad_menu_admins.sql');
  assert.ok(/acad_menu_admin_set[\s\S]*?not coalesce\(private\.acad_admin\(\), false\)/.test(sql) && sql.includes('enable row level security') && sql.includes('zz_readonly_guard'));
});
t('ประวัติการเปลี่ยนแปลง: every menu has entries and a history tab; newest date first; text escaped', () => {
  const CL = ctx.window.CL || ctx.CL;
  for (const k of ['home', 'sv', 'ns', 'lp', 'rs', 'ev', 'fu', 'tt', 'sub', 'ol', 'news', 'cal', 'admins']) assert.ok((CL.LOG[k] || []).length && CL.LOG[k].every(([d, x]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && x), k);
  CL.LOG.zz = [['2026-01-01', 'old'], ['2026-12-01', '<b>new</b>']];
  const h = CL.html('zz'); assert.ok(h.indexOf('&lt;b&gt;new') < h.indexOf('old') && !h.includes('<b>new'));
  const src = (f) => fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8');
  for (const [f, k] of [['lessonplan.js', "CL.html('lp')"], ['substitute.js', "CL.html('sub')"], ['timetable.js', "CL.html('tt')"], ['supervise.js', "CL.html('sv')"], ['online.js', "CL.html('ol')"], ['news.js', "CL.html('news')"], ['news.js', "CL.html('cal')"], ['app.js', "CL.html('admins')"], ['app.js', "CL.html('home')"]]) assert.ok(src(f).includes(k), f + ' ' + k);
  assert.ok(src('home.js').includes("CL.bar(['#/', 'ภาพรวม']") && src('supervise.js').includes("CL.bar(['#/sv/new'") && src('supervise.js').includes("CL.bar(['#/sv/' + c.id"));
});
t('ประวัติการเปลี่ยนแปลง: audit table (who / what / when) escaped, เมนู column only on the home page, fill() wired in setPage', () => {
  const CL = ctx.window.CL || ctx.CL;
  const rows = [{ at: '2026-12-12T02:29:00Z', menu: 'lp', by_name: '<i>x</i>', action: 'ผ่าน', detail: '<b>d</b>' }];
  const one = CL.auditTable(rows, 'lp'), all = CL.auditTable(rows, 'home');
  assert.ok(!one.includes('<b>d') && !one.includes('<i>x') && one.includes('09:29') && !one.includes('<th>เมนู</th>') && all.includes('<th>เมนู</th>') && all.includes('แผนการสอน'));
  assert.ok(fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').includes('CL.fill()'));
});

t('TK Online Classroom: room search, LINE link rule like the database, card escapes, menu + route wired', () => {
  vm.runInContext(fs.readFileSync(new URL('../js/online.js', import.meta.url), 'utf8'), ctx);
  const OL = ctx.window.OL || ctx.OL;
  const x = { g: 1, r: 4, adv: ['ครูเอ'] };
  assert.ok(OL.match(x, '1/4') && OL.match(x, 'ม.1/4') && OL.match(x, '4') && !OL.match(x, '1/40') && OL.match(x, 'เอ') && !OL.match(x, 'บี') && OL.match(x, ''));
  assert.ok(OL.okUrl('https://line.me/R/ti/g/AbC_1-2') && !OL.okUrl('http://line.me/x') && !OL.okUrl("https://line.me/x' onclick=1") && !OL.okUrl('javascript:alert(1)') && !OL.okUrl('https://evil.com/line.me/'));
  assert.equal(OL.appHref('https://line.me/R/ti/g/AbC', false), 'line://ti/g/AbC');
  assert.equal(OL.appHref('https://line.me/ti/g2/XyZ?utm=1', false), 'line://ti/g2/XyZ?utm=1');
  assert.equal(OL.appHref('https://line.me/R/ti/g/AbC', true), 'https://line.me/R/ti/g/AbC');
  assert.equal(OL.appHref('https://line.me/other', false), 'https://line.me/other');
  ctx.navigator = { userAgent: 'Windows', maxTouchPoints: 0 };
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../js/online.js', import.meta.url), 'utf8');
  assert.ok(app.includes("a('ol', ") && app.includes("path === 'ol') return OL.page(q)") && app.includes("p.role === 'parent') return studentScreen(p)") && app.includes('AcadStudent.render(me, { sb') && app.includes('/functions/v1/parent-activate') && src.includes("rpc('ol_set'") && src.includes('esc(appHref(x.url') && src.includes('rel="noopener noreferrer"'));
});

// new-version bar: a different ?v= in a fresh index.html → reload once right after opening, else the bar
async function verRun(newV, openedAgo, tried) {
  const store = { 'acad-reloaded-for': tried }, out = { reload: 0, bar: null };
  const body = { appendChild: (el) => { out.bar = el; } };
  const el = () => ({ setAttribute() {}, innerHTML: '', querySelector: () => ({ addEventListener() {} }) });
  const now = Date.now(), c = {
    document: { currentScript: { src: 'js/version.js?v=20261212m' }, body, createElement: el, addEventListener() {}, visibilityState: 'visible' },
    location: { pathname: '/THK-Academic/', reload: () => { out.reload++; } },
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    fetch: async () => ({ ok: true, text: async () => '<script src="js/version.js?v=' + newV + '"></script>' }),
    setInterval() {}, window: {}, Date: { now: () => now + openedAgo },
  };
  c.Date.now = (() => { let first = true; return () => (first ? (first = false, now) : now + openedAgo); })();
  vm.createContext(c); vm.runInContext(fs.readFileSync(new URL('../js/version.js', import.meta.url), 'utf8'), c);
  await new Promise((r) => setTimeout(r, 10));
  return { ...out, store, api: c.window.AcadVersion };
}
const verSame = await verRun('20261212m', 0, null), verEarly = await verRun('20261212z', 0, null), verLate = await verRun('20261212z', 60000, null), verLoop = await verRun('20261212z', 0, '20261212z');
t('new-version bar: same stamp = nothing; new stamp = one reload right after opening, the bar later or after a reload, own sessionStorage key', () => {
  assert.ok(!verSame.reload && !verSame.bar);
  assert.ok(verEarly.reload === 1 && !verEarly.bar && verEarly.store['acad-reloaded-for'] === '20261212z');
  assert.ok(!verLate.reload && verLate.bar && verLate.bar.className === 'update-bar' && verLate.bar.innerHTML.includes('มีระบบเวอร์ชันใหม่'));
  assert.ok(!verLoop.reload && verLoop.bar, 'no reload loop');
  assert.ok(verSame.api && verSame.api.mine === '20261212m');
  assert.ok(/<script src="js\/version\.js\?v=\w+"><\/script>\s*<script src="js\/config\.js/.test(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')), 'version.js loads before the app');
});
t('notifications stay in THK-Academic: the bell reads acad_notices (Student Life notices only as a fallback before the migration)', () => {
  const a = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(a.includes("sb.from('acad_notices')") && a.indexOf("from('acad_notices')") < a.indexOf("from('notices')"));
  const m = fs.readFileSync(new URL('../db/migrations/20261212190000_acad_notices.sql', import.meta.url), 'utf8');
  assert.ok(/if v_acad then\s+insert into public\.acad_notices/.test(m) && /s\.app = case when v_acad then 'academic' else 'life' end/.test(m), 'academic notices never land in Student Life');
});
t('ผู้ดูแลเว็บ: send a notification to ticked people (select-all ticks only the rows shown), through acad_push_many', () => {
  const a = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(a.includes("Store.rpc('acad_push_many'") && a.includes('id="pa"') && a.includes('data-p=') && a.includes('if (shows(tr))'));
  const m = fs.readFileSync(new URL('../db/migrations/20261212200000_acad_push_many.sql', import.meta.url), 'utf8');
  assert.ok(m.includes("private.acad_admin()") && m.includes("'#/academic'") && m.includes("not in ('pending', 'parent', 'security')"));
});
t('top bar: own staff photo next to the name (staffAvatar + hydratePhotos)', () => {
  const a = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), h = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(h.includes('id="user-av"') && a.includes("UI.staffAvatar(Store.profile.id, Store.profile.name)") && a.includes("UI.hydratePhotos($('#user-av'))"));
  assert.ok(h.includes('data-action="my-photo"') && a.includes("action === 'my-photo'") && a.includes("upload(path, await UI.squareImage(f)") && a.includes("const path = u.id + '.jpg'") || a.includes("path = u.id + '.jpg'"), 'change own photo: only <own id>.jpg');
  assert.ok(a.includes("Store.forgetUrl('staff-photos', path)") && a.includes("Store.driveSync(path, 'staff-photos')"));
});
t('files in Google Drive: sv-photos / lesson-plans open through acad-drive (fallback signed link), move after upload, PDFs open on click only', () => {
  const a = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), l = fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8');
  assert.ok(a.includes("ACAD_BUCKETS = ['sv-photos', 'lesson-plans', 'acad-news', 'ss-signs']") && a.includes("'/functions/v1/acad-drive'") && a.includes("action: 'put'") && a.includes('need.push(...miss)'));
  assert.ok(l.includes("window.open('', '_blank')") && !/signedUrls\(BUCKET, links/.test(l));
  const f = fs.readFileSync(new URL('../supabase/functions/acad-drive/index.ts', import.meta.url), 'utf8');
  assert.ok(f.includes('acad_file_read') && f.includes('up !== who.user.id') && /if \(de\) return/.test(f), 'right checked, only the uploader moves, bucket copy kept when the record fails');
});

// student module for TK Life (14 Dec 2026): standalone, acs- classes only, nothing drawn when the database gives nothing
{
  const src = fs.readFileSync(new URL('../js/student-module.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../css/student-module.css', import.meta.url), 'utf8');
  assert.ok(!/\b(UI|Store|App|SA_CONFIG|lucide)\./.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'needs no other TK-Academic file');
  const sels = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').replace(/@keyframes acs-[\w-]+\{/g, '').split('}').map((r) => r.split('{')[0].trim()).filter((r) => r && !r.startsWith('--') && !/^([\d.]+%|from|to)$/.test(r));
  const bad = sels.flatMap((r) => r.split(',')).map((x) => x.trim()).filter((x) => x && !/^(html\.dark )?\.acs/.test(x));
  assert.deepEqual(bad, [], 'every css rule starts with .acs');
  const fakeSb = (news, rooms) => { const q = { select: () => q, order: () => q, limit: async () => ({ data: news, error: null }) };
    return { supabaseUrl: 'x', supabaseKey: 'k', from: () => q, rpc: async () => ({ data: rooms, error: null }), auth: { getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) } }; };
  const c = { console, navigator: { userAgent: 'Windows', maxTouchPoints: 0 }, CSS: { escape: (s) => s }, setTimeout, URL, fetch: async () => ({ ok: false }) };
  c.window = c; vm.createContext(c); vm.runInContext(src, c);
  const el = () => ({ innerHTML: 'x', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
  const e0 = el(), r0 = await c.AcadStudent.render(e0, { sb: fakeSb([], []) });
  assert.ok(r0.shown === 0 && e0.innerHTML === '', 'nothing for this student = empty');
  const e1 = el(), r1 = await c.AcadStudent.render(e1, { sb: fakeSb([{ id: 'n1', at: '2026-12-14T03:00:00Z', title: '<b>t</b>', body: 'b', files: [] }],
    [{ g: 1, r: 4, name: 'x', url: 'https://line.me/R/ti/g/A' }, { g: 1, r: 5, name: 'y', url: 'javascript:alert(1)' }]) });
  assert.ok(r1.shown === 2 && !e1.innerHTML.includes('<b>t') && e1.innerHTML.includes('line://ti/g/A') && !e1.innerHTML.includes('javascript:') && e1.innerHTML.includes('ม.1/5'));
  assert.ok(!/class="(?!acs)[^"]*"/.test(e1.innerHTML), 'only acs- classes in the markup');
  // slider: newest 5 only, pinned label; shortcuts: LINE links only, shortcuts:false leaves the LINE box out
  const many = Array.from({ length: 7 }, (_, k) => ({ id: 'n' + k, at: '2026-12-14T03:00:00Z', title: 't' + k, pinned: k === 0, files: [{ path: 'n' + k + '/a.jpg' }] }));
  const e2 = el(), r2 = await c.AcadStudent.render(e2, { sb: fakeSb(many, [{ g: 1, r: 4, name: 'x', url: 'https://line.me/R/ti/g/A' }]), shortcuts: false });
  assert.ok(r2.shown === 1 && (e2.innerHTML.match(/class="acs-slide"/g) || []).length === 5 && e2.innerHTML.includes('ประกาศสำคัญ') && !e2.innerHTML.includes('LINE'), 'slider 5, no LINE box');
  assert.ok(!/\bsrc=/.test(e2.innerHTML), 'pictures wait for their slide');
  const sc = await c.AcadStudent.shortcuts(fakeSb([], [{ g: 1, r: 4, name: 'x', url: 'https://line.me/R/ti/g/A' }, { g: 1, r: 5, name: 'y', url: 'javascript:alert(1)' }, { g: 2, r: 1, name: 'z', url: null }]));
  assert.ok(sc.length === 1 && sc[0].href === 'line://ti/g/A' && sc[0].id === 'line-1-4' && sc[0].label === 'กลุ่ม LINE ห้องเรียน' && sc[0].svg.startsWith('<svg'), 'shortcuts');
  assert.deepEqual(JSON.parse(JSON.stringify(await c.AcadStudent.shortcuts(fakeSb([], [])))), []);
  n++; console.log('ok', 'student module: standalone, acs- only, empty when nothing, escaped, slider 5, shortcuts');
}
// bell / news / admins fixes (15 Dec 2026, from the AI team review)
t('bell notice links open news / lesson plans; news checks the audience before uploading; admins page leaves "กำลังโหลด…" on error', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), news = fs.readFileSync(new URL('../js/news.js', import.meta.url), 'utf8');
  const m = /const NOTICE_URL = (\/.+\/);/.exec(app); assert.ok(m, 'NOTICE_URL');
  const re = eval(m[1]);
  for (const u of ['#/news?id=1', '#/lp?tab=check', '#/lp', '#/sv/abc', '#/sub/mine', '#/cal', '#/academic']) assert.ok(re.test(u), u);
  for (const u of ['javascript:alert(1)', 'https://x.y', '#/newsx', '#/']) assert.ok(!re.test(u), u);
  assert.ok(app.includes('NOTICE_URL.test(n.url'), 'bell uses it');
  const save = news.slice(news.indexOf('onSubmit: async (v, form)'));
  const iAud = save.indexOf('เลือกผู้เห็นประกาศอย่างน้อย'), iUp = save.indexOf('.upload(');
  assert.ok(iAud >= 0 && iUp >= 0 && iAud < iUp, 'audience check before upload');
  assert.ok(/catch \(e\) \{[\s\S]{0,400}?remove\(added\.map/.test(save), 'failed save takes back uploaded files');
  const sm0 = fs.readFileSync(new URL('../js/student-module.js', import.meta.url), 'utf8');
  assert.ok(sm0.includes('getClientRects().length') && /function read\(sb, n\) \{\s*document\.querySelectorAll\('\.acs-ov'\)/.test(sm0), 'Tab sees the fixed ✕; a new news closes the open overlays');
  const push = fs.readFileSync(new URL('../js/push.js', import.meta.url), 'utf8');
  assert.ok(push.includes("new HashChangeEvent('hashchange')"), 'same link tapped again still routes');
  assert.ok(/const has = okUrl\(/.test(fs.readFileSync(new URL('../js/online.js', import.meta.url), 'utf8')), 'only valid LINE links become links');
  assert.ok(/const gone = before\.filter/.test(save) && /rmErr/.test(save), 'removed files cleaned, remove errors checked');
  // logo pictures named inside js (sign-in, print headers) share one stamp and exist, so a new logo is changed everywhere at once
  const imgStamps = new Set();
  for (const f of fs.readdirSync(new URL('../js/', import.meta.url))) for (const m of fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8').matchAll(/img\/([\w.-]+)\?v=(\w+)/g)) {
    assert.ok(fs.existsSync(new URL('../img/' + m[1], import.meta.url)), f + ' img/' + m[1]); imgStamps.add(m[2]); }
  assert.ok(imgStamps.size === 1, 'one logo stamp in js: ' + [...imgStamps].join(', '));
  const acss = fs.readFileSync(new URL('../css/academic.css', import.meta.url), 'utf8');
  assert.ok(/\.hs-dots button\{flex:none;width:44px;height:44px/.test(acss) && /\.sv-ph button\{[^}]*width:44px;height:44px/.test(acss), 'slider dots and photo ✕ are 44 px');
  assert.ok(/addEventListener\('hashchange'[^\n]*AcadStudent\.render\(box, \{ sb, newsId: id \}\)/.test(app), 'student page opens news from a notification while open');
  assert.ok(/acad_admin_list'\); \} catch \(e\) \{\s*setPage/.test(app) && app.includes('aretry'), 'admins error page');
  // minor items: no double escape in error cards (UI.empty escapes), old blob links freed, Tab kept in the reader, older news fetched by id
  for (const f of ['news.js', 'online.js', 'changelog.js']) assert.ok(!/UI\.empty\([^)]*esc\(/.test(fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8')), f + ' double escape');
  const sm = fs.readFileSync(new URL('../js/student-module.js', import.meta.url), 'utf8'), sv = fs.readFileSync(new URL('../js/supervise.js', import.meta.url), 'utf8');
  assert.ok(app.includes('URL.revokeObjectURL') && sm.includes('URL.revokeObjectURL') && sv.includes('URL.revokeObjectURL'), 'blob links freed');
  assert.ok(sm.includes("e.key !== 'Tab'") && sm.includes(".eq('id', String(opts.newsId))"), 'reader Tab trap + older news');
});
t('fourth team review: lesson-plan files one change at a time, news links, slider focus / touch, one download per file', () => {
  const lp = fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8');
  assert.ok(lp.includes("p: { kind: k, add: up }") && lp.includes("p: { kind: k, remove: [f.path] }"), 'add / remove one change, never the old full list');
  assert.ok(!/files: list \}/.test(lp), 'old whole-list save gone');
  assert.ok(/add\.disabled = true[\s\S]*finally \{ add\.disabled = false; \}/.test(lp), 'file picker locked while uploading');
  assert.ok(/catch \(e\) \{\s*if \(up\.length\)[\s\S]{0,200}remove\(up\.map/.test(lp), 'uploaded files removed when the save fails');
  assert.ok(/const \{ error \} = await Store\.sb\.storage\.from\(BUCKET\)\.remove\(\[f\.path\]\);\s*\/\/[^\n]*\n\s*if \(error\)/.test(lp), 'remove error checked before saying done');
  const sql = fs.readFileSync(new URL('../db/migrations/20261215040000_lp_files_add_remove.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes("for update") && sql.includes("p ? 'add'") && sql.includes("p ? 'remove'") && sql.includes('acad_file_owned'), 'DB adds / removes on the locked row, own files only');
  const nw = fs.readFileSync(new URL('../js/news.js', import.meta.url), 'utf8');
  assert.ok(!nw.includes('!full && canPost()'), 'news opened from a link keeps edit / delete');
  assert.ok(/!newsList\.some\(\(n\) => n\.id === id\)\)[\s\S]{0,200}\.eq\('id', id\)\.maybeSingle\(\)/.test(nw), 'news older than 200 fetched by id');
  const sm = fs.readFileSync(new URL('../js/student-module.js', import.meta.url), 'utf8'), hm = fs.readFileSync(new URL('../js/home.js', import.meta.url), 'utf8');
  const show = (src) => src.slice(src.indexOf('const show = (n) =>'), src.indexOf('};', src.indexOf('const show = (n) =>')));
  assert.ok(!show(sm).includes('innerHTML') && /dots\.children\.length !== all\.length\) dots\.innerHTML/.test(show(hm)), 'dots not redrawn on every turn (focus kept)');
  for (const src of [sm, hm]) assert.ok(/x0 = null; hold = false; \}/.test(src) && src.includes("'touchcancel'"), 'a tap does not stop the slider for good');
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes('fileWait.set(k') && sm.includes('waits.set(path'), 'one download per file at a time');
  const ed = fs.readFileSync(new URL('../supabase/functions/acad-drive/index.ts', import.meta.url), 'utf8');
  assert.ok(ed.includes('"X-Content-Type-Options": "nosniff"') && !ed.includes('out.mime || f.mime') && !ed.includes('file.type || "application/octet-stream"'), 'file type from the name + nosniff');
});
t('closing a replaced dialog cannot dismiss the current form or repeat cleanup', () => {
  const noop = () => {};
  const form = { querySelector: () => null, querySelectorAll: () => [], addEventListener: noop };
  const root = { querySelector: () => form, querySelectorAll: () => [] };
  const document = { getElementById: () => root, addEventListener: noop, removeEventListener: noop,
    body: { classList: { add: noop, remove: noop } } };
  const window = { addEventListener: noop };
  vm.runInNewContext(fs.readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8'),
    { window, document, MutationObserver: class { observe() {} } });
  let released = 0;
  const first = window.UI.dialog({ title: 'first', body: '', onClose: () => released++ });
  const second = window.UI.dialog({ title: '<second>', body: '' });
  assert.equal(released, 1);
  first.close();
  assert.match(root.innerHTML, /&lt;second&gt;/);
  second.close();
  assert.equal(root.innerHTML, '');
  assert.equal(released, 1);
});
t('super admin: the locked admin tick is disabled for other admins (the database refuses anyway)', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(/u\.acad && u\.locked \? 'disabled/.test(app));
});
await (async () => {   // ศูนย์สอบจำลอง (async: shortcuts)
  const src = fs.readFileSync(new URL('../js/student-module.js', import.meta.url), 'utf8');
  const c = { console, navigator: { userAgent: 'Windows', maxTouchPoints: 0 }, setTimeout, URL, fetch: async () => ({ ok: false }), document: {} };
  c.window = c; vm.createContext(c); vm.runInContext(src, c);
  const { mxHtml } = c.AcadStudent._test;
  const today = '2026-12-16', r = (d, extra) => Object.assign({ id: 'x' + d, round: 'm' + d, subject: '<b>S</b>', title: 'T', date: d, s: '14:20', e: '16:00', place: 'ห้อง 351' }, extra);
  const data = { today, intro: '<i>i</i>', kids: [{ sid: '10001', name: '<x>', g: 5, r: 3, rounds: [
      { id: 'o1', subject: 'TGAT', title: 't', date: '2026-12-30', s: '14:20', e: '16:00', place: 'p', seats: 40, taken: 40 },
      { id: 'o2', subject: 'TPAT3', title: 't', date: '2026-12-30', s: '14:20', e: '16:00', place: 'p', seats: 40, taken: 3 }],
    mine: [r('2026-12-18', { status: 'registered' }), r('2026-12-25', { status: 'registered' }), r('2026-12-01', { status: 'confirmed', results: true, attended: true, score: 78, full: 100 }),
      r('2026-12-02', { status: 'confirmed', results: true, attended: false })] }] };
  const h = mxHtml(data, data.kids);
  assert.ok(!h.includes('<b>S') && !h.includes('<i>i') && h.includes('&lt;b&gt;S'), 'escaped');
  assert.equal((h.match(/data-acs-mx="confirm"/g) || []).length, 1, 'confirm button only for the round 2 days away');
  assert.ok(h.includes('กดยืนยันสิทธิ์ได้ตั้งแต่ 2 วันก่อนสอบ'));
  assert.equal((h.match(/data-acs-mx="cancel"/g) || []).length, 2, 'cancel only before the exam day');
  assert.equal((h.match(/data-acs-mx="cert"/g) || []).length, 1, 'certificate only when results are out and the student came');
  assert.ok(h.includes('ที่นั่งเต็ม') && (h.match(/data-acs-mx="reg"/g) || []).length === 1, 'full round has no register button');
  assert.ok(!/class="(?!acs)[^"]*"/.test(h), 'only acs- classes');
  const empty = mxHtml({ today, intro: '', kids: [{ sid: '1', name: 'n', g: 5, r: 1, rounds: [], mine: [] }] }, [{ sid: '1', name: 'n', g: 5, r: 1, rounds: [], mine: [] }]);
  assert.ok(empty.includes('ยังไม่มีรอบที่เปิดรับสมัคร'), 'no open round = a line saying so');
  assert.ok(/Number\(k\.g\) >= 4/.test(src), 'ม.4–ม.6 always see the card');
  assert.ok(/id: 'mx', shortcut: true/.test(src), 'TK Life (shortcuts:false) gets the mock exam as an icon, not the card');
  const sbView = (view) => ({ rpc: async (fn) => ({ data: fn === 'mx_student_view' ? view : [], error: null }) });
  const sc5 = await c.AcadStudent.shortcuts(sbView({ today, kids: [{ sid: '1', g: 5, r: 1, rounds: [{ id: 'o', taken: 3, seats: 40 }, { id: 'f', taken: 40, seats: 40 }], mine: [] }] }));
  assert.ok(sc5.length === 1 && sc5[0].id === 'mx' && /#\/mx$/.test(sc5[0].href) && sc5[0].label === 'ศูนย์สอบจำลอง (1)', 'icon for ม.5 with the open round count');
  const sc2 = await c.AcadStudent.shortcuts(sbView({ today, kids: [{ sid: '1', g: 2, r: 1, rounds: [], mine: [] }] }));
  assert.equal(sc2.length, 0, 'no icon for ม.2 with nothing open');
  assert.ok(!/\.(insert|update|upsert)\(|from\([^)]*\)\.delete\(/.test(src), 'students write only through RPCs');
  const mx = fs.readFileSync(new URL('../js/mockexam.js', import.meta.url), 'utf8'), app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(!/\.(insert|update|delete|upsert)\(/.test(mx), 'staff write only through RPCs');
  assert.ok(/a\('mx', 'graduation-cap', 'ศูนย์สอบจำลอง'\)/.test(app) && /path === 'mx'\) return MX\.page/.test(app) && /\|mx\|/.test(app), 'menu, route, bell link');
  // AI team review fixes (16 Dec 2026)
  assert.ok(!/e\.target\.disabled/.test(mx) && /const btn = e\.currentTarget/.test(mx), 'save buttons lock through currentTarget');
  assert.ok(/<option value="">—<\/option><option value="1"/.test(mx) && /\[tr\.querySelector\('\[data-att\]'\)\.value\] \?\? null/.test(mx), 'attended: not recorded stays empty');
  assert.ok(/const seq = \+\+regsSeq/.test(mx) && /if \(seq !== regsSeq\) return;/.test(mx), 'an older round answer is dropped');
  assert.ok(/mgr = null;/.test(mx), 'manager right read again on every page');
  assert.ok(/pick\.exam_date <= t0 && pick\.full_score != null/.test(mx), 'publish tick only from the exam day with a full score');
  assert.ok(/document\.fonts/.test(src) && /family=Sarabun/.test(src), 'certificate waits for the Thai font');
  // second AI team review
  assert.ok(/validity\.badInput/.test(mx), 'a mistyped score stops the save instead of clearing it');
  assert.ok(/was_att: x\.attended \?\? null, was_score/.test(mx) && /\.filter\(\(r\) => \{ const x = byId\.get/.test(mx), 'only changed rows, each with the loaded values');
  assert.ok(/ถอนประกาศผล\?/.test(mx) && /ยังไม่ได้เลือกมา \/ ไม่มา/.test(mx), 'un-publish asks; publish warns about unmarked students');
  assert.ok(/r\.score !== '' && r\.attended !== true/.test(mx), 'score only for มา (the database checks too)');
  assert.ok(/=== null && msg\) msg\.textContent = 'เบราว์เซอร์กันหน้าต่างใหม่/.test(src), 'blocked certificate window is told');
  assert.ok(/r\.taken < r\.seats && !\(k\.mine/.test(src), 'icon counts only rounds still open to this student');
  for (const m of mx.replace(/UI\.confirm\(`[^`]*`/g, '').matchAll(/\$\{(?:r|x|k)\.(name|title|subject|place|note|student_id)\}/g)) assert.fail('unescaped ' + m[0]);
})(); n++; console.log('ok', 'ศูนย์สอบจำลอง: student part escapes, confirm only 2 days before, cancel / certificate rules, TK Life icon; staff menu, route and writes through mx_* RPCs');
{ // AI team review fixes (17 Dec 2026)
  const rd = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const ui = rd('js/ui.js'), mx = rd('js/mockexam.js'), news = rd('js/news.js'), tt = rd('js/timetable.js'), sm = rd('js/student-module.js');
  assert.ok(/filter\(\(r\) => !r\.classList\.contains\('f-hide'\)\)/.test(ui) && /function filterRows\(t, keep\)/.test(ui) && /filterRows, a11y/.test(ui), 'pager counts only rows the search left');
  for (const f of ['app', 'news', 'substitute', 'supervise', 'timetable']) assert.ok(!/classList\.toggle\('pg-hide'/.test(rd('js/' + f + '.js')), f + ': search boxes use UI.filterRows, not the pager class');
  assert.ok(/tr\.f-hide\{display:none\}|tr\.pg-hide,tr\.f-hide\{display:none\}/.test(rd('css/styles.css')), 'filtered rows hidden');
  assert.ok(/p_was_pub: !!pick\.results_at/.test(mx), 'save sends the publish state it loaded');
  assert.ok(/acad_member_apply/.test(news) && !/acad_member_set/.test(news), 'members: one call');
  assert.ok(/tt_teacher_set_many/.test(tt) && !/for \(const (tr|n) of (rows|sugg)\) \{ try \{ await save/.test(tt), 'timetable names: one call per batch');
  assert.ok(/kind === 'warn' \? 'triangle-alert'/.test(ui), 'warn toast has a warning icon');
  assert.ok(/readOnce\(sb, 'mx_student_view'\)/.test(sm) && !/sb\.rpc\('(mx_student_view|ol_my_class)'\)/.test(sm), 'render + shortcuts share one read');
  for (const f of fs.readdirSync(new URL('../db/migrations/', import.meta.url))) if (!/no_retryable_errcode/.test(f)) assert.ok(!/errcode\s*=\s*'40001'/.test(rd('db/migrations/' + f)), f + ': never 40001 (PostgREST retries it forever)');
} n++; console.log('ok', 'AI team review fixes: search vs pager, stale publish, one-call batches, warn icon, shared student reads, no 40001');
{ // จัดสอนแทน: the teacher confirms + signs, ไม่อนุมัติ goes back (17 Dec 2026)
  const sf = fs.readFileSync(new URL('../js/subform.js', import.meta.url), 'utf8'), su = fs.readFileSync(new URL('../js/substitute.js', import.meta.url), 'utf8');
  assert.ok(/value="deny"/.test(sf) && /p_decision: 'deny'/.test(sf), 'head / deputy can choose ไม่อนุมัติ');
  assert.ok(/ssf-confirm/.test(sf) && /ss_publish[\s\S]{0,300}ss_form[\s\S]{0,600}p_role: 'requester'/.test(sf), 'confirm = publish, then sign with the new revision');
  assert.ok(/esc\(l\.returned_note\)/.test(sf) && /esc\(l\.returned_note\)/.test(su) && /esc\(l\.returned_by/.test(sf), 'the reason is escaped');
  assert.ok(/ss-edit-leave/.test(su) && /ss-cancel-leave/.test(su) && /r\.orig_user === Store\.profile\.id/.test(su), 'the teacher edits / cancels / manages own rows');
} n++; console.log('ok', 'จัดสอนแทน: confirm + sign, ไม่อนุมัติ, teacher manages own leave');
{ // จัดสอนแทน: delete periods (17 Dec 2026)
  const su = fs.readFileSync(new URL('../js/substitute.js', import.meta.url), 'utf8');
  assert.ok(/ss_item_delete/.test(su) && /data-del/.test(su) && /ss-del-day/.test(su), 'one period and the whole day can be deleted');
  assert.ok(/data-pick-del/.test(su) && /ss-del-all/.test(su) && /ss-del-sel/.test(su), 'tick several periods, delete at once');
  assert.ok(/tGroups\[\+v\.t\]/.test(su) && /ลบทั้งวัน \(เลือกครู\)/.test(su), 'whole day of one chosen teacher');
  assert.ok(/const canDel = \(r\) => ar \|\| own\(r\);/.test(su) && /ต้องลงนามใหม่/.test(su), 'also after confirming: the signatures go and the head / deputy sign again');
} n++; console.log('ok', 'จัดสอนแทน: delete one period / the whole day');
{ // จัดสอนแทน: one way per leave (18 Dec 2026)
  const su = fs.readFileSync(new URL('../js/substitute.js', import.meta.url), 'utf8'), m = fs.readFileSync(new URL('../db/migrations/20261218010000_ss_one_way.sql', import.meta.url), 'utf8');
  assert.ok(/'radio'/.test(su) && /'way_worksheet'/.test(su) && /ways: \[v\.way, v\.way_worksheet \? 'worksheet' : ''\]/.test(su), 'จัดสอนแทน / แลกคาบ one-of, ใบงาน extra tick');
  assert.ok(/poolOf\(rows, isSub \? 'sub' : 'swap', w, exc\)/.test(su) && /canSwap = any \|\| w\.includes\('swap'\)/.test(su), 'the choose dialog follows the way');
  const m2 = fs.readFileSync(new URL('../db/migrations/20261218020000_ss_swap_two_weeks.sql', import.meta.url), 'utf8');
  assert.ok(/7 \* g\.g/.test(m2) && /x in \('sub', 'swap'\)/.test(m2), 'swap over two weeks; only sub / swap are one-of');
  assert.ok(/เลือกความประสงค์ได้ 1 แนวทาง/.test(m) && /สอนแทนได้เฉพาะครูกลุ่มสาระเดียวกับครูผู้ลา/.test(m) && /ss_fit_err\(it\.id, 'swap'/.test(m), 'the database checks it too');
  const sf = fs.readFileSync(new URL('../js/subform.js', import.meta.url), 'utf8');
  assert.ok(/WAYLINES\.filter\(\(\[k\]\) => !chosen \|\| ways\.includes\(k\)\)/.test(sf) && /\$\{act\} \$\{d \?/.test(sf), 'the printed sheet shows only the chosen ways');
  assert.ok(/subOnly \? 'ครูผู้รับสอนแทน' : 'ครูผู้รับแลก'/.test(sf) && /subOnly \? '' : '<th>วันที่แลกคาบ<\/th><th>คาบที่<\/th>/.test(sf) && /repeat\(subOnly \? 7 : 10\)/.test(sf), 'sub only: no swap columns, sign column ครูผู้รับสอนแทน');
  assert.ok(/วิชา \/ ห้อง \(คาบที่แลก\)/.test(sf) && /esc\(x\.swap_subject/.test(sf) && /esc\(x\.swap_grade\)/.test(sf) && /esc\(x\.swap_place\)/.test(sf), 'swap rows print the swapped subject and room');
} n++; console.log('ok', 'จัดสอนแทน: one way per leave');
{ // จัดสอนแทน: three types, group first, skip list, exception, Dual Role (19 Dec 2026)
  const su = fs.readFileSync(new URL('../js/substitute.js', import.meta.url), 'utf8');
  const src = su.slice(su.indexOf('  function poolOf('), su.indexOf('\n  }\n', su.indexOf('  function poolOf(')) + 4);
  const poolOf = new Function(src + '; return poolOf;')();
  const R = [{ user_id: 'a', same_dept: true }, { user_id: 'b', same_dept: false }], O = [{ user_id: 'b', same_dept: false }];
  assert.equal(poolOf(R, 'sub', ['sub'], false).list.map((k) => k.user_id).join(), 'a', 'type 1: same group only');
  assert.equal(poolOf(O, 'sub', ['sub'], false).list.length, 0, 'type 1 never opens other groups');
  assert.equal(poolOf(R, 'sub', ['sub', 'worksheet'], false).list.map((k) => k.user_id).join(), 'a', 'type 2: same group while anyone there passes');
  const op = poolOf(O, 'sub', ['sub', 'worksheet'], false);
  assert.ok(op.opened && op.list[0].user_id === 'b', 'type 2: nobody in the group = other groups, with the notice');
  assert.equal(poolOf(R, 'swap', ['swap'], true).list.map((k) => k.user_id).join(), 'b', 'exception = other groups');
  assert.equal(poolOf(R, 'sub', [], false).list.length, 2, 'old-flow leave: no group rule');
  assert.ok(/sessionStorage\.setItem\(skipKey/.test(su) && !/ss_skip|skip.*ss_choose/.test(su.replace(/p_skip/g, '')), 'skip list stays in this tab, never saved');
  assert.ok(/p_skip: \[\.\.\.skipOf\(id\)\]/.test(su) && /\$\{pub \? '' : `<button class="btn green" id="ss-auto-all"/.test(su), 'auto gets the skip list, and only before publishing (C3)');
  assert.ok(/exception: \{ reason, note/.test(su) && /ขอเลือกครูต่างกลุ่มสาระ/.test(su) && /EXC = \[\['coord'/.test(su), 'exception with one of 6 reasons');
  assert.ok(/mode = null/.test(su) && /realArranger\(\) && viewMode\(\) === 'admin'/.test(su) && /linked === false \? 'admin'/.test(su), 'Dual Role: teacher view first, admin view only for arrangers');
  assert.ok(/ss_place_save/.test(su), 'places are set by admins');
  const sf = fs.readFileSync(new URL('../js/subform.js', import.meta.url), 'utf8');
  assert.ok(/p_decision: 'deny_exc'/.test(sf) && /เหตุผล \(ไม่บังคับ\)/.test(sf) && !/required minlength="3" placeholder="เช่น ติดประชุม/.test(sf), 'head refuses one exception period; refusing needs no reason (C1)');
  const tt = fs.readFileSync(new URL('../js/timetable.js', import.meta.url), 'utf8');
  assert.ok(/!x\.exception \|\| x\.flow === 'signed'/.test(tt), 'an exception period reaches the timetable only after every approval (C4)');
  const m = fs.readFileSync(new URL('../db/migrations/20261219030000_ss_exchange_rules.sql', import.meta.url), 'utf8');
  assert.ok(/p_role in \('head', 'deputy'\) and p_uid = l\.user_id then\s+return false/.test(m) && /ss_place_err/.test(m) && /create function private\.ss_gate/.test(m) && !/'40001'/.test(m), 'database: no self-approval, places, group gate');
} n++; console.log('ok', 'จัดสอนแทน: three types, group first, skip, exception, Dual Role');
t('แผนการสอน: check / view window = PDF left inside the window on computers, file list on phones', () => {
  const lp = fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../css/academic.css', import.meta.url), 'utf8');
  assert.ok(/const checkDialog = \(p\) => formDialog\(p\);/.test(lp) && /async function formDialog\(p\) \{[\s\S]{0,600}const d = reviewDialog\(p,/.test(lp) && /reviewDialog\(p, \{ title: `\$\{KIND\[p\.kind\]/.test(lp), 'check and view use the two-pane window');
  assert.ok(/matchMedia\(WIDE\)/.test(lp) && lp.includes("const WIDE = '(min-width: 1000px)'") && /if \(mq\.matches && cur < 0/.test(lp), 'the PDF loads only on a wide screen');
  assert.ok(/if \(n !== ask \|\| !d\.form\.isConnected\) return;/.test(lp), 'a slow file never replaces the one chosen later');
  assert.ok(/onClose: \(\) => mq\.removeEventListener\('change', wide\)/.test(lp), 'listener removed when the window closes');
  assert.ok(/\$\{esc\(f\.name\)\}/.test(lp.slice(lp.indexOf('const viewerHtml'), lp.indexOf('function reviewDialog'))), 'file names escaped');
  assert.ok(/\.lp-rv-left\{display:none\}/.test(css) && /@media \(min-width:1000px\)\{\s*\.dialog\.lp-rv-dlg/.test(css), 'left side only on computers');
});
t('วิจัยในชั้นเรียน: scoring window = the same two-pane window, files from the research bucket', () => {
  const rs = fs.readFileSync(new URL('../js/research.js', import.meta.url), 'utf8'), lp = fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8');
  assert.ok(/LP\.reviewDialog\(\{ files: w\.file \? \[w\.file\] : \[\] \}, \{ bucket: BUCKET, label: 'งานวิจัย', wideRight: true/.test(rs) && !/openLinks\(d\.form\)/.test(rs), 'shared window; links bound once');
  assert.ok(/window\.LP = \{ page, reviewDialog,/.test(lp) && /const bucket = o\.bucket \|\| BUCKET/.test(lp) && /signedUrls\(bucket, \[f\.path\]\)/.test(lp) && /signLinks\(d\.form, bucket\)/.test(lp), 'the window reads the bucket it is given');
});
t('วิจัยในชั้นเรียน: own / finished works are explained, never silently missing', () => {
  const r = fs.readFileSync(new URL('../js/research.js', import.meta.url), 'utf8');
  assert.ok(/const own = sent\.filter\(\(r\) => r\.user_id === me\(\)\), others = /.test(r) && r.includes('ตรวจงานของตัวเองไม่ได้') && r.includes('${sent && !edit ? `<div id="rs-sent"') && /rows = sent\.filter\(\(r\) => r\.user_id !== me\(\)/.test(r));
});
t('วิจัยในชั้นเรียน: the total shows once scored; items and notes wait for publish', () => {
  const m = fs.readFileSync(new URL('../db/migrations/20261224060000_rs_my_result_total_at_once.sql', import.meta.url), 'utf8');
  const [open, pub] = m.split("case when t.published_at is null then '{}'");
  assert.ok(open.includes("'avg'") && !/'items'|'notes'|judge/.test(open) && pub.includes("'items'") && pub.includes("'notes'"));
  assert.ok(fs.readFileSync(new URL('../js/research.js', import.meta.url), 'utf8').includes('id="rs-total-mine"'));
});
t('วิจัยในชั้นเรียน: one notice to the owner on the first score, without score or judge name', () => {
  const m = fs.readFileSync(new URL('../db/migrations/20261224070000_rs_scored_notice.sql', import.meta.url), 'utf8'), p = /if v_first then([\s\S]*?)end if;/.exec(m)[1];
  assert.ok(p.includes('array[w.user_id]') && p.includes('#/rs?tab=mine') && !/v_total|v_me/.test(p));
});
t('วิจัยในชั้นเรียน: a new judge gets a notice only when really added', () => {
  const m = fs.readFileSync(new URL('../db/migrations/20261224080000_rs_judge_set_notice.sql', import.meta.url), 'utf8');
  assert.ok(/if found then[\s\S]*array\[p_user\][\s\S]*#\/rs\?tab=check[\s\S]*end if;/.test(m));
});
t('วิจัยในชั้นเรียน: per-person form = scored works only, judge + head names, N / mean / SD / level, pages', () => {
  const { personSheet: f, personPages: pg, sd } = ctx.RS._test;
  const T = { term: '2/2569', rubric: [{ id: 'a', label: 'x', max: 5 }, { id: 'b', label: 'y', max: 5 }] };
  const row = (n, a, b, x) => ({ name: n, dept: 'คณิต', judge_id: 'j', judge: 'ผู้ตรวจ <b>', head: 'หัวหน้า', avg: a + b, scores: [{ items: { a, b } }], ...x });
  const h = f(T, [row('เอก <i>', 5, 3), row('บี', 5, 5), { name: 'ยังไม่ตรวจ', dept: 'คณิต', avg: null }, row('เค', 4, 4, { dept: 'ไทย' })], '');
  assert.ok(!h.includes('ยังไม่ตรวจ') && h.includes('เอก &lt;i') && h.includes('ผู้ตรวจ &lt;b') && h.includes('( หัวหน้า )') && h.includes('จำนวน 2 คน') && h.includes('จำนวน 1 คน'));
  assert.ok(h.includes('<td>5</td><td>3</td><td>8</td><td>4</td><td>1.41</td><td class="lv">ดีมาก</td>'), 'one person');
  assert.ok(h.includes('<td colspan="2">รวม</td><td>5</td><td>4</td><td>9</td><td>4.5</td><td>1.00</td><td class="lv">ยอดเยี่ยม</td>'), 'group row');
  const two = f(T, [row('เอก', 5, 3), row('บี', 5, 5, { judge_id: 'k', judge: 'คนที่สอง' }), row('เค', 5, 5)], '').split('class="ti"').slice(1);
  assert.ok(two.length === 2 && two[0].includes('เอก') && two[0].includes('เค') && two[0].includes('จำนวน 2 คน') && !two[0].includes('บี<') && !two[0].includes('คนที่สอง') && two[1].includes('บี<') && two[1].includes('( คนที่สอง )') && !two[1].includes('ผู้ตรวจ &lt;b'), 'one set per judge');
  assert.ok(!f(T, [row('เอก', 5, 3)], 'ไทย') && f(T, [row('เอก', 5, 3), row('เค', 4, 4, { dept: 'ไทย' })], 'ไทย').split('class="ti"').length === 2 && sd([5]) === 0);
  for (let n = 1; n < 90; n++) { const p = pg(Array(n).fill(0)); assert.equal(p.flat().length, n); assert.ok(p.every((x) => x.length && x.length <= 22) && p[p.length - 1].length <= 16); }
});
t('วิจัยในชั้นเรียน: the evaluation form prints on one page', () => {
  const css = fs.readFileSync(new URL('../css/academic.css', import.meta.url), 'utf8'), f = ctx.RS._test.formSheet;
  assert.ok(!/\.rsq[^{]*\{[^}]*break-before/.test(css));
  const T = { term: '2/2569', rubric: [{ id: 'a', label: 'x', max: 5 }] }, w = { id: 'w', name: 'n', title: 't' };
  assert.ok(f(T, w, { items: {}, total: 5, note: 'ก'.repeat(1000), judge_name: 'j' }, '').includes('rsq-sm') && !f(T, w, { items: {}, total: 5, note: '', judge_name: 'j' }, '').includes('rsq-sm'));
});
t('ผู้ดูแลแต่ละเมนู: main admins can be picked too, executives not', () => {
  const a = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(a.includes("list.filter((u) => u.role !== 'executive' && !us.some(") && a.includes("u.acad ? ' (ผู้ดูแลเว็บ)' : ''"));
});
t('ช่องเลือกครู: every people select has the search window; matching ignores case, spaces, hidden characters', () => {
  const rd = (f) => fs.readFileSync(new URL('../js/' + f, import.meta.url), 'utf8');
  const c2 = vm.createContext({ window: {}, document: { addEventListener() {} } });
  vm.runInContext(rd('findselect.js'), c2);
  const { match } = c2.window.FindSelect;
  assert.ok(match('นางสาวสมหญิง ใจดี', 'หญิง ใจ') && match('นาย\u200Bเอก  ดี', 'นายเอก ดี') && match('John', 'jo') && match('ก', '') && !match('นางสาวสมหญิง ใจดี', 'สมชาย'));
  const marks = { 'app.js': ['data-add="${k}"'], 'lessonplan.js': ['id="lp-mg-add"', 'data-add="${esc(d)}"'], 'research.js': ['data-add="${esc(d)}"'], 'substitute.js': ['id="ss-teacher"', 'id="rp-who"', 'id="st-dep"', 'data-ha="${esc(dp)}"'], 'timetable.js': ['data-orig='] };
  for (const [f, ms] of Object.entries(marks)) { const s = rd(f); for (const m of ms) assert.ok(/<div class="find-sel"[^>]*>$/.test(s.slice(0, s.lastIndexOf('<select', s.indexOf(m)))), f + ' ' + m); }
});
t('แผนการสอน: แบบบันทึกผลการตรวจสอบ 21 ข้อ = the same keys as the database, 17 to pass, escaped', () => {
  vm.runInContext(fs.readFileSync(new URL('../js/lpform.js', import.meta.url), 'utf8'), ctx);
  const L = ctx.LPF, m = fs.readFileSync(new URL('../db/migrations/20261222100000_lp_review_form.sql', import.meta.url), 'utf8');
  const keys = (m.match(/'\["1\.1"[^\]]*\]'/) || m.match(/array\[('1\.1'[^\]]*)\]/) || [])[0];
  assert.ok(keys, 'lp_items list found in the migration');
  assert.deepEqual([...L.KEYS], keys.match(/\d+(?:\.\d+)?/g), 'page items = private.lp_items()');
  assert.equal(L.KEYS.length, 21); assert.equal(L.PASS, 17); assert.ok(/v_yes >= 17/.test(m) && !/'40001'/.test(m), 'database passes at 17 too');
  const all = (v) => Object.fromEntries(L.KEYS.map((k) => [k, v]));
  assert.equal(L._test.count(all(true)).yes, 21);
  const four = { ...all(true), '1.1': false, '2.1': false, '3.1': false, '4': false, '5': false };
  assert.equal(L._test.verdict(L._test.count(four))[0], 'เห็นควรปรับปรุง');
  assert.equal(L._test.verdict(L._test.count({ ...four, '4': true }))[0], 'นำไปใช้สอนได้', '17 = pass');
  assert.ok(L._test.improveText(four).startsWith('ข้อ 1.1'), 'ไม่มี items fill the improvement text');
  assert.equal(L.infoMissing({ subject: 'x', code: ' ', position: 'ครู' }).join(), 'รหัสวิชา,วิทยฐานะ');
  const bad = '<img src=x>';
  const html = L.sheet({ name: bad, dept: bad, term: '2/2569', info: { subject: bad, code: bad, position: bad, rank: bad }, review: { items: all(true), notes: { '1.1': bad }, style: bad, improve: bad, by: bad } })
    + L.resultHtml({ review: { items: four, notes: { '1.1': bad }, style: bad, by: bad } }) + L.infoView({ subject: bad }) + L.infoHtml({ subject: bad, rank: bad }, true) + L.formHtml({ items: four, notes: { '1.1': bad }, style: bad, improve: bad });
  assert.ok(!html.includes('<img src=x>'), 'every value escaped');
  assert.ok(L.sheet({ term: '1/2570', review: {} }).includes('ภาคเรียนที่ 1 ปีการศึกษา 2570'));
  const lp = fs.readFileSync(new URL('../js/lessonplan.js', import.meta.url), 'utf8');
  assert.ok(/Store\.rpc\('lp_review', \{ p_id: p\.id, p: \{ items: v\.items/.test(lp) && /LPF\.infoMissing\(LPF\.infoValue\(el\)\)/.test(lp), 'checker saves through lp_review; send needs the four fields');
  assert.ok(!/'lp_check'/.test(lp) && /kind === 'post' && !p\.info/.test(lp), 'บันทึกหลังแผน uses the same form (no lp_check left), the plan info is shown');
  const m2 = fs.readFileSync(new URL('../db/migrations/20261223010000_lp_review_post.sql', import.meta.url), 'utf8');
  assert.ok(/r\.kind in \(''plan'', ''post''\)/.test(m2) && !/'40001'/.test(m2), 'database: lp_check refuses both kinds');
  assert.ok(L.sheet({ kind: 'post', term: '2/2569', review: {} }).includes('บันทึกหลังแผน'));
});
vm.runInContext(fs.readFileSync(new URL('../js/examval.js', import.meta.url), 'utf8'), ctx);
t('ประเมินการจัดสอบ: mean / SD / level, one missing answer found, ไม่พบปัญหา alone, report escaped', () => {
  const { stat, levelOf, results, pickProblem, emptyAnswer, missing, lines, sheet } = ctx.EV._test;
  assert.deepEqual({ ...stat([0, 0, 1, 1, 2]) }, { n: 4, mean: 4.25, sd: 0.96 }); assert.equal(stat([0, 0, 0, 0, 1]).sd, 0); assert.equal(stat([0, 0, 0, 0, 0]).mean, null);
  assert.deepEqual([4.51, 4.5, 3.51, 2.5, 1.5].map(levelOf), ['มากที่สุด', 'มาก', 'มาก', 'น้อย', 'น้อยที่สุด']);
  assert.deepEqual([...pickProblem(['a', 'b'], 'none', 'none')], ['none']); assert.deepEqual([...pickProblem(['none'], 'a', 'none')], ['a']); assert.deepEqual([...pickProblem(['a'], 'a', 'none')], []);
  const F = { statuses: ['ครู'], depts: ['ไทย'], sides: [{ name: 'ก', items: ['1', '2'] }, { name: 'ข', items: ['3'] }], problems: ['p', 'none'], none: 'none', texts: ['t'] };
  const a = emptyAnswer(F, 'ไทย'); assert.equal(a.dept, 'ไทย'); assert.equal(missing(F, a).step, 1); a.statuses = ['ครู']; a.scores = [5, null, 4]; assert.equal(missing(F, a).msg, 'ยังไม่ได้ตอบข้อ 2'); a.scores[1] = 3; assert.equal(missing(F, a).step, 3); a.problems = ['none']; assert.equal(missing(F, a), null);
  const r = results(F, [[0, 0, 0, 0, 3], [0, 0, 3, 0, 0], [0, 0, 0, 3, 0]]); assert.equal(r.sides[0].mean, 4); assert.equal(r.sides[0].sd, 1.1); assert.equal(r.all.mean, 4);
  assert.deepEqual([...lines(' a \n\n b')], ['a', 'b']);
  const h = sheet({ title: 'แบบประเมินผล', subtitle: '<x>', form: F }, { n: 3, statuses: { 'ครู': 3 }, depts: { 'ไทย': 3 }, problems: { p: 1 }, notes: ['<b>n'], texts: [['<i>z']] }, r, { staff: 9, done: 3 });
  assert.ok(!/<x>|<b>n|<i>z/.test(h) && h.includes('33.3') && h.includes('ผู้ตอบแบบประเมิน 3 คน จากบุคลากร 9 คน'));
});
t('ประเมินการจัดสอบ: anonymous in the database, writes and reads only through functions', () => {
  const m = fs.readFileSync(new URL('../db/migrations/20261224110000_exam_eval.sql', import.meta.url), 'utf8'), j = fs.readFileSync(new URL('../js/examval.js', import.meta.url), 'utf8');
  const tab = m.slice(m.indexOf('create table public.ev_answers'), m.indexOf('create index ev_answers_form')); assert.ok(!/user|timestamp|by_/.test(tab), 'answers carry no person and no time');
  const sum = m.slice(m.indexOf('create function public.ev_summary'), m.indexOf('create function public.ev_who')); assert.ok(!sum.includes('ev_links') && sum.includes('if n < 3'));
  assert.ok(!j.includes('.from(') && /revoke all on public\.ev_forms, public\.ev_answers, public\.ev_links/.test(m));
});
ctx.addEventListener = ctx.addEventListener || (() => {}); vm.runInContext(fs.readFileSync(new URL('../js/gradebook.js', import.meta.url), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(new URL('../js/followup.js', import.meta.url), 'utf8'), ctx);
t('TK Follow Up: criterion, missing score, class time, rooms, memo escaped and without repeats', () => {
  const { minOf, lack, timeOf, risk, parseRooms, badRooms, byRoom, memo } = ctx.FU._test;
  assert.equal(minOf('30', 55, '1'), 16.5); assert.equal(minOf('30', null, '12'), 12); assert.equal(minOf('', 50, ''), null);
  assert.equal(lack(10, 7.5), 2.5); assert.equal(lack(10, 10), 0); assert.equal(lack(null, 3), null); assert.equal(lack(10, null), null);
  assert.deepEqual({ ...timeOf(9, 30, 60) }, { came: 21, pct: 70, left: 3 }); assert.equal(timeOf(31, 30, 60), null);
  assert.equal(risk(timeOf(13, 30, 60)).startsWith('หมดสิทธิ์สอบ'), true); assert.equal(risk(timeOf(9, 30, 60)), 'ต่ำกว่า 80%'); assert.equal(risk(timeOf(6, 30, 60)), 'เฝ้าระวัง');
  const { typeOf } = ctx.FU._test; assert.equal([typeOf({}), typeOf({ pre_pct: 20 }), typeOf({ mid_full: 20, pre_pct: null }), typeOf({ pre_pct: 20, mid_pct: 20 })].join(), ',pre,mid,both');
  const { parsePaste } = ctx.FU._test, J = (x) => JSON.stringify(x), ids = new Set(['12345', '12346', '12347']);
  assert.equal(J(parsePaste('5\r\n\r\n7.5\r\n', 2, ids).rows.map((r) => r.v)), '[[5],[null],[7.5]]');   // a blank cell keeps the places
  assert.equal(J(parsePaste('ก่อนเรียน\tกลางภาค\n5\t6\n-\t8', 2, ids).rows.map((r) => r.v)), '[[5,6],[null,8]]');
  const pi = parsePaste('ที่\tรหัส\tชื่อ\tก่อน\tกลาง\n1\t12347\tก\t3\t4\n2\t99999\tข\t1\t1\n3\t12345\tค\t\t9', 2, ids); assert.equal(J([pi.byId, pi.other, pi.rows]), '[true,1,[{"id":"12347","v":[3,4]},{"id":"12345","v":[null,9]}]]');
  assert.equal(J(parsePaste('12345\t8\n12346\t9', 2, ids).rows), '[{"id":"12345","v":[8]},{"id":"12346","v":[9]}]');
  const back = parsePaste('ห้อง\tเลขที่\tรหัสนักเรียน\tชื่อ-นามสกุล\tก่อนเรียน เต็ม 20\tกลางภาค\nม.2/1\t1\t12345\tก ข\t15\t\nม.2/6\t1\t12346\tค ง\t0\t7', 2, ids); assert.equal(J([back.byId, back.other, back.rows]), '[true,0,[{"id":"12345","v":[15,null]},{"id":"12346","v":[0,7]}]]');   // the downloaded form pasted back whole
  const { parseFile } = ctx.FU._test, K = [['pre', 'ก่อนเรียน'], ['mid', 'กลางภาค']], pf = parseFile([['ม.2'], ['กลางภาค เต็ม 20', 'ชื่อ', 'รหัสนักเรียน', 'ก่อนเรียน เต็ม 20', 'หมายเหตุ'], [7, 'ก', 12345, '', 99], ['ขาด', 'ข', '12346', 0], [1, 'ค', 99999, 1], []], K, ids);
  assert.equal(J([pf.other, pf.rows]), '[1,[{"id":"12345","v":[null,7]},{"id":"12346","v":[0,null]}]]'); assert.equal(parseFile([['ชื่อ', 'คะแนน'], ['ก', 5]], K, ids), null); assert.equal(parseFile([['รหัสนักเรียน', 'รวม'], ['12345', 5]], K, ids), null);
  const own = parseFile([['รายวิชา', '', '', '', '', 'กลางภาค'], ['ม.6/14', '', '', '', 'ก่อน', 'กลางภาค', 'หลัง', 'คะแนนเก็บ', 'ปลายภาค'], ['เลขที่', 'เลขประจำตัว', 'ชื่อ - สกุล', '', 20, 20, 30, 70, 30], [1, 12345, 'ก', 'ข', 15, 16, 25, 56, 26]], [['pre', 'ก่อนเรียน'], ['mid', 'กลางภาค'], ['post', 'หลังกลางภาค'], ['final', 'ปลายภาค'], ['transfer', 'เทียบโอน']], ids); assert.equal(J(own.rows), '[{"id":"12345","v":[15,16,25,26,null]}]');   // the teachers' own file
  const { below } = ctx.FU._test, sc = { kind: 'score', score_type: 'both', pre_min: 4, mid_min: 6 }, tm = { kind: 'time', done_periods: 40, total_periods: 60 };
  assert.equal(below(sc, { pre: '3.5', mid: 9 }), true); assert.equal(below(sc, { pre: 4, mid: 6 }), false); assert.equal(below(sc, { pre: 5 }), false); assert.equal(below({ ...sc, score_type: 'mid' }, { pre: 0, mid: 6 }), false); assert.equal(below({ ...sc, pre_min: null }, { pre: 0 }), false);
  { const p = ctx.FU._test.pctAbsent; assert.equal([p(77, 40), p(88, 40), p(100, 40), p(0, 40), p(79.9, 40), p(80, 43), p(76.67, 30), p(101, 40), p(77, null), p(null, 40)].join(), '9,5,0,40,9,8,7,,,'); }
  assert.equal(below(tm, { absent: 8 }), false); assert.equal(below(tm, { absent: 9 }), true); assert.equal(below(tm, { absent: '' }), false);
  assert.deepEqual([...parseRooms('ม.4/12, 1/1 1/1')], ['4/12', '1/1']); assert.deepEqual([...badRooms(['7/1', '1/1', 'x'])], ['7/1', 'x']); assert.deepEqual(['4/12', '4/2', '1/1'].sort(byRoom), ['1/1', '4/2', '4/12']);
  const w = { student_id: '1', name: '<b>x', grade: 1, room: 1, no: 1, absent: 9, cause: '<i>c', fix: 'f' }, r = { kind: 'time', name: 'ครู<u>', dept: 'ไทย', head: 'ห', code: 'ค', course: '<s>v', credit: 1, rooms: ['1/1'], total_periods: 60, done_periods: 30, rows: [w] };
  const h = memo([r, { ...r, code: 'ท' }], { no: 1, term: '2/2569' }); assert.ok(!/<b>x|<i>c|<u>|<s>v/.test(h) && h.includes('จำนวน 1 คน (2 รายการ)') && h.includes('70.00'));
});
t('TK Follow Up part 2: counts with and without repeats, missing subjects, group memo escaped', () => {
  const { flat, uniq, tally, missingOf, groupMemo } = ctx.FU._test;
  const w = (s, pre, mid) => ({ student_id: s, name: 'ก<b>', grade: 4, room: 1, no: 1, pre, mid, cause: '', fix: '' });
  const R = (o) => ({ user: 'a', name: 'ครู<i>', kind: 'score', status: 'passed', code: 'ค1', course: 'x<b>', course_id: 'c1', credit: 1, rooms: ['4/1'], score_type: 'both', pre_full: 20, pre_min: 10, mid_full: 20, mid_min: 10, rows: [], ...o });
  const l = flat([R({ rows: [w('1', 5, 12), w('2', 12, 5)] }), R({ user: 'b', code: 'ค2', course_id: 'c2', rows: [w('1', 5, 5)] })]);
  assert.equal(l.length, 3); assert.equal(uniq(l), 2);
  const g = tally(l, () => 'ม.4')[0]; assert.deepEqual([g.n, g.u, g.a, g.b], [3, 2, 2, 2]);
  const tm = flat([R({ kind: 'time', total_periods: 40, done_periods: 20, rows: [{ ...w('1'), absent: 9 }, { ...w('2'), absent: 1 }] })]);
  assert.deepEqual(tm.map((x) => [x.a, x.b]), [[true, true], [false, false]]);
  const rs = [R({}), R({ course_id: 'c2', status: 'returned' })];
  assert.equal(missingOf({ id: 'a', loads: ['c1', 'c2'] }, rs, 'score').join(), 'c2'); assert.equal(missingOf({ id: 'a', loads: [] }, rs, 'score').length, 0); assert.equal(missingOf({ id: 'a', loads: [] }, rs, 'time').join(), '?');
  const h = groupMemo([R({ rows: [w('1', 5, 12)] })], { term: '2/2569', no: 1 }, 'กลุ่ม<u>', '', 0, 'ความเห็น<s>');
  for (const x of ['<b>x', 'x<b>', 'ก<b>', 'ครู<i>', '<u>', '<s>']) assert.ok(!h.includes(x), x);
});
t('TK Follow Up part 3: students at risk by score / time / both, counted once and with repeats; prints escaped', () => {
  const { flat, counts, by, people, schoolMemo, riskSheet } = ctx.FU._test;
  const w = (s, g, o) => ({ student_id: s, name: 'ก<b>', grade: g, room: 1, no: 1, pre: 5, mid: 5, absent: 9, ...o });
  const R = (o) => ({ user: 'a', name: 'ครู', kind: 'score', status: 'passed', dept: 'คณิต<i>', code: 'ค<u>', course: 'x', course_id: 'c1', rooms: ['4/1'], score_type: 'both', pre_min: 10, mid_min: 10, rows: [], ...o });
  const reps = [R({ rows: [w('1', 4), w('2', 5)] }), R({ dept: 'ไทย', code: 'ท1', rows: [w('1', 4)] }), R({ kind: 'time', total_periods: 40, done_periods: 20, rows: [w('1', 4), w('3', 4)] })], l = flat(reps), c = counts(l);
  assert.deepEqual([c.score, c.time, c.both, c.any, c.n, c.sn, c.tn], [2, 2, 1, 3, 5, 3, 2]);
  const d = by(l, (x) => x.r.dept); assert.equal(d.map((x) => [x.score, x.time, x.both, x.any, x.n].join()).join(' '), '2,2,1,3,4 1,0,0,1,1');
  assert.deepEqual(['any', 'score', 'time', 'both'].map((k) => people(l, k).length), [3, 2, 2, 1]); assert.equal(people(l).map((p) => p.w.grade).join(), '4,4,5');
  const h = schoolMemo(l, reps, { term: '2/2569', no: 1 }, 'x<s>', { got: 1, all: 4 }) + riskSheet(people(l), { term: '2/2569', no: 1 }, 'กลุ่มเสี่ยง', 'x<s>');
  for (const x of ['ก<b>', 'คณิต<i>', 'ค<u>', '<s>']) assert.ok(!h.includes(x), x);
  assert.equal(h.split('class="svq').length - 1, 3);   // memo + one sheet per grade
});
t('score book (ปพ.5): grades by the school steps, an empty part is never a zero, room sheet escaped', () => {
  const { gradeOf, result, stats, sheet } = ctx.GB._test, full = { pre: 20, mid: 20, post: 30, final: 30 };
  assert.equal([80, 79.5, 79, 74, 69, 64, 59, 54, 49.5, 49, 0].map(gradeOf).join(), '4,4,3.5,3,2.5,2,1.5,1,1,0,0');
  const r = (p, f = full) => JSON.stringify(result(p, f));
  assert.equal(r({ pre: '15', mid: 16, post: 25, final: 26 }), '{"kept":56,"total":82,"grade":4}'); assert.equal(r({ pre: 15, mid: 16, post: 25 }), '{"kept":56,"total":56,"grade":null}');
  assert.equal(r({ pre: 0, mid: 0, post: 0, final: 0 }), '{"kept":0,"total":0,"grade":0}'); assert.equal(r({}), '{"kept":null,"total":null,"grade":null}'); assert.equal(r({ pre: 10, flag: 'ร' }), '{"kept":10,"total":10,"grade":"ร"}');
  assert.equal(r({ pre: 15, mid: 16, post: 25, final: 26 }, { ...full, final: 20 }), '{"kept":56,"total":82,"grade":null}'); assert.equal(result({ pre: 40, final: 41 }, { pre: 50, final: 50 }).grade, 4);
  const l = [{ id: '12345', no: 1, name: 'ก <b>x</b>', grade: 2, room: 1, pre: 15, mid: 16, post: 25, final: 26 }, { id: '12346', no: 2, name: 'ข', grade: 2, room: 1, pre: 10, mid: 10, post: 15, final: 14 }, { id: '12347', no: 3, name: 'ค', grade: 2, room: 1, flag: 'มส.', note: '<i>n</i>' }], s = stats(l, full);
  assert.equal([s.count[4], s.count[0], s.count['มส.'], s.wait, s.max, s.min, s.col.total.avg, s.col.total.sd.toFixed(2), s.col.grade.n].join(), '1,1,1,0,82,49,65.5,23.33,2');
  const h = sheet({ code: 'ค21102', course: 'x', credit: 1, name: 'ครู', term: '2/2569', full, students: l }, '2/1'); assert.ok(h.includes('&lt;b>x') && !h.includes('<i>n') && h.includes('65.50'));
  const g = fs.readFileSync(new URL('../js/gradebook.js', import.meta.url), 'utf8'); assert.ok(!g.includes('.from(') && !/\b(alert|prompt)\(/.test(g));
});
t('score book list: subjects set in the reports open without choosing them again', () => {
  const s = fs.readFileSync(new URL('../js/gradebook.js', import.meta.url), 'utf8'); assert.ok(s.includes("'fu_book_open'") && s.includes('data-gb-src="${esc(x.course_id)}"') && s.includes('!mine.some((x) => x.course_id === c.id)'));
});
t('ปพ.5: asks before the Excel file too, prints in TH Sarabun New from our own copy', () => {
  const s = fs.readFileSync(new URL('../js/gradebook.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../css/academic.css', import.meta.url), 'utf8');
  assert.equal(s.split('await complete(').length, 3); for (const f of ['THSarabunNew.ttf', 'THSarabunNew-Bold.ttf']) assert.ok(css.includes('../fonts/' + f) && fs.existsSync(new URL('../fonts/' + f, import.meta.url)));
});
t('TK Follow Up: a หลังกลางภาค report uses the mid fields, one column, its own name', () => {
  const { below, flat, memo } = ctx.FU._test, r = { kind: 'score', score_type: 'post', pre_min: null, mid_full: 30, mid_min: 21, code: 'ก1', course: 'x', credit: 1, name: 'ครู', dept: 'ศ', rooms: ['1/1'], rows: [{ student_id: '1', name: 'น', grade: 1, room: 1, no: 1, mid: 20 }] };
  assert.equal([below(r, { mid: 20 }), below(r, { mid: 21 }), below(r, { pre: 0, mid: 25 })].join(), 'true,false,false');
  const f = flat([r])[0]; assert.equal(f.a + ',' + f.b, 'true,false'); const h = memo([r], { term: '2/2569', no: 2 }); assert.ok(h.includes('หลังกลางภาค เต็ม 30 เกณฑ์ 21') && !h.includes('<th>ก่อนเรียน</th>'));
});
await (async () => {
  const { applyScores, undoFill } = ctx.FU._test, sheet = { a: { pre: 5 }, b: {} }, io = { key: 'k', get: (i, x) => (sheet[i] || {})[x], put: (i, x, v) => { sheet[i] = { ...sheet[i], [x]: v }; }, done() {} };
  const T = ctx.UI.toast, C = ctx.UI.confirm; ctx.UI.toast = () => {}; ctx.UI.confirm = async () => true;
  await applyScores({ byId: true, other: 0, rows: [{ id: 'a', v: [10] }, { id: 'b', v: [11] }, { id: 'a', v: [12] }] }, { key: 'k', keys: [['pre', 'ก่อน']], sheet, max: {}, alive: () => true });
  const put = sheet.a.pre + ',' + sheet.b.pre; sheet.b.pre = 15; undoFill(io); const back = sheet.a.pre + ',' + sheet.b.pre; undoFill(io); ctx.UI.toast = T; ctx.UI.confirm = C;
  t('undo of an uploaded file: the old scores come back, a score corrected since stays, nothing left to undo', () => { assert.equal(put, '12,11'); assert.equal(back + '|' + sheet.a.pre, '5,15|5'); });
})();
t('scores save by themselves: every save by hand or delete settles first, a page waits for the last save', () => {
  const f = fs.readFileSync(new URL('../js/followup.js', import.meta.url), 'utf8'), g = fs.readFileSync(new URL('../js/gradebook.js', import.meta.url), 'utf8');
  assert.equal(f.split('await settle();').length, 3); assert.equal(g.split('await L.settle();').length, 3); assert.ok(/async function page\(q\)[\s\S]{0,200}await flush\(\)/.test(f)); assert.ok(!/fu_report_save[\s\S]*fu_report_save/.test(f));
});
t('แบบฟอร์มสรุป มส.: only students under 80 %, periods over the criterion, never score reports', () => {
  const w = (student_id, absent) => ({ student_id, name: 'น', grade: 1, room: 2, no: 1, absent, cause: 'ป่วย' }), r = { kind: 'time', name: 'ครู', code: 'ค1', course: 'x', total_periods: 60, done_periods: 42, rows: [w('1', 12), w('2', 8), w('3', 9)] };
  assert.equal(ctx.FU._test.msRows([r]).map((x) => [x.id, x.absent, x.over, x.room, x.course].join(':')).join(' '), '1:12:4:ม.1/2:ค1 x 3:9:1:ม.1/2:ค1 x');
  assert.ok(fs.existsSync(new URL('../files/followup/memo-ms-2-2569.docx', import.meta.url)));
});
t('ปพ.5 of a subject without credit: pass / fail cover of the guidance office, grades elsewhere untouched', () => {
  const { cover, coverData, result, sheet } = ctx.GB._test, st = (room, n, p) => Array.from({ length: n }, (_, i) => ({ id: room + '-' + i, name: 'น', grade: 1, room, ...p })), full = { pre: 20, mid: 20, post: 30, final: 30 };
  const b = { term: '2/2569', credit: 0, dept: 'กิจกรรมพัฒนาผู้เรียน', code: 'ก21902', course: 'แนะแนว2', name: 'ครู', rooms: ['1/1', '1/9', '1/10', '1/11'], full: { ...full }, students: [...st(1, 39, { flag: 'ผ' }), ...st(1, 1, { flag: 'มผ' }), ...st(9, 1, { pre: 10, mid: 10, post: 15, final: 15 }), ...st(9, 1, {}), ...st(10, 2, {})] };
  assert.equal(coverData(b, '1').rows.map((r) => [r.c['ผ'], r.c['มผ'], r.all].join()).join(' '), '39,1,40 2,0,2 2,0,2 0,0,0'); const h = cover(b, '1');
  assert.ok(h.includes('ม.1/1,9-11') && h.includes('งานแนะแนว (กิจกรรมพัฒนาผู้เรียน)') && h.includes('หัวหน้างานแนะแนว') && h.includes('<td>97.5</td>') && !h.includes('เกรดเฉลี่ย') && sheet(b, '1/1').includes('ไม่ผ่าน'));
  assert.ok(cover({ ...b, code: 'ว32112', course: 'คอม', dept: 'คอมพิวเตอร์' }, '1').includes('</b> 1 ชั่วโมง / สัปดาห์'));
  assert.equal(result({}, { zero: true }).grade + result({ flag: 'มผ' }, { zero: true }).grade, 'ผมผ'); assert.equal(result({ flag: 'ผ' }, full).grade, null);
  const { headCells, cells, below } = ctx.FU._test, r = { kind: 'score', score_type: 'pass', mid_min: 1, mid_full: 1 }; assert.equal([headCells(r), cells(r, { mid: 0 }), below(r, { mid: 0 }), below(r, {})].join(), 'ผล,มผ,true,false'); assert.ok(cover({ ...b, credit: 1, full: { ...full } }, '1').includes('เกรดเฉลี่ย'));
});
t('ปพ.5 cover: a line per room, sums as in the school file, one cover per class level', () => {
  const { cover, coverData, levels } = ctx.GB._test, full = { pre: 20, mid: 20, post: 30, final: 30 }, mk = (room, n, p) => Array.from({ length: n }, (_, i) => ({ id: room + '-' + i, grade: 1, room, ...p })), A = { pre: 20, mid: 20, post: 25, final: 25 }, B35 = { pre: 15, mid: 15, post: 23, final: 23 };
  const b = { term: '1/2569', credit: 0.5, dept: 'การงานอาชีพ', code: 'ง21101', course: 'x <b>', name: 'ครู', rooms: ['1/9', '1/1'], full, students: [...mk(1, 38, A), ...mk(1, 1, B35), ...mk(1, 1, { flag: 'ร' }), ...mk(9, 34, A), ...mk(9, 5, B35), ...mk(9, 1, { pre: 15, mid: 15, post: 20, final: 21 })] }, d = coverData(b, '1');
  assert.equal(d.rows.map((r) => [r.x, r.all, r.sat, r.avg.toFixed(4)].join()).join(' '), '1/1,40,39,3.9872 1/9,40,40,3.9125');   // the first two lines of ตย.ปพ.5
  assert.equal([d.sum.all, d.sum.sat, d.sum.c[4], d.sum.c['ร']].join(), '80,79,72,1'); const h = cover(b, '1');
  assert.ok(h.includes('ม.1/1,9') && h.includes('1 ชั่วโมง') && h.includes('90.00') && h.includes('&lt;b>') && (h.match(/ลงชื่อ/g) || []).length === 6); assert.equal(levels({ rooms: ['2/1', '6/3', '2/9'] }).join(), '2,6');
});
t('TK Follow Up: the page never reads the tables, the database keeps them closed', () => {
  const m = fs.readFileSync(new URL('../db/migrations/20261224120000_follow_up.sql', import.meta.url), 'utf8'), j = fs.readFileSync(new URL('../js/followup.js', import.meta.url), 'utf8');
  assert.ok(!j.includes('.from(') && !/create policy/.test(m) && /revoke all on public\.%I from public, anon, authenticated/.test(m) && !/'40001'/.test(m));
});
vm.runInContext(fs.readFileSync(new URL('../js/coach.js', import.meta.url), 'utf8'), Object.assign(ctx, { window: Object.assign(ctx.window, { addEventListener() {} }) }));
t('นิเทศการจัดการเรียนรู้: 20 items = 30/25/20/25, a level is averaged first, a missing level is never 0, the form is escaped', () => {
  const { sumUp, gradeOf, missing, sheet, totalOf, sideSum, ITEMS, SIDES } = ctx.NS._test, v = (level, total) => ({ level, total });
  assert.equal(SIDES.map(([, , l]) => l.length * 5).join('/'), '30/25/20/25'); assert.equal(ITEMS.length, 20);
  const brief = sumUp([v('head', 98), v('peer', 95)]); assert.equal([brief.avg, brief.done, brief.pass].join(), '96.5,2,true');   // the owner's example
  const two = sumUp([v('peer', 80), v('peer', 90), v('exec', 95)]); assert.equal([two.lv.peer.avg, two.avg, two.done].join(), '85,90,2');
  const one = sumUp([v('peer', 80), v('peer', 90)]); assert.equal([one.done, one.pass, one.avg].join(), '1,false,85'); assert.equal(sumUp([]).avg, null);
  assert.equal([81, 80, 79, 60, 20].map(gradeOf).join(), 'ดีมาก,ดีมาก,ดี,พอใช้,ควรปรับปรุง');
  const items = Object.fromEntries(ITEMS.map((i) => [i.id, 4])); assert.equal([totalOf(items), sideSum(items, 's2')].join(), '80,20');
  assert.equal(missing({ items: {}, course: '', starts: '09:00', ends: '08:00' }).length, 5);
  const x = { items: { ...items, q1: 5 }, notes: { q1: '<i>n' }, info: { rank: '<b>r' }, name: '<u>a', by_name: 'ข', dept: 'ไทย', level: 'peer', term: '2/2569', code: 'ท1', course: '<s>c', grade: 1, room: 2, starts: '08:30:00', ends: '09:20:00', day: '2026-12-25', found: '<img src=x>' };
  assert.equal(missing(x).length, 0); const h = sheet(x); assert.ok(!/<i>n|<b>r|<u>a|<s>c|<img src=x>/.test(h) && h.includes('81 / 100 คะแนน') && h.includes('08.30 – 09.20 น.')); assert.equal((h.match(/✓/g) || []).length, 21);
  const js = fs.readFileSync(new URL('../js/coach.js', import.meta.url), 'utf8'), sql = fs.readFileSync(new URL('../db/migrations/20261227100000_teaching_supervision.sql', import.meta.url), 'utf8');
  assert.ok(!/esc\(p\.name\)\}<\/b> \$\{lvBadge/.test(js) && js.includes('นิเทศในฐานะ'));   // a role badge beside a teacher's name is the supervisor's
  const { overlaps, actsOf, roomOf } = ctx.NS._test, a = { id: 'a', status: 'accepted', day: '2026-12-28', starts: '10:00:00', ends: '10:50:00', user_id: 't', by_user: 's' };
  assert.equal(overlaps([a, { ...a, id: 'b', starts: '10:30:00', ends: '11:00:00', user_id: 'x' }, { ...a, id: 'c', starts: '10:50:00', ends: '11:40:00' }, { ...a, id: 'd', user_id: 'x', by_user: 'y' }, { ...a, id: 'e', status: 'waiting' }], a).map((r) => r.id).join(), 'b');
  assert.equal(actsOf({ status: 'waiting', side: 'by', turn: true }, '', true).join(), 'accept,reject'); assert.equal(actsOf({ status: 'waiting', side: 'to' }, '', true).join(), 'cancel');
  assert.equal(actsOf({ status: 'accepted', side: 'by', day: '2026-12-28' }, '2026-12-27', true).join(), 'move,cancel'); assert.equal(actsOf({ status: 'accepted', side: 'by', day: '2026-12-28' }, '2026-12-28', true).join(), 'start,move,cancel');
  assert.equal(actsOf({ status: 'accepted' }, '2026-12-28', true).length, 0); assert.equal(actsOf({ status: 'proposed', side: 'to', turn: true }, '', true).join(), 'accept,propose,cancel'); const sl = { grade: 4, room: 12, subject: 'คณิต', place: '845' }, ro = (x) => { const o = roomOf(x, sl); return [o.course, o.grade, o.room, o.place].join('|'); };
  assert.equal(ro('ม.4/12 · 845'), 'คณิต|4|12|845'); assert.equal(ro('2/6'), '|2|6|'); assert.equal(ro('ห้อง 845'), '|||ห้อง 845'); assert.equal(ro('ม.4/123'), '|||ม.4/123'); assert.equal(ro(''), '|||');
  assert.ok(!/\.from\('ns_/.test(js) && !/(^|[^.\w])(confirm|alert|prompt)\(/m.test(js)); assert.ok(sql.includes('enable row level security') && sql.includes('zz_readonly_guard') && !/'40001'/.test(sql));
});

vm.runInContext(fs.readFileSync(new URL('../js/coachreport.js', import.meta.url), 'utf8'), ctx);
t('นิเทศการจัดการเรียนรู้ report: level first per person and side, group = mean of the supervised, a year needs both terms, escaped', () => {
  const R = ctx.NSR._test; R.use(ctx.NS._test.KIT);
  const v = (user_id, level, total, s1) => ({ user_id, name: user_id, dept: 'ก', level, total, sums: { s1, s2: 20, s3: 16, s4: 20 }, by_name: '<b>x', course: '<i>c', code: '', grade: 1, room: 2, day: '2026-12-25', starts: '08:30:00', ends: '09:20:00' });
  const S = { people: [{ id: 'a', name: '<u>a', dept: 'ก', plan: 1, media: 1 }, { id: 'b', name: 'b', dept: 'ก', plan: 1, media: 0 }, { id: 'c', name: 'c', dept: 'ข', plan: 0, media: 0 }], visits: [v('a', 'peer', 80, 20), v('a', 'peer', 90, 30), v('a', 'head', 95, 27), v('b', 'exec', 70, 21), v('z', 'peer', 60, 15)] };
  const l = R.people(S), a = l[0], g = R.group(l); assert.equal([a.s.avg, a.side.s1, a.s.pass].join(), '90,26,true'); assert.equal(l.length, 4);   // z has left the school
  assert.equal([g.n, g.some, g.pass, g.docs, g.visits, g.avg, g.side.s1, g.lv.peer.n, g.lv.peer.avg].join(), '4,3,1,1,5,73.33,20.67,2,72.5'); assert.equal(R.byDept(l).map((x) => x.dept + x.n).join(), 'ก3,ข1');
  const pr = R.progress([{ term: '2/2569', l }, { term: '1/2569', l: l.slice(0, 2) }, { term: '2/2568', l }]); assert.equal(pr.map((x) => x.label + ':' + x.pass).join(), 'ปีการศึกษา 2569:1,ภาคเรียน 2/2569:1,ภาคเรียน 1/2569:1,ภาคเรียน 2/2568:1');
  const none = R.group([]); assert.equal(none.avg, null);
  const h = R.summary('2/2569', '<s>', g, R.byDept(l), l) + R.one('2/2569', a); assert.ok(!/<u>a|<b>x|<i>c|<s>|NaN|undefined/.test(h)); assert.ok(h.includes('75') || h.includes('3 คน (75%)'));
  const x = R.excel(l, R.byDept(l), [{ dept: 'ก', name: 'a', by_name: 'b', level: 'head', day: '', starts: '', ends: '', course: '', grade: 1, room: 1, status: 'waiting' }], pr); assert.equal(Object.values(x).map((r) => r.length).join(), '2,4,5,1,4'); assert.equal(x['รายบุคคล'][0]['เพื่อนครู (เฉลี่ย)'], 85);
});

vm.runInContext(fs.readFileSync(new URL('../js/planreport.js', import.meta.url), 'utf8'), ctx);
t('ประกอบรายงานแผน: the owner\'s table (mean, S.D., %), E1/E2 of complete students only, ten highest, escaped', () => {
  const R = ctx.PR._test, full = { pre: 20, mid: 20, post: 30, final: 30 }, tot = { 4: 80, 3.5: 75, 3: 70, 2.5: 65, 2: 60, 1.5: 55, 1: 50 }; let no = 0;
  const room = (r, c) => c.flatMap((n, i) => Array.from({ length: n }, () => { const g = [4, 3.5, 3, 2.5, 2, 1.5, 1][i], x = tot[g] - 30; return { id: String(38000 + ++no), name: '<b>' + no, grade: 2, room: r, no, pre: 10, mid: 10, post: x, final: 10, transfer: null, flag: '' }; }));
  const st = [...room(4, [21, 6, 5, 3, 2, 1, 0]), ...room(24, [16, 3, 4, 1, 2, 2, 2])]; st.push({ ...st[0], id: 'w', final: null }, { ...st[0], id: 'r', flag: 'ร' }); st[1].final = 25;
  const b = { code: '<i>', course: 'x', term: '2/2569', name: '<u>', credit: 1, rooms: ['2/24', '2/4'], full, students: st }, d = R.build(b), a = d.rooms[0], z = d.rooms[1];
  assert.equal([a.room, a.n, a.avg.toFixed(2), a.sd.toFixed(2), a.p[0].toFixed(2), a.no].join(), '2/4,38,3.50,0.70,55.26,1'); assert.equal([z.n, z.avg.toFixed(2), z.sd.toFixed(2)].join(), '30,3.27,1.01');
  assert.equal(a.c.map((x) => (x == null ? '-' : x)).join(), '21,6,5,3,2,1,-,-'); assert.equal([d.all.n, d.top34, d.wait, d.total].join(), '68,55,1,70');
  assert.equal([d.e1.n, d.e1.full, d.e2.n, d.e2.full, d.e2.avg.toFixed(2)].join(), '68,70,68,30,10.22'); assert.equal(d.best.length + ' ' + d.best[0].total + ' ' + d.best[0].id, '10 95 38002'); assert.equal(d.best[0].room, '2/4'); assert.ok(d.tie > 0);
  const h = R.sheet(b, d) + R.word(b, d); assert.ok(!/<b>\d|<i>|<u>|NaN|undefined/.test(h)); assert.ok(h.includes('55.26')); assert.equal(R.build({ ...b, students: [] }).all.n, 0);
});

{ // งานสารบรรณ (27 Dec 2026): shared saraban.js = the THK-Repair master; menu / page / bell / notice link wired in app.js
  const mine = fs.readFileSync(new URL('../js/saraban.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const master = new URL('../../THK-Repair/js/saraban.js', import.meta.url);
  if (fs.existsSync(master)) assert.equal(mine, fs.readFileSync(master, 'utf8').replace(/\r\n/g, '\n'), 'copy the master js/saraban.js');
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(/window\.Sb && Sb\.on\(\) \? `<div class="nav-label">สารบรรณ/.test(app), 'menu only when Sb.on()');
  assert.ok(/Sb\.route\(path\.slice\(3\), q\)/.test(app) && /site: 'acad', dept: 'acad'/.test(app), 'page + init');
  assert.ok(/\|sb\|admins\|academic\)/.test(app), 'bell notices may link #/sb');
  const ix = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(ix.indexOf('js/saraban.js') > 0 && ix.indexOf('js/saraban.js') < ix.indexOf('js/app.js'), 'loaded before app.js');
} n++; console.log('ok', 'งานสารบรรณ: shared page wired (menu, page, bell link)');

console.log(`${n} pass`);
