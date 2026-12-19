// Nạp hình học đường từ GeoJSON sinh sẵn (public/map/roads.geojson) để vẽ tuyến trên bản đồ.
import type { FeatureCollectionDoc, LonLat, MapRoadFeature } from './types';

export type RoadGeometryMap = Map<number, LonLat[]>;

export async function fetchRoadsGeometry(url = '/map/roads.geojson'): Promise<RoadGeometryMap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ${url} (HTTP ${res.status}).`);
  const doc = (await res.json()) as FeatureCollectionDoc<MapRoadFeature>;
  const out: RoadGeometryMap = new Map();
  for (const feature of doc.features ?? []) {
    const edge = Number(feature.properties?.edge ?? feature.id);
    if (!Number.isFinite(edge) || feature.geometry?.type !== 'LineString') continue;
    out.set(edge, feature.geometry.coordinates);
  }
  return out;
}
