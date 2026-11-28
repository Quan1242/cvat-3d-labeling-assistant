import { parseCuboid, type Cuboid } from './cuboid';
import { upsertKeyframe } from './edit';
import { referenceCuboid, sortedShapes, stateAt } from './interp';
import type { PointCloud } from './pcd';
import type { CvatTrack } from './types';

export interface TrackChange {
  track: CvatTrack;
  frames: number[]; // frame bị đổi (để đánh dấu "đã sửa")
}

/**
 * Gỡ keyframe tại `frame` (frame trở về nội suy). Không bao giờ gỡ keyframe outside (luật 2) và không gỡ
 * keyframe đầu tiên của track (sẽ đổi điểm bắt đầu của track). Trả null nếu không được phép.
 */
export function removeKeyframe(track: CvatTrack, frame: number): TrackChange | null {
  const shapes = sortedShapes(track);
  const i = shapes.findIndex((s) => s.frame === frame);
  if (i <= 0 || shapes[i]!.outside) return null;
  return { track: { ...track, shapes: shapes.filter((_, j) => j !== i) }, frames: [frame] };
}

/** Bật/tắt keyframe: keyframe → gỡ; frame nội suy hoặc giữ nguyên → chốt giá trị hiện tại thành keyframe. */
export function toggleKeyframe(track: CvatTrack, frame: number): TrackChange | null {
  const st = stateAt(track, frame);
  if (st.status === 'key') return removeKeyframe(track, frame);
  if ((st.status === 'interp' || st.status === 'hold') && st.cuboid) {
    return { track: upsertKeyframe(track, frame, st.cuboid), frames: [frame] };
  }
  return null;
}

/**
 * "Mở khoá keyframe ở giữa": gỡ mọi keyframe nằm hẳn bên trong (a, b), giữ hai đầu mút.
 * Giữ nguyên keyframe outside và keyframe đầu tiên của track.
 */
export function removeInnerKeyframes(track: CvatTrack, a: number, b: number): TrackChange {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const shapes = sortedShapes(track);
  const removed: number[] = [];
  const kept = shapes.filter((s, i) => {
    const inner = s.frame > lo && s.frame < hi && !s.outside && i > 0;
    if (inner) removed.push(s.frame);
    return !inner;
  });
  return { track: removed.length ? { ...track, shapes: kept } : track, frames: removed };
}

/**
 * "Khoá hết thành keyframe" khi upload: ghi giá trị hiển thị hiện tại của mọi frame có box trong [a, b]
 * thành keyframe. Hình dạng đường đi không đổi, chỉ thêm keyframe.
 */
export function bakeKeyframes(track: CvatTrack, a: number, b: number): TrackChange {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  let out = track;
  const added: number[] = [];
  for (let f = lo; f <= hi; f++) {
    const st = stateAt(track, f); // đọc trạng thái từ track gốc, không bị ảnh hưởng bởi keyframe vừa thêm
    if ((st.status === 'interp' || st.status === 'hold') && st.cuboid) {
      out = upsertKeyframe(out, f, st.cuboid);
      added.push(f);
    }
  }
  return { track: out, frames: added };
}

// ---------- outside ----------
const hasShape = (t: CvatTrack, f: number) => sortedShapes(t).some((s) => s.frame === f);

/**
 * Đặt outside TỪ frame f (kiểu CVAT: object outside cho tới keyframe kế tiếp; khi upload mỗi frame outside
 * được tự điền keyframe riêng). Chỉ làm ở frame đang có box. Keyframe đầu của track cũng đặt outside được
 * (track bắt đầu bằng outside; vẫn chỉ là một `update`, không đổi ID).
 */
export function setOutsideFrom(track: CvatTrack, f: number): TrackChange | null {
  const st = stateAt(track, f);
  if (!st.cuboid) return null;
  return { track: upsertKeyframe(track, f, st.cuboid, true), frames: [f] };
}

/** Đưa object trở lại (có box) TỪ frame f: dùng box gần nhất làm giá trị, sau đó giữ nguyên tới keyframe kế. */
export function restoreFrom(track: CvatTrack, f: number, stop: number): TrackChange | null {
  const st = stateAt(track, f);
  if (st.status !== 'outside' && st.status !== 'outside-key') return null;
  const ref = referenceCuboid(track, f, stop);
  if (!ref) return null;
  return { track: upsertKeyframe(track, f, ref, false), frames: [f] };
}

/** Outside cả khoảng [a, b] (mỗi frame một keyframe outside); frame b+1 giữ nguyên trạng thái (thêm keyframe giữ giá trị). */
export function setOutsideRange(track: CvatTrack, a: number, b: number, stop: number): TrackChange | null {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  let out = track;
  const frames: number[] = [];
  for (let f = lo; f <= hi; f++) {
    const st = stateAt(track, f);
    if (!st.cuboid) continue;
    out = upsertKeyframe(out, f, st.cuboid, true);
    frames.push(f);
  }
  if (!frames.length) return null;
  if (hi + 1 <= stop && !hasShape(track, hi + 1)) {
    const nx = stateAt(track, hi + 1);
    if (nx.cuboid) { out = upsertKeyframe(out, hi + 1, nx.cuboid, false); frames.push(hi + 1); }
  }
  return { track: out, frames };
}

/**
 * Xoay 180° (đảo ngược hướng yaw += π) cho các keyframe có box của track.
 * - Nếu truyền `filterFrames` (Set các frame): chỉ xoay các keyframe trong tập đó (nếu frame trong tập đang là nội suy/hold thì chốt thành keyframe rồi xoay).
 * - Nếu truyền khoảng `[a, b]`: chỉ xoay các keyframe có `a <= frame <= b`.
 * - Không truyền gì: xoay toàn bộ keyframe có box của track.
 */
export function rotateKeyframes180(
  track: CvatTrack,
  a?: number,
  b?: number,
  filterFrames?: ReadonlySet<number>,
): TrackChange {
  const lo = a !== undefined && b !== undefined ? Math.min(a, b) : -Infinity;
  const hi = a !== undefined && b !== undefined ? Math.max(a, b) : Infinity;
  let cur = track;
  if (filterFrames && filterFrames.size > 0) {
    for (const f of filterFrames) {
      const st = stateAt(cur, f);
      if ((st.status === 'interp' || st.status === 'hold') && st.cuboid) {
        cur = upsertKeyframe(cur, f, st.cuboid);
      }
    }
  }
  const frames: number[] = [];
  const shapes = sortedShapes(cur).map((s) => {
    if (s.outside || s.frame < lo || s.frame > hi) return s;
    if (filterFrames && !filterFrames.has(s.frame)) return s;
    const points = s.points.slice();
    const yaw = points[5] ?? 0;
    points[5] = Math.atan2(Math.sin(yaw + Math.PI), Math.cos(yaw + Math.PI));
    frames.push(s.frame);
    return { ...s, points };
  });
  return { track: frames.length ? { ...cur, shapes } : track, frames };
}

export type AlignZMode = 'move' | 'resize';
const MIN_ALIGN_SZ = 0.05;

/**
 * Căn cao độ ĐÁY (`z − sz/2`) của một cuboid cho bằng `baseBottom`:
 * - `'move'`: dời cả box theo trục z (giữ nguyên chiều cao `sz`).
 * - `'resize'`: giữ nguyên mặt trên (`z + sz/2`), tăng/điều chỉnh chiều cao `sz` để đáy chạm đúng `baseBottom`.
 */
export function alignCuboidBottomZ(cub: Cuboid, baseBottom: number, mode: AlignZMode = 'move'): Cuboid {
  if (mode === 'resize') {
    const topZ = cub.z + cub.sz / 2;
    const sz = Math.max(MIN_ALIGN_SZ, topZ - baseBottom);
    return { ...cub, z: baseBottom + sz / 2, sz };
  }
  return { ...cub, z: baseBottom + cub.sz / 2 };
}

export interface AlignZPointCheck {
  cur: number;         // số điểm hiện tại trong box
  afterMove: number;   // số điểm trong box nếu dời cả box (không chỉnh chiều cao)
  afterResize: number; // số điểm trong box nếu giữ mặt trên và tăng/chỉnh chiều cao (sz)
  lostMove: number;    // số điểm bị mất khi dời box (max(0, cur - afterMove))
  warnMove: boolean;   // cảnh báo: dời box (không chỉnh chiều cao) làm mất điểm đáng kể hoặc tụt dưới 6 điểm
  suggestResize: boolean; // gợi ý nên dùng "Tăng chiều cao =z" vì giữ được nhiều điểm hơn dời box
}

/**
 * Kiểm tra số lượng điểm VỐN ĐANG NẰM TRONG box hiện tại còn giữ được sau khi căn đáy z theo 2 cách
 * (KHÔNG tính các điểm mới ngoài box lọt thêm vào, vd điểm mặt đường phía dưới):
 * - Dời cả box (không chỉnh chiều cao, `mode = 'move'`)
 * - Giữ nguyên mặt trên và tăng/điều chỉnh chiều cao (`mode = 'resize'`)
 * Giúp phát hiện trường hợp dời box làm tụt mặt trên khỏi cụm điểm và gợi ý chuyển sang tăng chiều cao.
 */
export function evalAlignBottomZPoints(
  pc: Pick<PointCloud, 'xyz' | 'count'>,
  cub: Pick<Cuboid, 'x' | 'y' | 'z' | 'yaw' | 'sx' | 'sy' | 'sz'>,
  baseBottom: number,
  minInside = 6,
): AlignZPointCheck {
  const hu = cub.sx / 2, hv = cub.sy / 2, hw = cub.sz / 2;
  const r = Math.hypot(hu, hv);
  const cos = Math.cos(cub.yaw), sin = Math.sin(cub.yaw);
  const curMinZ = cub.z - hw, curMaxZ = cub.z + hw;
  const moveMinZ = baseBottom, moveMaxZ = baseBottom + cub.sz;
  const resizeSz = Math.max(MIN_ALIGN_SZ, curMaxZ - baseBottom);
  const resizeMinZ = baseBottom, resizeMaxZ = baseBottom + resizeSz;
  const xyz = pc.xyz;
  let cur = 0, afterMove = 0, afterResize = 0;
  for (let i = 0; i < pc.count; i++) {
    const dx = xyz[i * 3]! - cub.x;
    if (dx > r || dx < -r) continue;
    const dy = xyz[i * 3 + 1]! - cub.y;
    if (dy > r || dy < -r) continue;
    const u = dx * cos + dy * sin;
    if (u > hu || u < -hu) continue;
    const v = -dx * sin + dy * cos;
    if (v > hv || v < -hv) continue;
    const pz = xyz[i * 3 + 2]!;
    if (pz < curMinZ || pz > curMaxZ) continue; // chỉ đếm các điểm vốn đã ở trong box, không tính điểm mới lọt vào
    cur++;
    if (pz >= moveMinZ && pz <= moveMaxZ) afterMove++;
    if (pz >= resizeMinZ && pz <= resizeMaxZ) afterResize++;
  }
  const lostMove = cur - afterMove;
  const warnMove = lostMove > 0 && (
    (cur >= minInside && afterMove < minInside)
    || lostMove >= 3
    || (cur > 0 && lostMove / cur >= 0.1)
  );
  const suggestResize = warnMove && afterResize > afterMove;
  return { cur, afterMove, afterResize, lostMove, warnMove, suggestResize };
}

/**
 * Căn cao độ ĐÁY (`z − sz/2`) của `targetTrack` cho bằng đúng cao độ đáy của `baseTrack`.
 * - `mode`: `'move'` (mặc định: dời box giữ nguyên chiều cao) hoặc `'resize'` (giữ mặt trên, tăng/điều chỉnh chiều cao `sz` để đáy khớp).
 * - `fixedSize`: khi `true` (object không dynamic, ví dụ vehicle) và `mode === 'resize'`, lấy chiều cao lớn nhất (`max sz`)
 *   cần thiết và đồng bộ cùng `sz` đó cho MỌI keyframe có box của `targetTrack` (các frame được căn có đáy khớp `baseBottom`,
 *   các keyframe còn lại giữ nguyên đáy và nâng nóc theo `max sz`) để L×W×H luôn đồng bộ trên mọi frame.
 * - Nếu truyền `filterFrames` (Set các frame cụ thể): căn và chốt keyframe tại mọi frame trong tập đó mà cả hai track đều có box.
 * - Nếu không truyền `filterFrames` ('all'): căn tại mọi frame trong `[start, stop]` là keyframe của `targetTrack` hoặc `baseTrack`
 *   (nếu không có keyframe nào trùng lúc cả hai cùng có box thì căn tại mọi frame chung có box).
 */
export function alignTrackBottomZ(
  baseTrack: CvatTrack,
  targetTrack: CvatTrack,
  start: number,
  stop: number,
  filterFrames?: ReadonlySet<number>,
  mode: AlignZMode = 'move',
  fixedSize = false,
): TrackChange {
  let candidateFrames: number[] = [];
  if (filterFrames && filterFrames.size > 0) {
    candidateFrames = [...filterFrames].filter((f) => f >= start && f <= stop).sort((a, b) => a - b);
  } else {
    const kfs = new Set<number>();
    for (const s of targetTrack.shapes) if (!s.outside && s.frame >= start && s.frame <= stop) kfs.add(s.frame);
    for (const s of baseTrack.shapes) if (!s.outside && s.frame >= start && s.frame <= stop) kfs.add(s.frame);
    const bothAtKf = [...kfs].filter((f) => stateAt(baseTrack, f).cuboid && stateAt(targetTrack, f).cuboid).sort((a, b) => a - b);
    if (bothAtKf.length > 0) {
      candidateFrames = bothAtKf;
    } else {
      for (let f = start; f <= stop; f++) {
        if (stateAt(baseTrack, f).cuboid && stateAt(targetTrack, f).cuboid) candidateFrames.push(f);
      }
    }
  }
  let cur = targetTrack;
  const changed: number[] = [];
  if (mode === 'resize' && fixedSize) {
    const pairs: { f: number; baseBottom: number; tgtCub: Cuboid; tgtStatus: ReturnType<typeof stateAt>['status'] }[] = [];
    const candSet = new Set<number>();
    let maxSz = MIN_ALIGN_SZ;
    for (const f of candidateFrames) {
      const baseCub = stateAt(baseTrack, f).cuboid;
      const tgtSt = stateAt(targetTrack, f);
      const tgtCub = tgtSt.cuboid;
      if (!baseCub || !tgtCub) continue;
      const baseBottom = baseCub.z - baseCub.sz / 2;
      const neededSz = Math.max(MIN_ALIGN_SZ, tgtCub.z + tgtCub.sz / 2 - baseBottom);
      if (neededSz > maxSz) maxSz = neededSz;
      pairs.push({ f, baseBottom, tgtCub, tgtStatus: tgtSt.status });
      candSet.add(f);
    }
    if (!pairs.length) return { track: cur, frames: changed };
    // Gồm cả chiều cao của các keyframe ngoài phạm vi căn để không thu nhỏ làm mất điểm ở các frame đó.
    for (const s of sortedShapes(targetTrack)) {
      if (s.outside || candSet.has(s.frame)) continue;
      const c = parseCuboid(s.points);
      if (c.sz > maxSz) maxSz = c.sz;
    }
    const changedSet = new Set<number>();
    for (const { f, baseBottom, tgtCub, tgtStatus } of pairs) {
      const nextCub: Cuboid = { ...tgtCub, z: baseBottom + maxSz / 2, sz: maxSz };
      if (Math.abs(nextCub.z - tgtCub.z) < 1e-4 && Math.abs(nextCub.sz - tgtCub.sz) < 1e-4 && tgtStatus === 'key') continue;
      cur = upsertKeyframe(cur, f, nextCub);
      changedSet.add(f);
    }
    // Đồng bộ cùng chiều cao maxSz cho các keyframe còn lại của track (giữ nguyên đáy).
    for (const s of sortedShapes(cur)) {
      if (s.outside || candSet.has(s.frame)) continue;
      const c = parseCuboid(s.points);
      if (Math.abs(c.sz - maxSz) < 1e-4) continue;
      const bot = c.z - c.sz / 2;
      cur = upsertKeyframe(cur, s.frame, { ...c, z: bot + maxSz / 2, sz: maxSz });
      changedSet.add(s.frame);
    }
    return { track: cur, frames: [...changedSet].sort((a, b) => a - b) };
  }
  for (const f of candidateFrames) {
    const baseCub = stateAt(baseTrack, f).cuboid;
    const tgtSt = stateAt(cur, f);
    const tgtCub = tgtSt.cuboid;
    if (!baseCub || !tgtCub) continue;
    const baseBottom = baseCub.z - baseCub.sz / 2;
    const nextCub = alignCuboidBottomZ(tgtCub, baseBottom, mode);
    if (Math.abs(nextCub.z - tgtCub.z) < 1e-4 && Math.abs(nextCub.sz - tgtCub.sz) < 1e-4 && tgtSt.status === 'key') continue;
    cur = upsertKeyframe(cur, f, nextCub);
    changed.push(f);
  }
  return { track: cur, frames: changed };
}
