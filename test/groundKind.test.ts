import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUND, egoGround, findNearbyBoxes, GROUND_KINDS, groundSnapBy, nearbyGround, scanAllNearbyZ } from '../src/shared/ground';

const empty = { u: new Float32Array(0), v: new Float32Array(0), w: new Float32Array(0), n: 0 };

describe('nguồn mặt đường theo từng frame', () => {
  it('có đúng 4 nguồn: đo, ego z=0, Patchwork++, box quanh', () => {
    expect([...GROUND_KINDS]).toEqual(['measured', 'ego', 'pw', 'nearby']);
  });

  it('ego z=0: đáy box (z tâm 1,0, cao 1,6 → đáy 0,2) hạ 0,2 m xuống z = 0', () => {
    const g = egoGround(1.0, 1.6);
    expect(g.confident).toBe(true);
    expect(g.warn).toBe(false);
    expect(g.dz).toBeCloseTo(-0.2, 6);
    expect(g.groundW).toBeCloseTo(-1.0, 6);
  });

  it('ego z=0: box đã bị dời lên 0,3 m (at.cw) thì dz tính từ vị trí mới, đáy vẫn rơi đúng z = 0', () => {
    const z = 1.0, sz = 1.6, cw = 0.3;
    const g = egoGround(z, sz, { cu: 0, cv: 0, cw });
    expect(z + cw + g.dz - sz / 2).toBeCloseTo(0, 6);
  });

  it('groundSnapBy("ego") không cần point cloud và không phụ thuộc tầm đo', () => {
    const g = groundSnapBy('ego', empty, 4, 1.8, 1.5, { cu: 0, cv: 0, cw: 0, range: 999 }, 0.75);
    expect(g?.dz).toBeCloseTo(0, 6);
  });

  it('đo riêng / Patchwork++ ngoài bán kính đo mặt đường thì không có kết quả', () => {
    const at = { cu: 0, cv: 0, cw: 0, range: DEFAULT_GROUND.maxRange + 1 };
    expect(groundSnapBy('measured', empty, 4, 1.8, 1.5, at, 0)).toBeNull();
    expect(groundSnapBy('pw', empty, 4, 1.8, 1.5, at, 0)).toBeNull();
  });

  it('không có điểm: Patchwork++ không dựng được mặt đường', () => {
    expect(groundSnapBy('pw', empty, 4, 1.8, 1.5, { cu: 0, cv: 0, cw: 0, range: 10 }, 0)).toBeNull();
  });

  it('findNearbyBoxes & nearbyGround: lấy các box gần nhất trong bán kính 5 m theo cao độ đáy (z − sz/2), ưu tiên box ở gần', () => {
    const target = { x: 10, y: 0, z: -0.5, sz: 1.6 }; // đáy hiện tại = -1.30
    const others = [
      { num: 2, cuboid: { x: 11.5, y: 0, z: -0.7, sz: 1.6 } }, // cách 1.5 m, đáy = -1.50
      { num: 5, cuboid: { x: 14.5, y: 0, z: -0.6, sz: 1.6 } }, // cách 4.5 m, đáy = -1.40
      { num: 9, cuboid: { x: 16, y: 0, z: -0.8, sz: 1.6 } },   // cách 6 m (> 5 m) -> bị loại
    ];
    const nb = findNearbyBoxes(target, others);
    expect(nb.map((b) => b.num)).toEqual([2, 5]);
    expect(nb[0]!.bottomZ).toBeCloseTo(-1.5, 6);
    const g = nearbyGround(nb, target.z, target.sz);
    expect(g).not.toBeNull();
    expect(g!.confident).toBe(true);
    // Box #2 ở gần hơn hẳn (1.5 m so với 4.5 m) nên mặt đường ước lượng sát -1.50 m hơn -1.40 m
    const estBottom = target.z + g!.groundW;
    expect(estBottom).toBeLessThan(-1.485);
    expect(estBottom).toBeGreaterThan(-1.505);
    expect(groundSnapBy('nearby', empty, 4, 1.8, target.sz, { cu: 0, cv: 0, cw: 0 }, target.z, DEFAULT_GROUND, nb)?.dz).toBeCloseTo(g!.dz, 6);
  });

  it('scanAllNearbyZ: tự động quét cả job phát hiện các object & frame bị lệch z đáy > 10 cm so với các box xung quanh 5 m', () => {
    const fakeTracks = [
      { id: 1, shapes: [] },
      { id: 2, shapes: [] },
      { id: 3, shapes: [] },
    ];
    const fakeState = (t: { id: number }, f: number) => {
      if (f === 0) {
        if (t.id === 1) return { cuboid: { x: 10, y: 0, z: -0.5, sx: 4, sy: 1.8, sz: 1.6 } }; // đáy = -1.30 (lệch +20 cm so với #2)
        if (t.id === 2) return { cuboid: { x: 12, y: 0, z: -0.7, sx: 4, sy: 1.8, sz: 1.6 } }; // cách 2 m, đáy = -1.50
        if (t.id === 3) return { cuboid: { x: 30, y: 0, z: -0.9, sx: 4, sy: 1.8, sz: 1.6 } }; // cách 20 m (> 5 m) -> không có box quanh 5m
      }
      if (f === 1) {
        if (t.id === 1) return { cuboid: { x: 10, y: 0, z: -0.68, sx: 4, sy: 1.8, sz: 1.6 } }; // đáy = -1.48 (chỉ lệch 2 cm <= 10 cm -> ok)
        if (t.id === 2) return { cuboid: { x: 12, y: 0, z: -0.7, sx: 4, sy: 1.8, sz: 1.6 } };  // đáy = -1.50
      }
      return { cuboid: null };
    };
    const res = scanAllNearbyZ(fakeTracks, fakeState, 0, 1);
    expect(res.get(1)?.map((x) => x.frame)).toEqual([0]);
    expect(res.get(1)?.[0]?.refNum).toBe(2);
    expect(res.get(1)?.[0]?.dz).toBeCloseTo(-0.2, 5);
    expect(res.get(2)?.map((x) => x.frame)).toEqual([0]);
    expect(res.get(3)).toBeUndefined();
  });
});
