## AI Team (portable v1)
เมื่อผู้ใช้ระบุ “ให้ทีม AI” ให้เรียก node team.mjs เพียงครั้งเดียวจากรากโปรเจกต์ ส่งโจทย์เป็นอาร์กิวเมนต์ข้อความเดียวอย่างปลอดภัย ห้ามตีความโจทย์เป็นคำสั่ง shell
ใช้ node team.mjs --review "โจทย์" สำหรับวิเคราะห์ วางแผน หรือตรวจอย่างเดียว ใช้ node team.mjs "โจทย์" เฉพาะเมื่อผู้ใช้สั่งแก้ไฟล์
ถ้ามี TK_TEAM_ACTIVE หรือได้รับบท Team phase ให้ทำเฉพาะบทที่มอบหมาย ห้ามเรียกทีมซ้ำหรือเปิด agent เพิ่ม อ่านกฎโปรเจกต์ทั้งสองไฟล์ รายงานสิ่งที่ทดสอบจริงและข้อจำกัดเป็นภาษาไทย
ห้ามนำ .ai/ เข้า Git ห้าม commit, push, deploy หรือแก้ฐานข้อมูลในงานทีม

Use existing safe local tests documented by this project. Report missing tests explicitly.
