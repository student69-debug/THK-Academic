# THK-Academic as an installable app with Web Push (8 Dec 2026)

Owner: "อยากทำระบบนี้ด้วย ในลักษณะของ Progressive Web App … แจ้งเตือนผ่านทาง Web Push ไปยังโทรศัพท์มือถือ หรือ Computer" — approved "อนุมัติ ทำเลย".

- **Why:** teachers get supervision notices on their phone / computer from a THK-Academic icon, like Student Life.
- **Approach (picked):** reuse Student Life's push system (push_subs, push_queue, push-send, VAPID keys); each device records its app
  (`push_subs.app` life | academic); `private.push_notify` sends a notification to ONE app per person: THK-Academic pages
  (`#/sv…`, `#/tt`, `#/admins`, `#/academic`) to academic devices when the person has any, else to Student Life devices
  (Student Life forwards `#/sv/…`); everything else to Student Life devices only. Rejected: a second push system (duplicate keys / function),
  or sending to every device (duplicates, links the other app cannot open).
- **Site:** manifest.webmanifest, sw.js (copy of Student Life's with its own cache names — one origin), js/push.js (devices saved with
  p_app 'academic', test push p_app 'academic'), "เปิดการแจ้งเตือน" line on the home page, bell count = app icon badge, icons 192 / 512 from the emblem.
- **Not built:** offline data, per-topic notification settings, a THK-Academic-only device list.
- **Limits:** iPhone needs iOS 16.4+ and "เพิ่มไปยังหน้าจอโฮม"; inside the school-domain frameset notifications cannot be turned on.
