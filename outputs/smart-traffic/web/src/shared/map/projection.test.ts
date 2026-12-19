import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  METRES_PER_DEG_LAT,
  METRES_PER_DEG_LON,
  SCENE_ORIGIN,
  lonLatToScene,
  sceneBboxToLonLatBounds,
  sceneDistanceM,
  sceneToLonLat
} from './projection';

describe('phép chiếu cảnh ↔ lon/lat', () => {
  it('khớp công thức prepare_scene.py và khứ hồi đúng', () => {
    expect(SCENE_ORIGIN).toEqual({ lon0: 106.7115, lat0: 10.779 });
    expect(METRES_PER_DEG_LON).toBeCloseTo(111320 * Math.cos((10.779 * Math.PI) / 180), 6);
    expect(METRES_PER_DEG_LAT).toBe(110574);

    const [lon, lat] = sceneToLonLat(-251, -2440);
    expect(lon).toBeCloseTo(106.7092, 4);
    expect(lat).toBeCloseTo(10.8011, 4);
    const back = lonLatToScene(lon, lat);
    expect(back.x).toBeCloseTo(-251, 6);
    expect(back.z).toBeCloseTo(-2440, 6);
  });

  it('bbox cảnh đổi đúng thứ tự tây/nam/đông/bắc', () => {
    const bounds = sceneBboxToLonLatBounds([-3007, -3207, 2249, -358]);
    const [[west, south], [east, north]] = bounds;
    expect(west).toBeLessThan(east);
    expect(south).toBeLessThan(north);
    expect(west).toBeCloseTo(106.684, 2);
    expect(north).toBeCloseTo(10.808, 3);
  });

  it('khoảng cách cảnh theo mét', () => {
    expect(sceneDistanceM({ x: 0, z: 0 }, { x: 3, z: 4 })).toBeCloseTo(5, 12);
  });

  it('GeoJSON sinh sẵn khớp phép chiếu và tổng dung lượng dưới 3 MB', () => {
    const mapDir = resolve(process.cwd(), 'public', 'map');
    const files = readdirSync(mapDir);
    for (const required of ['roads.geojson', 'junctions.geojson', 'cameras.geojson', 'boundary.geojson']) {
      expect(files).toContain(required);
    }
    const total = files.reduce((sum, name) => sum + statSync(resolve(mapDir, name)).size, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);

    const junctions = JSON.parse(readFileSync(resolve(mapDir, 'junctions.geojson'), 'utf8'));
    const hx01 = junctions.features.find((f: { properties: { id: string } }) => f.properties.id === 'HX-01');
    const [lon, lat] = sceneToLonLat(-251, -2440);
    expect(hx01.geometry.coordinates[0]).toBeCloseTo(lon, 5);
    expect(hx01.geometry.coordinates[1]).toBeCloseTo(lat, 5);

    const roads = JSON.parse(readFileSync(resolve(mapDir, 'roads.geojson'), 'utf8'));
    const firstEdge = roads.features.find((f: { properties: { edge: number } }) => f.properties.edge === 33);
    const [rlon, rlat] = sceneToLonLat(480, -2800);
    expect(firstEdge.geometry.coordinates[0][0]).toBeCloseTo(rlon, 5);
    expect(firstEdge.geometry.coordinates[0][1]).toBeCloseTo(rlat, 5);
    expect(firstEdge.id).toBe(33);
  });
});
