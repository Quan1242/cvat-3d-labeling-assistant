import { describe, expect, it } from 'vitest';
import { parseCuboid } from '../src/shared/cuboid';
import {
  dragCorner,
  applyLocalBox, dragEdge, dragMove, dragOther, dragRotate, dragRotateRel, dragYawByX, handleOffset, hitTest, hitTestOther, identityBox, rotateHandlePos, upsertKeyframe,
} from '../src/shared/edit';
import { stateAt } from '../src/shared/interp';
import { shape, track } from './fixtures';

const cub = (over: Partial<ReturnType<typeof parseCuboid>> = {}) => ({
  x: 10, y: 5, z: 1, rx: 0, ry: 0, yaw: 0, sx: 4, sy: 2, sz: 1.5, ...over,
});

describe('kéo thả', () => {
  const k = 10; // px/mét
  it("di chuyển trên view Trên: kéo lên màn hình = tiến theo hướng box · box yaw 90°: tiến theo hướng box = tăng y thế giới", () => {
    {
    const b = dragMove('top', identityBox(cub()), 0, -20, k);
    expect(b.cu).toBeCloseTo(2);
    expect(b.cv).toBeCloseTo(0);
  }
    {
    const base = cub({ yaw: Math.PI / 2 });
    const c = applyLocalBox(base, dragMove('top', identityBox(base), 0, -20, k));
    expect(c.x).toBeCloseTo(10);
    expect(c.y).toBeCloseTo(7);
  }
  });
  it("kéo sang trái trên view Trên = sang trái của box (+v) · view Bên: kéo xuống màn hình = hạ z", () => {
    {
    expect(dragMove('top', identityBox(cub()), -30, 0, k).cv).toBeCloseTo(3);
  }
    {
    expect(dragMove('side', identityBox(cub()), 0, 10, k).cw).toBeCloseTo(-1);
  }
  });
  it("kéo cạnh trước +1 m: dài +1, tâm dịch 0,5 theo hướng box, cạnh sau đứng yên · kéo cạnh sau vào trong thu nhỏ, không dưới mức tối thiểu", () => {
    {
    const b0 = identityBox(cub());
    const b = dragEdge('top', b0, 'u', 1, 0, -10, k);
    expect(b.sx).toBeCloseTo(5);
    expect(b.cu).toBeCloseTo(0.5);
    expect(b.cu - b.sx / 2).toBeCloseTo(b0.cu - b0.sx / 2);
  }
    {
    const b = dragEdge('top', identityBox(cub()), 'u', -1, 0, -1000, k);
    expect(b.sx).toBeGreaterThanOrEqual(0.05);
  }
  });
  it("xoay: con trỏ bên trái tâm → yaw +90°; ở trên → 0 · giữ nguyên rx, ry của box khi chỉ dời / đổi cỡ", () => {
    {
    expect(dragRotate(identityBox(cub()), -20, 0).dyaw).toBeCloseTo(Math.PI / 2);
    expect(dragRotate(identityBox(cub()), 0, -20).dyaw).toBeCloseTo(0);
  }
    {
    const c = applyLocalBox({ ...cub(), rx: 0.1, ry: 0.2 }, identityBox(cub()));
    expect([c.rx, c.ry]).toEqual([0.1, 0.2]);
  }
  });
});

describe('hitTest', () => {
  const size = 200, half = 10; // k = 10
  const b = identityBox(cub());
  it("giữa box = move; sát cạnh trước = edge u+; đầu mũi tên = rotate · ngoài box = null", () => {
    {
    expect(hitTest('top', b, 100, 100, size, half)).toEqual({ mode: 'move' });
    expect(hitTest('top', b, 100, 100 - 20 + 1, size, half)).toEqual({ mode: 'edge', axis: 'u', sign: 1 });
    expect(hitTest('top', b, 100, 100 - (2 + handleOffset(10)) * 10, size, half)).toEqual({ mode: 'rotate' });
  }
    {
    expect(hitTest('top', b, 5, 5, size, half)).toBeNull();
  }
  });
  it('view Bên / Trước: có tay nắm xoay khi bật tiltOn, ẩn khi tắt tiltOn, và không che cạnh kế bên', () => {
    const [sx, sy] = rotateHandlePos('side', b, size, half);
    expect(hitTest('side', b, sx, sy, size, half, 4, true)).toEqual({ mode: 'rotate' });
    expect(hitTest('side', b, sx, sy, size, half, 4, false)).toBeNull();
    const [fx, fy] = rotateHandlePos('front', b, size, half);
    expect(hitTest('front', b, fx, fy, size, half, 4, true)).toEqual({ mode: 'rotate' });
    expect(hitTest('front', b, fx, fy, size, half, 4, false)).toBeNull();
    for (const [sz, hf] of [[200, 10], [300, 5], [150, 20]] as const) {
      const k = sz / (2 * hf), c = sz / 2;
      expect(hitTest('side', b, c + (b.sx / 2) * k - 1, c, sz, hf)).toEqual({ mode: 'edge', axis: 'u', sign: 1 });
      expect(hitTest('front', b, c, c - (b.sz / 2) * k + 1, sz, hf)).toEqual({ mode: 'edge', axis: 'w', sign: 1 });
    }
    // Box phụ trên view Bên / Trước không nhận tay nắm xoay ảo
    const other = { cu: 2, cv: -1, cw: 0, dyaw: Math.PI, sx: 4, sy: 2, sz: 1.5 };
    const [osx, osy] = rotateHandlePos('side', { ...other, dyaw: 0 }, size, half);
    expect(hitTestOther('side', other, osx, osy, size, half)).toBeNull();
    const [ofx, ofy] = rotateHandlePos('front', { ...other, dyaw: 0 }, size, half);
    expect(hitTestOther('front', other, ofx, ofy, size, half)).toBeNull();
  });
});

describe('upsertKeyframe', () => {
  const t = track(9, [shape(0), shape(10)]);
  it("thêm keyframe mới ở frame 5, giữ nguyên ID track, chèn đúng thứ tự, shape mới không có id · ghi đè keyframe sẵn có giữ nguyên id shape và đuôi đệm", () => {
    {
    t.shapes[0]!.id = 111;
    const out = upsertKeyframe(t, 5, cub());
    expect(out.id).toBe(9);
    expect(out.shapes.map((s) => s.frame)).toEqual([0, 5, 10]);
    expect(out.shapes[1]!.id).toBeUndefined();
    expect(out.shapes[0]!.id).toBe(111);
    expect(stateAt(out, 5)).toMatchObject({ status: 'key' });
    expect(stateAt(out, 5).cuboid!.x).toBe(10);
  }
    {
    const out = upsertKeyframe(t, 0, cub({ x: 1 }));
    expect(out.shapes).toHaveLength(2);
    expect(out.shapes[0]!.id).toBe(111);
    expect(out.shapes[0]!.points).toHaveLength(16);
    expect(out.shapes[0]!.points[0]).toBe(1);
  }
  });
  it('không sửa track gốc', () => {
    expect(t.shapes).toHaveLength(2);
  });
});

describe('tay nắm xoay ngắn + xoay bằng Alt', () => {
  it("tay nắm ngắn (0,4 m) khi phóng to, nhưng luôn cách mặt trước ≥ 12 px khi thu nhỏ · tay nắm không che cạnh trước: điểm sát cạnh vẫn là đổi kích thước", () => {
    {
    expect(handleOffset(40)).toBeCloseTo(0.4);
    expect(handleOffset(10)).toBeCloseTo(1.2);
    expect(handleOffset(10) * 10).toBeGreaterThanOrEqual(12);
  }
    {
    const b = identityBox(cub());
    for (const [size, half] of [[200, 10], [300, 5], [150, 20]] as const) {
      const k = size / (2 * half), c = size / 2;
      const edgeY = c - 2 * k;
      expect(hitTest('top', b, c, edgeY + 1, size, half)).toEqual({ mode: 'edge', axis: 'u', sign: 1 });
    }
  }
  });
  it("xoay tương đối không bị nhảy: bắt đầu ở đâu cũng dyaw = 0 · xoay ngược chiều kim đồng hồ trên màn hình = +yaw; 90° khi từ phía trước sang bên trái", () => {
    {
    expect(dragRotateRel(identityBox(cub()), 30, 20, 30, 20).dyaw).toBeCloseTo(0);
  }
    {
    // từ "trên" (0,-20) sang "trái" (-20,0)
    expect(dragRotateRel(identityBox(cub()), 0, -20, -20, 0).dyaw).toBeCloseTo(Math.PI / 2);
    // từ "trái" sang "trên" = -90°
    expect(dragRotateRel(identityBox(cub()), -20, 0, 0, -20).dyaw).toBeCloseTo(-Math.PI / 2);
  }
  });
  it("qua ranh ±180° vẫn đi đường ngắn · điểm bắt đầu sát tâm: không xoay (tránh góc vô định)", () => {
    {
    const d = dragRotateRel(identityBox(cub()), -20, 1, -20, -1).dyaw; // quanh hướng trái-xuống/lên nhỏ
    expect(Math.abs(d)).toBeLessThan(0.2);
  }
    {
    expect(dragRotateRel(identityBox(cub()), 1, 1, 30, 30).dyaw).toBe(0);
  }
  });
  it('view Bên/Trước: kéo sang trái = +yaw theo độ dời ngang', () => {
    expect(dragYawByX(identityBox(cub()), -20).dyaw).toBeGreaterThan(0);
    expect(dragYawByX(identityBox(cub()), 20).dyaw).toBeLessThan(0);
    expect(dragYawByX(identityBox(cub()), -180).dyaw).toBeCloseTo(Math.PI / 2);
  });
});

describe('kéo góc: đổi cả hai cạnh cùng lúc', () => {
  it("trúng góc thì mode corner, trúng giữa cạnh thì vẫn là edge · dragCorner đổi hai kích thước, hai cạnh đối diện đứng yên", () => {
    {
    const b = identityBox(cub()); // 4 × 2 m
    const size = 400, half = 10, k = size / (2 * half), c = size / 2;
    const left = c - 1 * k, top = c - 2 * k; // view top: cạnh trái (v) và cạnh trên (u)
    expect(hitTest('top', b, left + 1, top + 1, size, half)).toMatchObject({ mode: 'corner' });
    expect(hitTest('top', b, c, top + 1, size, half)).toEqual({ mode: 'edge', axis: 'u', sign: 1 });
  }
    {
    const b = identityBox(cub());
    const k = 20;
    const r = dragCorner('top', b, ['v', 1], ['u', 1], -k, -k, k); // kéo góc trên-trái ra ngoài 1 m mỗi trục
    expect(r.sy).toBeCloseTo(b.sy + 1); expect(r.sx).toBeCloseTo(b.sx + 1);
    expect(r.cv - r.sy / 2).toBeCloseTo(b.cv - b.sy / 2); // cạnh đối diện (phía -v) đứng yên
    expect(r.cu - r.sx / 2).toBeCloseTo(b.cu - b.sx / 2); // cạnh đối diện (phía -u) đứng yên
  }
  });
});

describe('sửa box xung quanh 5 m (hitTestOther & dragOther)', () => {
  it('dời, kéo cạnh đáy theo z trên view Bên, và kéo cạnh trên view Trên cho box xung quanh', () => {
    const other = { cu: 2, cv: -1, cw: -0.2, dyaw: 0, sx: 4, sy: 1.8, sz: 1.5 };
    const size = 400, half = 10, k = size / (2 * half), c = size / 2;
    // View Bên: kéo cạnh đáy (w, sign = -1) xuống 0.3 m -> đỉnh trên cố định, đáy hạ 0.3 m
    const bottomY = c - (other.cw - other.sz / 2) * k;
    const centerX = c + other.cu * k;
    const hitBottom = hitTestOther('side', other, centerX, bottomY, size, half);
    expect(hitBottom).toEqual({ mode: 'edge', axis: 'w', sign: -1 });
    const resized = dragOther('side', other, hitBottom!, centerX, bottomY, centerX, bottomY + 0.3 * k, size, half);
    expect(resized.sz).toBeCloseTo(other.sz + 0.3, 5);
    expect(resized.cw + resized.sz / 2).toBeCloseTo(other.cw + other.sz / 2, 5); // mặt trên đứng yên
    expect(resized.cw - resized.sz / 2).toBeCloseTo(other.cw - other.sz / 2 - 0.3, 5); // đáy hạ 0.3 m
  });
});
