// Phép chiếu cảnh ↔ lon/lat khu Bắc, cùng công thức với outputs/hcmc-poc/scripts/prepare_scene.py:
//   lon0,lat0=106.7115,10.779; sx=111320*cos(lat0); sy=110574
//   xy(lon,lat)=((lon-lon0)*sx, (lat0-lat)*sy)
// Cảnh dùng x đông (mét), z nam (mét), y lên. Không gọi mạng, thuần số học.

export const SCENE_ORIGIN = { lon0: 106.7115, lat0: 10.779 } as const;

export const METRES_PER_DEG_LON = 111320 * Math.cos((SCENE_ORIGIN.lat0 * Math.PI) / 180);
export const METRES_PER_DEG_LAT = 110574;

export type LonLat = [number, number];
export type ScenePoint = { x: number; z: number };

/** Toạ độ cảnh (x đông, z nam; mét) → [lon, lat] WGS84. */
export function sceneToLonLat(x: number, z: number): LonLat {
  return [SCENE_ORIGIN.lon0 + x / METRES_PER_DEG_LON, SCENE_ORIGIN.lat0 - z / METRES_PER_DEG_LAT];
}

/** [lon, lat] WGS84 → toạ độ cảnh (x đông, z nam; mét). */
export function lonLatToScene(lon: number, lat: number): ScenePoint {
  return {
    x: (lon - SCENE_ORIGIN.lon0) * METRES_PER_DEG_LON,
    z: (SCENE_ORIGIN.lat0 - lat) * METRES_PER_DEG_LAT
  };
}

/** Bbox cảnh [x0, z0, x1, z1] → [[tây, nam], [đông, bắc]] cho MapLibre. */
export function sceneBboxToLonLatBounds(bbox: readonly [number, number, number, number]): [[number, number], [number, number]] {
  const [west, north] = sceneToLonLat(bbox[0], bbox[1]);
  const [east, south] = sceneToLonLat(bbox[2], bbox[3]);
  return [
    [west, south],
    [east, north]
  ];
}

/** Khoảng cách Euclid trong hệ cảnh (mét), đúng cho khu Bắc nhỏ so với bán kính Trái Đất. */
export function sceneDistanceM(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
