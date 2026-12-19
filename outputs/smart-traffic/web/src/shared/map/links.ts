// Đường dẫn sang 3D kèm tham số focus là ID nút giao (HX-01…).
// Ghi chú: outputs/hcmc-poc chưa đọc tham số focus (xem tasks/M3-MAP/STATUS.md);
// nút vẫn mở đúng /3d?focus=<ID> để lát 3D sau nhận.

export function threeDFocusHref(junctionId: string): string {
  const id = junctionId.trim();
  return `/3d?focus=${encodeURIComponent(id)}`;
}
