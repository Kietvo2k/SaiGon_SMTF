import type { QrMatrix } from '../../../../../../shared/ports/qr.ts';

interface Props {
  matrix: QrMatrix;
  label: string;
  className?: string;
}

// Vẽ ma trận QR từ cổng PaymentQR cục bộ thành SVG nội tuyến (không gọi mạng, có vùng trắng yên 4 ô).
export function QrSvg({ matrix, label, className }: Props) {
  const quiet = 4;
  const total = matrix.size + quiet * 2;
  let path = '';
  for (let y = 0; y < matrix.modules.length; y += 1) {
    const row = matrix.modules[y];
    for (let x = 0; x < row.length; x += 1) {
      if (row[x]) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${total} ${total}`}
      role="img"
      aria-label={label}
      className={className}
      shapeRendering="crispEdges"
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
