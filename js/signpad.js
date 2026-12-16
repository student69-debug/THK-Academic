/* Signature pad (finger, stylus or mouse) → white JPEG. Copied from Student Life js/leave.js signPad / signField
   (student-affairs-web commit 9bf97ac); keep in step by hand. Used by แบบจัดสอนแทน / แลกคาบ (js/subform.js). */
(function () {
  const { esc } = UI;
  function pad(root) {
    const c = root.querySelector('canvas.sign-pad'), g = c.getContext('2d');
    let drawn = false, last = null;
    const fit = () => { const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1; c.width = Math.round(r.width * k); c.height = Math.round(r.height * k);
      g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, r.width, r.height); g.lineWidth = 2.4; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#0b1d6b'; drawn = false; };
    const pt = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!drawn) fit(); c.setPointerCapture(e.pointerId); last = pt(e); g.beginPath(); g.arc(last[0], last[1], 1.1, 0, 7); g.fillStyle = '#0b1d6b'; g.fill(); drawn = true; });
    c.addEventListener('pointermove', (e) => { if (!last) return; const p = pt(e); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); last = p; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => c.addEventListener(t, () => { last = null; }));
    root.querySelector('[data-sign-clear]').addEventListener('click', fit);
    // size the drawing to the box once it is laid out (and again on rotation while still blank)
    new ResizeObserver(() => { if (!drawn) fit(); }).observe(c);
    return { empty: () => !drawn, blob: () => new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9)) };
  }
  const field = (who) => `<div class="field full sign-box"><label>ลายมือชื่อ${esc(who)} <span class="req">*</span></label><canvas class="sign-pad" aria-label="ช่องลงลายมือชื่อ"></canvas>
    <div class="actions" style="justify-content:space-between;flex-wrap:wrap"><span class="help">เซ็นด้วยนิ้ว ปากกา หรือเมาส์ในกรอบด้านบน</span><button type="button" class="btn ghost sm" data-sign-clear>ล้าง เซ็นใหม่</button></div></div>`;
  window.SignPad = { pad, field };
})();
