/* A long <select> of people with a search box (owner, 24 Dec 2026: "ให้สามารถพิมพ์ ค้นหาครูได้").
   Wrap it: <div class="find-sel"><select …>…</select></div>. The select stays the real field (value, change event, required);
   a tap / Enter opens this window instead of the browser's own list. An option "+ …" is only the prompt, so it is not listed. */
(function () {
  const norm = (s) => String(s || '').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const match = (text, q) => { const t = norm(text); return norm(q).split(' ').every((w) => t.includes(w)); };

  function open(sel) {
    if (!sel || sel.disabled || document.querySelector('.fsel')) return;
    const title = sel.getAttribute('aria-label') || (sel.closest('.field') && sel.closest('.field').querySelector('label') || {}).textContent || 'เลือกครู';
    const d = document.createElement('dialog'); d.className = 'fsel'; d.setAttribute('aria-label', title);
    d.innerHTML = '<div class="fsel-head"><b></b><button type="button" class="icon-btn" data-x aria-label="ปิด">✕</button></div><input class="input" type="search" placeholder="พิมพ์เพื่อค้นหา" aria-label="ค้นหา" autocomplete="off"><div class="fsel-list"></div><div class="fsel-none muted" hidden>ไม่พบรายการที่ค้นหา</div>';
    d.querySelector('b').textContent = title; d.querySelector('input').placeholder = sel.dataset.find || 'พิมพ์ชื่อครูเพื่อค้นหา';
    const list = d.querySelector('.fsel-list'), q = d.querySelector('input');
    [...sel.options].forEach((o, i) => {
      if (o.disabled || (!o.value && o.text.trim().startsWith('+'))) return;
      const b = document.createElement('button'); b.type = 'button'; b.dataset.i = i; b.textContent = o.text;
      if (i === sel.selectedIndex) b.setAttribute('aria-current', 'true');
      list.append(b);
    });
    if (!list.children.length) { const n = d.querySelector('.fsel-none'); n.textContent = 'ยังไม่มีรายการให้เลือก'; n.hidden = false; }
    const shown = () => [...list.children].filter((b) => !b.hidden);
    const pick = (b) => {
      d.close();
      if (!sel.isConnected || Number(b.dataset.i) === sel.selectedIndex) return;
      sel.selectedIndex = Number(b.dataset.i);
      ['input', 'change'].forEach((n) => sel.dispatchEvent(new Event(n, { bubbles: true })));
    };
    q.addEventListener('input', () => {
      [...list.children].forEach((b) => { b.hidden = !match(b.textContent, q.value); });
      list.scrollTop = 0; d.querySelector('.fsel-none').hidden = !!shown().length;
    });
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-x]')) return d.close(); const b = e.target.closest('[data-i]'); if (b) pick(b); });
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();   // Esc closes only this list, not the form behind it
      const all = shown(), at = all.indexOf(document.activeElement);
      if (e.key === 'Enter' && e.target === q) { e.preventDefault(); if (q.value.trim() && all.length === 1) pick(all[0]); else if (all[0]) all[0].focus(); }
      else if (e.key === 'ArrowDown' && all.length) { e.preventDefault(); all[Math.min(at + 1, all.length - 1)].focus(); }
      else if (e.key === 'ArrowUp' && at >= 0) { e.preventDefault(); (all[at - 1] || q).focus(); }
    });
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal(); q.focus();
    const cur = list.querySelector('[aria-current]'); if (cur) cur.scrollIntoView({ block: 'center' });
  }

  document.addEventListener('click', (e) => { const w = e.target.closest && e.target.closest('.find-sel'); if (w) open(w.querySelector('select')); });
  document.addEventListener('keydown', (e) => {
    if (!e.target.matches || !e.target.matches('.find-sel select') || e.ctrlKey || e.metaKey || e.key === 'Tab' || e.key === 'Shift' || e.key === 'Escape') return;
    e.preventDefault(); open(e.target);
  });
  window.FindSelect = { match };
})();
