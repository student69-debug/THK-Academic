# ตรวจแผนการสอน: หน้าต่างแบ่ง 2 ฝั่ง (22 Dec 2026)

**Intent (owner):** "เวลาตรวจแผน ไม่ต้องโหลด … แบ่งเป็น 2 จอ แบบปอปอัพ ดูไฟล์ซ้าย แผนเลื่อนลงได้ ขวาแบบประเมิน · ดูในคอมได้อย่างเดียว ส่วนโทรศัพท์ผมคิดไม่ออก". Chose ก = the right side is today's check (ข้อเสนอแนะ + ผ่าน / ส่งกลับให้แก้), no scored rubric yet.

**Goals:** a checker reads the PDF and decides in one window, no new tab / download on a computer.
**Non-goals:** scored rubric (ข, later when the school gives the items), PDF rendering library, any database change.

**Approaches considered:** (1) browser's own PDF viewer in an iframe on computers, phones keep "open file" — picked: no new code to load, zoom / search / scroll come free. (2) pdf.js everywhere — heavier (~400 KB), more code; kept as the next step if phones need inline reading (Android Chrome cannot show a PDF inline and saves it first). (3) side-by-side on phones too — screen too narrow, iPhone shows only page 1 of a PDF in a frame.

**Design:**
- Computers (≥ 1000 px): the check window and the view window (ภาพรวม) are nearly full screen. Left ≈ 2/3 = the PDF in an iframe (blob link from acad-drive, the same one "open" used), file buttons above it when there are several, button "เปิดในแท็บใหม่". Right ≈ 1/3 = teacher, group, sent date, teacher's note, ข้อเสนอแนะ, history; scrolls by itself; buttons ส่งกลับให้แก้ / ผ่าน stay in the window footer.
- Narrower screens: no left side; the file list opens each PDF as before (phone's own viewer), the form below.
- The PDF loads only on a wide screen (one file at a time, when its button is pressed); turning a screen wide later loads it.
- Page only; rights unchanged (acad-drive / RLS decide who gets the file).
