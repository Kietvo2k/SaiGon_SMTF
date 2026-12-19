import { Clock, Leaf, Route as RouteIcon, Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { RoutePlan } from '@/shared/map/routing';

const MODE_LABEL: Record<string, string> = {
  car: 'Ô tô',
  motorbike: 'Xe máy',
  bicycle: 'Xe đạp',
  walk: 'Đi bộ'
};

function formatKm(meters: number): string {
  return `${(meters / 1000).toFixed(2)} km`;
}

export interface RouteSummaryProps {
  plan: RoutePlan | null;
  loading?: boolean;
  error?: string | null;
  fromLabel?: string;
  toLabel?: string;
}

export function RouteSummary({ plan, loading, error, fromLabel, toLabel }: RouteSummaryProps) {
  if (loading && !plan) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <RouteIcon className="h-4 w-4" aria-hidden="true" />
            Lộ trình né kẹt
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground" role="status">Đang tính tuyến…</p>
        </CardContent>
      </Card>
    );
  }
  if (error) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <RouteIcon className="h-4 w-4" aria-hidden="true" />
            Lộ trình né kẹt
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive" role="alert">{error}</p>
        </CardContent>
      </Card>
    );
  }
  if (!plan) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <RouteIcon className="h-4 w-4" aria-hidden="true" />
            Lộ trình né kẹt
          </CardTitle>
          <CardDescription>Chọn điểm đi và điểm đến để xem lộ trình né kẹt.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  if (!plan.found) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <RouteIcon className="h-4 w-4" aria-hidden="true" />
            Lộ trình né kẹt
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive" role="alert">
            Không tìm được tuyến giữa hai điểm đã chọn{plan.reason ? ` (${plan.reason})` : ''}.
          </p>
        </CardContent>
      </Card>
    );
  }
  const samePoint = plan.detour.segments.length === 0 && plan.shortest.segments.length === 0;
  const co2Text =
    plan.co2DeltaGrams < 0
      ? `Tiết kiệm ${Math.abs(plan.co2DeltaGrams)} g CO₂`
      : plan.co2DeltaGrams > 0
        ? `Phát thải thêm ${plan.co2DeltaGrams} g CO₂`
        : 'Không đổi CO₂';

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <RouteIcon className="h-4 w-4" aria-hidden="true" />
            Lộ trình né kẹt
          </CardTitle>
          <Badge variant={plan.differs ? 'default' : 'secondary'}>
            {plan.differs ? 'Khác tuyến ngắn nhất' : 'Trùng tuyến ngắn nhất'}
          </Badge>
        </div>
        <CardDescription>
          {fromLabel ?? plan.from} → {toLabel ?? plan.to} · {MODE_LABEL[plan.mode] ?? plan.mode}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {samePoint ? (
          <p className="text-sm text-muted-foreground">
            Điểm đi trùng điểm đến: 0 phút, 0 g CO₂.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-md border p-2">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                  Tuyến né kẹt
                </dt>
                <dd className="mt-1 font-semibold">{plan.detourMinutes} phút · {formatKm(plan.detourDistanceM)}</dd>
              </div>
              <div className="rounded-md border p-2">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Tuyến ngắn nhất
                </dt>
                <dd className="mt-1 font-semibold">{plan.shortestMinutes} phút · {formatKm(plan.shortestDistanceM)}</dd>
              </div>
              <div className="rounded-md border p-2">
                <dt className="text-xs text-muted-foreground">Phút tiết kiệm</dt>
                <dd className="mt-1 text-lg font-semibold">{plan.savedMinutes} phút</dd>
              </div>
              <div className="rounded-md border p-2">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                  CO₂ so với tuyến ngắn nhất
                </dt>
                <dd className="mt-1 font-semibold">{co2Text}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Tuyến né kẹt dùng RouteProvider cục bộ trên road graph khu Bắc, trọng số theo mật độ đoạn.
              {plan.detour.segments.length > 0 ? ` ${plan.detour.segments.length} đoạn.` : ''}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
