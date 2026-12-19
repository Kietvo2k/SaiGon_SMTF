// M2-CAPTURE — nén khung camera thành JPEG trong Web Worker bằng OffscreenCanvas.convertToBlob.
// Nhận pixel RGBA thô từ main thread (đã chuyển ArrayBuffer), lật hàng nếu backend WebGL, trả Blob image/jpeg.
self.onmessage = async ev => {
  const d = ev.data || {};
  try {
    const { id, width, height, quality = 0.8, flip = false } = d;
    const raw = new Uint8ClampedArray(d.buffer);
    let src = raw;
    if (flip) {
      const row = width * 4;
      const out = new Uint8ClampedArray(raw.length);
      for (let y = 0; y < height; y++) {
        const s = (height - 1 - y) * row;
        out.set(raw.subarray(s, s + row), y * row);
      }
      src = out;
    }
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.putImageData(new ImageData(src, width, height), 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    self.postMessage({ id, ok: true, blob });
  } catch (e) {
    self.postMessage({ id: d.id, ok: false, error: String((e && e.message) || e) });
  }
};
