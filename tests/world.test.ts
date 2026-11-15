import { describe, expect, it } from 'vitest';
import { createObject } from '../src/scene/factory';
import { findFreeSpot } from '../src/scene/store';
import { footprintRadius } from '../src/scene/footprint';
import { AUTO_PLACE_RINGS, CAMERA_FAR, CAMERA_MAX_DISTANCE, GROUND_RADIUS, WORLD_LIMIT } from '../src/scene/world';

describe('世界大小', () => {
  it('各个范围互相配合：地面盖住位置上限，远平面够远', () => {
    expect(GROUND_RADIUS).toBeGreaterThan(WORLD_LIMIT);
    expect(CAMERA_FAR).toBeGreaterThan(CAMERA_MAX_DISTANCE + WORLD_LIMIT);
    expect(CAMERA_MAX_DISTANCE).toBeGreaterThanOrEqual(200);
  });

  it('原点附近被一个大物体占满时，新物体会放到更远的空地，而不是叠回原点', () => {
    const big = createObject('box', { position: [0, 0, 0] });
    big.params = { kind: 'box', width: 60, height: 2, depth: 60 };
    const objects = [big];
    const r = footprintRadius(objects, big.id);
    expect(r).toBeGreaterThan(30); // 以前最多只找到 28 格远
    const [x, z] = findFreeSpot(objects);
    expect(Math.hypot(x, z)).toBeGreaterThan(r);
    expect(Math.hypot(x, z)).toBeLessThanOrEqual(AUTO_PLACE_RINGS * 1.5 + 1);
  });
});
