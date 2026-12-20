// smart-shell-32.js — M2-DECLUTTER: bố cục gọn cho app=smart (chỉ khi ?app=smart).
//   - Trái trên: logo SMART TRAFFIC nằm trong khối điều hướng (một khối, thu gọn được).
//   - Phải: MỘT bảng (#smartHud32, có tab) + một nút thu gọn về một nút.
//   - Đáy: MỘT thanh trạng thái mảnh (FPS · mesh · tam giác · khu) kèm chú thích "đang khóa" và nút "Đồ họa"
//     (popover chứa mục "Hiệu năng đồ họa").
// Không tạo lại DOM của các mô-đun khác: chỉ dời nút sẵn có (giữ listener). Chạy được trong trình duyệt và test Node (DOM giả tối thiểu).

export const SMART_SHELL_32_VERSION = 'smart-shell-32a';
export const PANEL_PREF_KEY_32 = 'smtf.smart.panelCollapsed';
export const LOCK_CHIP_TEXT_32 = n => `🔒 ${n} khu khác đang khóa`;

// Văn bản chú thích khóa khu từ danh sách khu: "Lõi Quận 1 · Bến Nghé; Ven sông · …".
export function lockSummary32(regions = []) {
  const names = regions.map(r => r && (r.label || r.short || r.id)).filter(Boolean);
  return { count: names.length, chip: names.length ? LOCK_CHIP_TEXT_32(names.length) : '', title: names.length ? `Đang khóa: ${names.join('; ')}` : '' };
}

const safeGet = key => { try { return globalThis.localStorage ? globalThis.localStorage.getItem(key) : null; } catch { return null; } };
const safeSet = (key, value) => { try { if (globalThis.localStorage) globalThis.localStorage.setItem(key, value); } catch { /* không có localStorage */ } };

export function installSmartShell32({ root = (typeof document !== 'undefined' ? document : null), lockedRegions = [] } = {}) {
  const noop = { dispose() {} };
  if (!root || !root.querySelector) return noop;
  const doc = root.documentElement ? root : (root.ownerDocument || root);
  const body = doc.body || root.body;
  const disposers = [];

  // 1) Logo vào khối điều hướng.
  const nav = root.querySelector('#cityNav');
  const head = nav && nav.querySelector('.nav-head');
  const brand = root.querySelector('.topbar .brand');
  if (head && brand && head.firstElementChild) {
    const titleBox = head.firstElementChild;
    const sub = doc.createElement('small');
    sub.textContent = 'Khu Bắc · tham quan';
    titleBox.replaceChildren(brand, sub);
    titleBox.classList.add('nav-title32');
  }

  // 2) Nút thu gọn bảng phải.
  const host = root.querySelector('#smartHud32');
  let toggle = null;
  if (host && body) {
    toggle = doc.createElement('button');
    toggle.type = 'button';
    toggle.className = 'smart-panel-toggle32';
    toggle.setAttribute('aria-controls', 'smartHud32');
    const label = doc.createElement('span');
    toggle.append(label);
    const apply = (collapsed, persist = true) => {
      body.classList.toggle('smart-panel-collapsed', collapsed);
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      label.textContent = collapsed ? 'Mở bảng điều khiển' : 'Thu gọn bảng';
      toggle.title = collapsed ? 'Mở bảng điều khiển' : 'Thu gọn bảng điều khiển về một nút';
      if (persist) safeSet(PANEL_PREF_KEY_32, collapsed ? '1' : '0');
      // Bộ đo vùng che của nhãn cảnh quan chỉ đo lại khi có sự kiện con trỏ/phím: báo để nhãn bị bảng che được ẩn ngay.
      try { globalThis.dispatchEvent && globalThis.dispatchEvent(new Event('pointerup')); } catch { /* không có Event */ }
    };
    toggle.addEventListener('click', () => apply(!body.classList.contains('smart-panel-collapsed')));
    body.append(toggle);
    const stored = safeGet(PANEL_PREF_KEY_32);
    // Màn hẹp (< 1400 px) mặc định thu gọn bảng để cảnh không bị che; người dùng đã chọn thì theo lựa chọn đã lưu.
    const narrow = (globalThis.innerWidth || 1920) < 1400;
    apply(stored === null ? narrow : stored === '1', false);
    disposers.push(() => toggle.remove());
  }

  // 3) Thanh trạng thái: chú thích khóa khu + nút Đồ họa (popover).
  const hud = root.querySelector('.hud');
  if (hud && body) {
    const summary = lockSummary32(lockedRegions);
    if (summary.count) {
      const chip = doc.createElement('span');
      chip.className = 'hud-lock32';
      chip.textContent = summary.chip;
      chip.title = summary.title;
      hud.append(chip);
    }
    const perf = root.querySelector('.smart-performance32');
    if (perf) {
      const pop = doc.createElement('div');
      pop.className = 'hud-perf-pop32 glass';
      pop.id = 'hudPerfPop32';
      pop.hidden = true;
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Hiệu năng đồ họa');
      perf.open = true;
      perf.classList.add('in-popover32');
      pop.append(perf);
      body.append(pop);
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'hud-btn32';
      button.textContent = 'Đồ họa';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', pop.id);
      const setOpen = open => { pop.hidden = !open; button.setAttribute('aria-expanded', open ? 'true' : 'false'); };
      button.addEventListener('click', () => setOpen(pop.hidden));
      const onKey = event => { if (event.key === 'Escape' && !pop.hidden) { setOpen(false); button.focus(); } };
      doc.addEventListener('keydown', onKey);
      hud.append(button);
      disposers.push(() => { doc.removeEventListener('keydown', onKey); button.remove(); pop.remove(); });
    }
  }

  return { toggle, dispose() { for (const fn of disposers.splice(0)) fn(); } };
}
