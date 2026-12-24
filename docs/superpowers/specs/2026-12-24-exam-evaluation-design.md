# ประเมินการจัดสอบ — design (owner approved 24 Dec 2026, chose ก = anonymous)

**Why:** งานวัดผล wants the paper form "แบบประเมินผลการดำเนินงานและการพัฒนาการจัดสอบ" answered online, with the results ready to report.

**Approaches:** (1) a menu in TK-Academic, picked: accounts, bell, admins and printing exist. (2) Google Form: no "who has not answered", no school report. (3) printed form: typing by hand.

- Menu `#/ev` (key `ev`), js/examval.js. Tabs: ตอบแบบประเมิน · สรุปผล (menu admins, executives) · ตั้งค่า (menu admins) · ประวัติ.
- Answering: 4 parts as in the file; status may be several; กลุ่มสาระ prefilled; 20 items 1–5 required; "ไม่พบปัญหา" excludes the others; suggestions optional; one answer per person, editable until closed.
- **Anonymous:** answers carry no user and no time. Admins see who has answered (yes / no) and totals, never one person's answer. Fewer than 3 answers, also after a filter, shows nothing. Someone with direct database access could still join ev_links to ev_answers (needed so a person can edit their own).
- Results: counts, mean, SD (n−1), level per item / side / overall; problems; suggestions; filter by status and กลุ่มสาระ; A4 report; Excel. Levels 4.51 / 3.51 / 2.51 / 1.51.
- Rounds: a new one is a copy of an earlier one; questions lock at the first answer.
- Not built: automatic reminders, per-room answers, student respondents.
