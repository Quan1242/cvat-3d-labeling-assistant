import { describe, expect, it } from 'vitest';
import { stateAt } from '../src/shared/interp';
import { alignCuboidBottomZ, alignTrackBottomZ, bakeKeyframes, evalAlignBottomZPoints, removeInnerKeyframes, removeKeyframe, toggleKeyframe } from '../src/shared/keyframes';
import { shape, track } from './fixtures';
import type { CvatShape } from '../src/shared/types';

const at = (frame: number, x: number, outside = false): CvatShape => {
  const s = shape(frame, outside);
  s.points[0] = x; s.points[6] = 4; s.points[7] = 2; s.points[8] = 1.5;
  return s;
};

describe('gỡ / bật keyframe', () => {
  const t = track(1, [at(0, 0), at(2, 3), at(4, 8), at(6, 12), at(8, 0, true)]);
  it("gỡ keyframe giữa: frame về nội suy · không gỡ keyframe đầu tiên, keyframe outside, hoặc frame không phải keyframe", () => {
    {
    const r = removeKeyframe(t, 4)!;
    expect(r.track.shapes.map((s) => s.frame)).toEqual([0, 2, 6, 8]);
    expect(stateAt(r.track, 4).status).toBe('interp');
    expect(r.track.id).toBe(1);
  }
    {
    expect(removeKeyframe(t, 0)).toBeNull();
    expect(removeKeyframe(t, 8)).toBeNull();
    expect(removeKeyframe(t, 3)).toBeNull();
  }
  });
  it("toggle: frame nội suy → thành keyframe với giá trị đang hiển thị · toggle: keyframe → gỡ; frame outside → null", () => {
    {
    const r = toggleKeyframe(t, 5)!;
    expect(stateAt(r.track, 5).status).toBe('key');
    expect(stateAt(r.track, 5).cuboid!.x).toBeCloseTo(stateAt(t, 5).cuboid!.x);
  }
    {
    expect(toggleKeyframe(t, 2)!.track.shapes).toHaveLength(4);
    expect(toggleKeyframe(t, 9)).toBeNull();
  }
  });
});

describe('mở khoá KF ở giữa', () => {
  const t = track(1, [at(0, 0), at(2, 3), at(4, 8), at(6, 12), at(7, 0, true), at(9, 5)]);
  it("gỡ mọi KF nằm hẳn bên trong, giữ hai đầu mút · không gỡ keyframe outside nằm trong khoảng", () => {
    {
    const r = removeInnerKeyframes(t, 0, 6);
    expect(r.frames).toEqual([2, 4]);
    expect(r.track.shapes.map((s) => s.frame)).toEqual([0, 6, 7, 9]);
  }
    {
    const r = removeInnerKeyframes(t, 6, 9);
    expect(r.frames).toEqual([]);
    expect(r.track.shapes.map((s) => s.frame)).toContain(7);
  }
  });
  it("khoảng không có KF giữa: không đổi · đảo thứ tự đầu/cuối vẫn đúng", () => {
    {
    const r = removeInnerKeyframes(t, 0, 2);
    expect(r.frames).toEqual([]);
    expect(r.track).toBe(t);
  }
    {
    expect(removeInnerKeyframes(t, 6, 0).frames).toEqual([2, 4]);
  }
  });
});

describe('khoá tất cả thành KF', () => {
  const t = track(1, [at(0, 0), at(4, 8), at(6, 0, true)]);
  it("mọi frame có box trong khoảng thành keyframe, giá trị không đổi · không chạm frame outside", () => {
    {
    const r = bakeKeyframes(t, 0, 5);
    expect(r.frames).toEqual([1, 2, 3, 5]);
    for (let f = 0; f <= 5; f++) {
      const a = stateAt(t, f), b = stateAt(r.track, f);
      expect(b.status).toBe('key');
      expect(b.cuboid!.x).toBeCloseTo(a.cuboid!.x, 9);
    }
    expect(stateAt(r.track, 6).status).toBe('outside-key');
  }
    {
    expect(bakeKeyframes(t, 6, 10).frames).toEqual([]);
  }
  });
  it('shape mới không có id, track giữ nguyên id', () => {
    t.shapes.forEach((sh, i) => { sh.id = 100 + i; });
    const r = bakeKeyframes(t, 0, 5);
    expect(r.track.id).toBe(1);
    expect(r.track.shapes.filter((s) => s.id === undefined).length).toBe(4);
    expect(r.track.shapes.filter((s) => s.id !== undefined).length).toBe(3);
  });
});

import { restoreFrom, setOutsideFrom, setOutsideRange } from '../src/shared/keyframes';
import { missingOutsideKeyframes } from '../src/shared/rules';
import { normalizeTrack } from '../src/shared/upload';

describe('outside', () => {
  const STOP = 9;
  const t = () => track(1, [at(0, 0), at(4, 8), at(8, 16)]);

  it("O: outside từ frame f tới keyframe kế tiếp, giữ ID track · khi upload, mỗi frame outside được điền keyframe riêng (luật 2)", () => {
    {
    const r = setOutsideFrom(t(), 2)!;
    expect(r.frames).toEqual([2]);
    expect(r.track.id).toBe(1);
    expect(stateAt(r.track, 2).status).toBe('outside-key');
    expect(stateAt(r.track, 3).status).toBe('outside');
    expect(stateAt(r.track, 4).status).toBe('key');
  }
    {
    const r = setOutsideFrom(t(), 2)!;
    expect(missingOutsideKeyframes(r.track, STOP)).toEqual([3]);
    expect(missingOutsideKeyframes(normalizeTrack(r.track, STOP).track, STOP)).toEqual([]);
  }
  });
  it("keyframe đầu tiên đặt outside được (track bắt đầu bằng outside, giữ ID); frame không có box → null · O lần nữa trên frame outside: đưa trở lại bằng box gần nhất", () => {
    {
    const r = setOutsideFrom(t(), 0)!;
    expect(r.track.id).toBe(1);
    expect(stateAt(r.track, 0).status).toBe('outside-key');
    expect(stateAt(r.track, 2).status).toBe('outside');
    expect(missingOutsideKeyframes(normalizeTrack(r.track, STOP).track, STOP)).toEqual([]);
    const back = restoreFrom(r.track, 0, STOP)!;
    expect(stateAt(back.track, 0).status).toBe('key');
    expect(setOutsideFrom(setOutsideFrom(t(), 2)!.track, 3)).toBeNull();
  }
    {
    const out = setOutsideFrom(t(), 2)!.track;
    const back = restoreFrom(out, 2, STOP)!;
    expect(stateAt(back.track, 2).status).toBe('key');
    expect(stateAt(back.track, 2).cuboid).not.toBeNull();
  }
  });
  it("trở lại ở giữa đoạn outside: box từ f, tới keyframe kế · frame có box không thể \"trở lại\"", () => {
    {
    const out = setOutsideFrom(t(), 1)!.track; // outside 1..3
    const back = restoreFrom(out, 3, STOP)!;
    expect(stateAt(back.track, 3).cuboid).not.toBeNull();
    expect(stateAt(back.track, 2).status).toBe('outside');
  }
    {
    expect(restoreFrom(t(), 2, STOP)).toBeNull();
  }
  });
  it("outside cả khoảng: mỗi frame một keyframe outside, frame sau khoảng giữ nguyên · outside cả khoảng gồm cả frame 0", () => {
    {
    const base = t();
    const r = setOutsideRange(base, 1, 2, STOP)!;
    expect(r.frames).toEqual([1, 2, 3]);
    expect(stateAt(r.track, 1).status).toBe('outside-key');
    expect(stateAt(r.track, 2).status).toBe('outside-key');
    expect(stateAt(r.track, 3).status).toBe('key');
    expect(missingOutsideKeyframes(r.track, STOP)).toEqual([]);
  }
    {
    const r = setOutsideRange(t(), 0, 1, STOP)!;
    expect(stateAt(r.track, 0).status).toBe('outside-key');
    expect(stateAt(r.track, 1).status).toBe('outside-key');
    expect(missingOutsideKeyframes(normalizeTrack(r.track, STOP).track, STOP)).toEqual([]);
  }
  });
});

describe('căn đáy z bằng nhau theo box gốc (alignTrackBottomZ)', () => {
  it('căn cho đáy (z − sz/2) của box đích bằng đúng đáy của box gốc dù chiều cao sz khác nhau', () => {
    const sBase = at(0, 10);
    sBase.points[2] = -0.7; sBase.points[8] = 1.6; // gốc: z = -0.7, sz = 1.6 -> đáy = -1.50
    const sTgt = at(0, 12);
    sTgt.points[2] = -0.2; sTgt.points[8] = 2.0;  // đích: z = -0.2, sz = 2.0 -> đáy = -1.20
    const baseTr = track(1, [sBase]);
    const tgtTr = track(2, [sTgt]);
    const r = alignTrackBottomZ(baseTr, tgtTr, 0, 5);
    expect(r.frames).toEqual([0]);
    const c = stateAt(r.track, 0).cuboid!;
    expect(c.z - c.sz / 2).toBeCloseTo(-1.5, 6);
    expect(c.z).toBeCloseTo(-0.5, 6); // -1.50 + 2.0/2 = -0.50
  });

  it('chế độ tăng chiều cao (resize): giữ nguyên mặt trên và tăng sz để đáy khớp đúng đáy gốc', () => {
    const sBase = at(0, 10);
    sBase.points[2] = -0.7; sBase.points[8] = 1.6; // gốc: đáy = -1.50
    const sTgt = at(0, 12);
    sTgt.points[2] = -0.2; sTgt.points[8] = 2.0;  // đích: đáy = -1.20, đỉnh = +0.80
    const baseTr = track(1, [sBase]);
    const tgtTr = track(2, [sTgt]);
    const r = alignTrackBottomZ(baseTr, tgtTr, 0, 5, undefined, 'resize');
    expect(r.frames).toEqual([0]);
    const c = stateAt(r.track, 0).cuboid!;
    expect(c.z - c.sz / 2).toBeCloseTo(-1.5, 6); // đáy khớp gốc -1.50
    expect(c.z + c.sz / 2).toBeCloseTo(0.8, 6);  // mặt trên giữ nguyên +0.80
    expect(c.sz).toBeCloseTo(2.3, 6);            // chiều cao tăng từ 2.0 lên 2.3
  });

  it('chế độ resize với fixedSize (vehicle): lấy chiều cao H cao nhất và đồng bộ L×W×H trên mọi frame của track', () => {
    const b0 = at(0, 10); b0.points[2] = -0.2; b0.points[8] = 1.6; // gốc f0: đáy = -1.00
    const b5 = at(5, 10); b5.points[2] = -0.3; b5.points[8] = 1.6; // gốc f5: đáy = -1.10
    const t0 = at(0, 12); t0.points[2] = 0.0; t0.points[8] = 1.5;  // đích f0: đáy = -0.75, đỉnh = +0.75 -> cần sz = 1.75
    const t5 = at(5, 12); t5.points[2] = 0.1; t5.points[8] = 1.5;  // đích f5: đáy = -0.65, đỉnh = +0.85 -> cần sz = 1.95 (cao nhất)
    const t10 = at(10, 12); t10.points[2] = -0.25; t10.points[8] = 1.5; // đích f10 (ngoài filter): đáy = -1.00
    const baseTr = track(1, [b0, b5]);
    const tgtTr = track(2, [t0, t5, t10]);
    const r = alignTrackBottomZ(baseTr, tgtTr, 0, 10, new Set([0, 5]), 'resize', true);
    expect(r.frames).toEqual([0, 5, 10]);
    const c0 = stateAt(r.track, 0).cuboid!;
    const c5 = stateAt(r.track, 5).cuboid!;
    const c10 = stateAt(r.track, 10).cuboid!;
    // Mọi frame đều có cùng H = 1.95 (chiều cao cao nhất)
    expect(c0.sz).toBeCloseTo(1.95, 6);
    expect(c5.sz).toBeCloseTo(1.95, 6);
    expect(c10.sz).toBeCloseTo(1.95, 6);
    // Các frame được căn có đáy khớp đúng đáy gốc
    expect(c0.z - c0.sz / 2).toBeCloseTo(-1.0, 6);
    expect(c5.z - c5.sz / 2).toBeCloseTo(-1.1, 6);
    // Keyframe ngoài phạm vi căn giữ nguyên đáy -1.00 và nâng nóc theo H mới
    expect(c10.z - c10.sz / 2).toBeCloseTo(-1.0, 6);
  });

  it('chế độ resize kẹp chiều cao tối thiểu 0.05m khi đáy gốc cao hơn mặt trên của box đích', () => {
    const cub = { x: 0, y: 0, z: 0, rx: 0, ry: 0, yaw: 0, sx: 1, sy: 1, sz: 1 }; // đỉnh = +0.5
    const next = alignCuboidBottomZ(cub, 1.0, 'resize');
    expect(next.sz).toBeCloseTo(0.05, 6);
    expect(next.z - next.sz / 2).toBeCloseTo(1.0, 6);
  });

  it('evalAlignBottomZPoints báo warnMove & suggestResize khi dời box (không chỉnh chiều cao) làm mất điểm ở phần trên', () => {
    // Box: x=0, y=0, z=0.5, sz=1.0 -> [0.0, 1.0]. Đáy gốc = -0.4 -> dời box xuống [-0.4, 0.6], tăng chiều cao thành [-0.4, 1.0].
    const cub = { x: 0, y: 0, z: 0.5, yaw: 0, sx: 2, sy: 2, sz: 1 };
    const pts = [
      // 4 điểm ở phần trên (z = 0.7..0.95): bị mất nếu dời box, giữ nguyên nếu tăng chiều cao
      0, 0, 0.7,
      0, 0, 0.8,
      0, 0, 0.9,
      0, 0, 0.95,
      // 4 điểm ở giữa (z = 0.2..0.5): nằm trong cả hai
      0, 0, 0.2,
      0, 0, 0.3,
      0, 0, 0.4,
      0, 0, 0.5,
    ];
    const pc = { xyz: Float32Array.from(pts), count: pts.length / 3 };
    const chk = evalAlignBottomZPoints(pc, cub, -0.4);
    expect(chk.cur).toBe(8);
    expect(chk.afterMove).toBe(4);
    expect(chk.afterResize).toBe(8);
    expect(chk.lostMove).toBe(4);
    expect(chk.warnMove).toBe(true);
    expect(chk.suggestResize).toBe(true);
  });

  it('evalAlignBottomZPoints KHÔNG tính điểm mới lọt vào (vd điểm mặt đường dưới đáy box)', () => {
    const cub = { x: 0, y: 0, z: 0.5, yaw: 0, sx: 2, sy: 2, sz: 1 }; // [0.0, 1.0]
    const pts = [
      // 4 điểm ở nóc box cũ (sẽ mất khi dời box xuống [-0.4, 0.6])
      0, 0, 0.7,
      0, 0, 0.8,
      0, 0, 0.9,
      0, 0, 0.95,
      // 4 điểm ở giữa box cũ (vẫn giữ được)
      0, 0, 0.2,
      0, 0, 0.3,
      0, 0, 0.4,
      0, 0, 0.5,
      // 6 điểm MỚI dưới đáy box cũ (z = -0.35..-0.1, lọt vào sau khi dời/tăng chiều cao) -> KHÔNG được tính!
      0, 0, -0.35,
      0, 0, -0.3,
      0, 0, -0.25,
      0, 0, -0.2,
      0, 0, -0.15,
      0, 0, -0.1,
    ];
    const pc = { xyz: Float32Array.from(pts), count: pts.length / 3 };
    const chk = evalAlignBottomZPoints(pc, cub, -0.4);
    expect(chk.cur).toBe(8);
    expect(chk.afterMove).toBe(4);
    expect(chk.afterResize).toBe(8);
    expect(chk.lostMove).toBe(4);
    expect(chk.warnMove).toBe(true);
    expect(chk.suggestResize).toBe(true);
  });
});
