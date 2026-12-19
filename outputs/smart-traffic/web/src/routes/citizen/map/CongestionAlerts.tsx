import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HEAT_COLORS_32 } from '@/lib/heat';
import { FORECAST_HORIZONS_MIN } from '@/shared/map/forecast';
import type { ForecastResult, JunctionForecast } from '@/shared/map/types';

export interface CongestionAlertsProps {
  forecast: ForecastResult | null;
  loading?: boolean;
  error?: string | null;
  selectedJunctionId?: string | null;
  onSelectJunction?: (junctionId: string) => void;
}

function AlertRow({ item, selected, onSelect }: { item: JunctionForecast; selected?: boolean; onSelect?: (id: string) => void }) {
  const color = HEAT_COLORS_32[item.band] ?? HEAT_COLORS_32[0];
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect?.(item.junctionId)}
        aria-pressed={selected}
        className="flex w-full items-start gap-2 rounded-md border p-2 text-left text-sm transition-colors hover:bg-accent"
      >
        <span
          className="mt-1 h-3 w-3 shrink-0 rounded-full border"
          style={{ background: color }}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{item.junctionName}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {item.junctionId} · {item.roadName}
          </span>
        </span>
        <span className="shrink-0 text-right text-xs">
          <Badge variant="secondary" className="mb-1">{item.levelLabel}</Badge>
          <span className="block text-muted-foreground">
            {Math.round(item.prob * 100)}% · mức {Math.round(item.level * 100)}%
          </span>
        </span>
      </button>
    </li>
  );
}

export function CongestionAlerts({ forecast, loading, error, selectedJunctionId, onSelectJunction }: CongestionAlertsProps) {
  const horizons = forecast?.horizonsMin?.length ? forecast.horizonsMin : [...FORECAST_HORIZONS_MIN];
  const first = String(horizons[0] ?? 15);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          Cảnh báo kẹt +15/+30/+60 phút
        </CardTitle>
        <CardDescription>
          Top nút giao theo dự báo kẹt{forecast ? ` · giờ dữ liệu ${forecast.hour}:00` : ''}
          {forecast ? ` · ${forecast.alerts.length} cảnh báo đạt ngưỡng 60%` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading && !forecast && <p className="text-sm text-muted-foreground" role="status">Đang tải dự báo…</p>}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {forecast && (
          <Tabs defaultValue={first}>
            <TabsList className="grid w-full grid-cols-3">
              {horizons.map(horizon => (
                <TabsTrigger key={horizon} value={String(horizon)}>+{horizon} phút</TabsTrigger>
              ))}
            </TabsList>
            {horizons.map(horizon => {
              const rows = forecast.ranked.filter(item => item.horizonMin === horizon);
              const alertCount = forecast.alerts.filter(item => item.horizonMin === horizon).length;
              return (
                <TabsContent key={horizon} value={String(horizon)} className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    {alertCount > 0 ? `${alertCount} nút vượt ngưỡng cảnh báo.` : 'Chưa có nút nào vượt ngưỡng 60%; hiển thị top nút cao nhất.'}
                  </p>
                  {rows.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Chưa có dữ liệu dự báo cho mốc này.</p>
                  ) : (
                    <ol className="space-y-1.5">
                      {rows.map(item => (
                        <AlertRow
                          key={`${item.horizonMin}-${item.junctionId}`}
                          item={item}
                          selected={selectedJunctionId === item.junctionId}
                          onSelect={onSelectJunction}
                        />
                      ))}
                    </ol>
                  )}
                </TabsContent>
              );
            })}
          </Tabs>
        )}
        {!forecast && !loading && !error && (
          <p className="text-sm text-muted-foreground">Chưa có dữ liệu dự báo.</p>
        )}
        {forecast && forecast.alerts.length === 0 && (
          <div className="mt-2">
            <Button type="button" variant="ghost" size="sm" disabled>
              Chưa có cảnh báo vượt ngưỡng
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
