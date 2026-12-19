// Kiểu dữ liệu dùng chung cho bản đồ 2D (M3-MAP).
// Dữ liệu thật sinh bởi scripts/build-map-geojson.mjs vào public/map/.

export type LonLat = [number, number];

export interface MapRoadFeature {
  type: 'Feature';
  id?: number;
  properties: { edge: number; name: string; highway: string };
  geometry: { type: 'LineString'; coordinates: LonLat[] };
}

export interface MapJunctionFeature {
  type: 'Feature';
  id?: string;
  properties: {
    id: string;
    name: string;
    shortName: string;
    clusterId: string;
    cameraIds: string[];
    osmId?: number;
    hasVms?: boolean;
  };
  geometry: { type: 'Point'; coordinates: LonLat };
}

export interface MapCameraFeature {
  type: 'Feature';
  id?: string;
  properties: { camera_id: string; junction_id: string; label: string };
  geometry: { type: 'Point'; coordinates: LonLat };
}

export interface FeatureCollectionDoc<T> {
  type: 'FeatureCollection';
  features: T[];
}

export interface RouteGraphNode {
  id: string;
  x: number;
  z: number;
  lon: number;
  lat: number;
  name?: string;
  junctionId?: string;
}

export interface RouteGraphEdge {
  id: string;
  edge: number;
  from: string;
  to: string;
  distanceM: number;
  name: string;
  highway: string;
}

export interface RouteGraphDoc {
  version: string;
  nodes: RouteGraphNode[];
  edges: RouteGraphEdge[];
}

export interface CameraView {
  id: string;
  junctionId: string;
  label: string;
  x: number;
  z: number;
  lat: number;
  lng: number;
}

export interface JunctionView {
  id: string;
  name: string;
  shortName: string;
  clusterId: string;
  x: number;
  z: number;
  lat: number;
  lng: number;
  cameraIds: string[];
  cameras: CameraView[];
}

export interface HeatDoc {
  version: string;
  source: string;
  method: string;
  hours: number;
  edges: number[];
  levels: number[][];
}

export interface SegmentDensity {
  edge: number;
  level: number;
  band: number;
}

export interface LiveSegments {
  hour: number;
  updatedAt: string;
  segments: SegmentDensity[];
}

/** Cảnh báo/dự báo kẹt cho một nút giao tại một mốc phút. */
export interface JunctionForecast {
  junctionId: string;
  junctionName: string;
  horizonMin: number;
  level: number;
  prob: number;
  reliability: number;
  band: number;
  levelLabel: string;
  roadName: string;
}

export interface ForecastResult {
  hour: number;
  horizonsMin: number[];
  /** Top nút theo xác suất kẹt cho từng mốc (kể cả dưới ngưỡng cảnh báo). */
  ranked: JunctionForecast[];
  /** Các mục đạt ngưỡng cảnh báo ALERT_PROB. */
  alerts: JunctionForecast[];
}
