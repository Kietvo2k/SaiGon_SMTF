import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Layers, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { useForecast, useJunctions, useLiveSegments, useRouteGraph } from '@/data/traffic';
import { mergeLiveSegments } from '@/data/live-heat';
import { useLiveHeat } from '@/data/live-heat-rtdb';
import { useDataMode } from '@/lib/backend';
import { useT } from '@/i18n';
import { HEAT_COLORS_32, LEVEL_LABELS, LEVEL_RANGES, NO_DATA_COLOR } from '@/lib/heat';
import { fetchRoadsGeometry, type RoadGeometryMap } from '@/shared/map/geo';
import { DEFAULT_ROUTE_MODE, nearestGraphNode, planDetour, type RoutePlan } from '@/shared/map/routing';
import type { RouteMode } from '../../../../../../../shared/ports/route';
import type { JunctionView, SegmentDensity } from '@/shared/map/types';
import { LiveStatus } from '../LiveStatus';
import { LiveHeatBadge } from './LiveHeatBadge';
import { CongestionAlerts } from './CongestionAlerts';
import { JunctionDetail } from './JunctionDetail';
import { MapView } from './MapView';
import { RouteSummary } from './RouteSummary';

const MODE_OPTIONS: { value: RouteMode; label: string }[] = [
  { value: 'car', label: 'Ô tô' },
  { value: 'motorbike', label: 'Xe máy' },
  { value: 'bicycle', label: 'Xe đạp' },
  { value: 'walk', label: 'Đi bộ' }
];

const DEFAULT_FROM = 'HX-04';
const DEFAULT_TO = 'HX-06';
const EMPTY_JUNCTIONS: JunctionView[] = [];
const EMPTY_SEGMENTS: SegmentDensity[] = [];

interface EndpointSelectProps {
  id: string;
  label: string;
  value: string;
  junctions: JunctionView[];
  onChange: (value: string) => void;
}

function EndpointSelect({ id, label, value, junctions, onChange }: EndpointSelectProps) {
  const known = junctions.some(junction => junction.id === value);
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue placeholder="Chọn nút giao" />
        </SelectTrigger>
        <SelectContent>
          {!known && value && <SelectItem value={value}>{value} (điểm trên bản đồ)</SelectItem>}
          {junctions.map(junction => (
            <SelectItem key={junction.id} value={junction.id}>
              {junction.shortName || junction.name} ({junction.id})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function MapPage() {
  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const { t } = useT();
  const segmentsState = useLiveSegments();
  const dataMode = useDataMode();
  const liveHeat = useLiveHeat(dataMode === 'firebase');
  const forecastState = useForecast();
  const junctionsState = useJunctions();
  const graphState = useRouteGraph();
  const junctions = junctionsState.data ?? EMPTY_JUNCTIONS;

  const [from, setFrom] = useState(DEFAULT_FROM);
  const [to, setTo] = useState(DEFAULT_TO);
  const [mode, setMode] = useState<RouteMode>(DEFAULT_ROUTE_MODE);
  const [pickTarget, setPickTarget] = useState<'from' | 'to'>('from');
  const [pickMessage, setPickMessage] = useState('');
  const [selectedJunctionId, setSelectedJunctionId] = useState<string | null>(null);
  const [plan, setPlan] = useState<RoutePlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [roadsByEdge, setRoadsByEdge] = useState<RoadGeometryMap | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  const staticSegments = segmentsState.data?.segments ?? EMPTY_SEGMENTS;
  // Số liệu trạm còn mới thì dùng làm lớp nhiệt; ngược lại giữ lớp tĩnh (nhãn ở LiveHeatBadge).
  const showingLive = liveHeat.status === 'live';
  const segments = useMemo(
    () => (showingLive ? mergeLiveSegments(staticSegments, liveHeat.levels) : staticSegments),
    [showingLive, staticSegments, liveHeat.levels]
  );
  const levels = useMemo(() => {
    const map = new Map<number, number>();
    for (const segment of segments) map.set(segment.edge, segment.level);
    return map;
  }, [segments]);

  useEffect(() => {
    let alive = true;
    fetchRoadsGeometry(`${baseUrl}map/roads.geojson`)
      .then(geometry => {
        if (alive) setRoadsByEdge(geometry);
      })
      .catch(() => {
        if (alive) setRoadsByEdge(null);
      });
    return () => {
      alive = false;
    };
  }, [baseUrl]);

  useEffect(() => {
    const graphDoc = graphState.data;
    if (!graphDoc) return undefined;
    let alive = true;
    setPlanLoading(true);
    setPlanError(null);
    planDetour({ graphDoc, levels, from, to, mode })
      .then(result => {
        if (!alive) return;
        setPlan(result);
        setPlanLoading(false);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setPlanError(error instanceof Error ? error.message : 'Không tính được tuyến.');
        setPlanLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [graphState.data, levels, from, to, mode]);

  function handlePickScenePoint(point: { x: number; z: number }) {
    const nodes = graphState.data?.nodes;
    if (!nodes || nodes.length === 0) {
      setPickMessage('Đồ thị đường chưa tải xong, thử bấm lại.');
      return;
    }
    const node = nearestGraphNode(nodes, point.x, point.z);
    if (!node) return;
    if (pickTarget === 'from') {
      setFrom(node.id);
      setPickMessage(`Điểm đi: ${node.name ? `${node.name} (${node.id})` : node.id}`);
    } else {
      setTo(node.id);
      setPickMessage(`Điểm đến: ${node.name ? `${node.name} (${node.id})` : node.id}`);
    }
  }

  function handleSwap() {
    setFrom(to);
    setTo(from);
  }

  const selectedJunction = selectedJunctionId
    ? junctions.find(junction => junction.id === selectedJunctionId) ?? null
    : null;
  const fromLabel = junctions.find(junction => junction.id === from)?.shortName ?? from;
  const toLabel = junctions.find(junction => junction.id === to)?.shortName ?? to;

  return (
    <section className="mx-auto max-w-[1440px] space-y-4 py-2" aria-labelledby="map-page-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="map-page-title" className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            <MapPin className="h-5 w-5 shrink-0" aria-hidden="true" />
            Bản đồ nhiệt, dự báo và né kẹt khu Bắc
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            MapLibre GL với dữ liệu GeoJSON của repo; ID nút giao và camera trùng 3D và catalog.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/citizen">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Về trang công dân
          </Link>
        </Button>
      </div>

      <LiveStatus />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-3">
          <Card className="overflow-hidden">
            <CardContent className="relative p-0">
              <div className="h-[min(56vw,52vh)] min-h-[280px] w-full sm:h-[52vh] sm:min-h-[340px] lg:h-[620px]">
                <MapView
                  baseUrl={baseUrl}
                  junctions={junctions}
                  segments={segments}
                  plan={plan}
                  roadsByEdge={roadsByEdge}
                  selectedJunctionId={selectedJunctionId}
                  onSelectJunction={id => {
                    setSelectedJunctionId(id);
                    setPickMessage('');
                  }}
                  onPickScenePoint={handlePickScenePoint}
                  onMapError={message => setMapError(current => current ?? message)}
                />
              </div>
              <LiveHeatBadge live={liveHeat} enabled={dataMode === 'firebase'} />
              {segmentsState.loading && (
                <p
                  className="absolute left-2 top-2 rounded bg-background/90 px-2 py-1 text-xs text-muted-foreground shadow"
                  role="status"
                >
                  Đang tải mức nhiệt…
                </p>
              )}
              {mapError && (
                <p className="absolute inset-x-2 bottom-2 rounded bg-destructive/95 px-2 py-1 text-xs text-destructive-foreground" role="alert">
                  {mapError}
                </p>
              )}
              {segmentsState.error && (
                <p className="absolute inset-x-2 top-2 rounded bg-destructive/95 px-2 py-1 text-xs text-destructive-foreground" role="alert">
                  {segmentsState.error}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="h-4 w-4" aria-hidden="true" />
                Chú giải mức nhiệt
              </CardTitle>
              <CardDescription>
                Màu đoạn đường theo mật độ; đoạn chưa có dữ liệu màu xám.
                {showingLive && ` ${t('map.live.legendLive')}`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                {HEAT_COLORS_32.map((color, index) => (
                  <li key={color} className="flex items-center gap-2">
                    <span className="h-3 w-5 shrink-0 rounded-sm border" style={{ background: color }} aria-hidden="true" />
                    <span><b>{LEVEL_LABELS[index]}</b> ({LEVEL_RANGES[index]})</span>
                  </li>
                ))}
                <li className="flex items-center gap-2">
                  <span className="h-3 w-5 shrink-0 rounded-sm border" style={{ background: NO_DATA_COLOR }} aria-hidden="true" />
                  <span>Chưa có dữ liệu</span>
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Điểm đi và điểm đến</CardTitle>
              <CardDescription>Chọn nút giao hoặc bấm trực tiếp trên bản đồ.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                <EndpointSelect
                  id="map-from"
                  label="Điểm đi"
                  value={from}
                  junctions={junctions}
                  onChange={value => setFrom(value)}
                />
                <EndpointSelect
                  id="map-to"
                  label="Điểm đến"
                  value={to}
                  junctions={junctions}
                  onChange={value => setTo(value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={pickTarget === 'from' ? 'default' : 'outline'}
                  aria-pressed={pickTarget === 'from'}
                  onClick={() => setPickTarget('from')}
                >
                  Chọn điểm đi trên bản đồ
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={pickTarget === 'to' ? 'default' : 'outline'}
                  aria-pressed={pickTarget === 'to'}
                  onClick={() => setPickTarget('to')}
                >
                  Chọn điểm đến trên bản đồ
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={handleSwap}>
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  Đổi chiều
                </Button>
              </div>
              <div className="space-y-1">
                <Label htmlFor="map-mode" className="text-xs">Phương tiện</Label>
                <Select value={mode} onValueChange={value => setMode(value as RouteMode)}>
                  <SelectTrigger id="map-mode" aria-label="Phương tiện">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODE_OPTIONS.map(option => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground" role="status">
                {pickMessage || `Bấm trên bản đồ để chọn ${pickTarget === 'from' ? 'điểm đi' : 'điểm đến'}.`}
              </p>
              {segmentsState.data && !showingLive && (
                <Badge variant="secondary">Giờ dữ liệu nhiệt: {segmentsState.data.hour}:00</Badge>
              )}
            </CardContent>
          </Card>

          <RouteSummary
            plan={plan}
            loading={planLoading}
            error={planError}
            fromLabel={fromLabel}
            toLabel={toLabel}
          />

          <CongestionAlerts
            forecast={forecastState.data}
            loading={forecastState.loading}
            error={forecastState.error}
            selectedJunctionId={selectedJunctionId}
            onSelectJunction={setSelectedJunctionId}
          />

          {junctionsState.error && (
            <p className="text-sm text-destructive" role="alert">{junctionsState.error}</p>
          )}

          {selectedJunction && (
            <JunctionDetail
              junction={selectedJunction}
              onSetFrom={id => setFrom(id)}
              onSetTo={id => setTo(id)}
              onClose={() => setSelectedJunctionId(null)}
            />
          )}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Nguồn đường và mức nhiệt: road graph khu Bắc và heat-history-32 của repo; nút giao, camera từ shared/catalog.
        © OpenStreetMap contributors, ODbL 1.0. Không gọi tài nguyên bản đồ ngoài origin.
      </p>
    </section>
  );
}

export function Component() {
  return <MapPage />;
}
