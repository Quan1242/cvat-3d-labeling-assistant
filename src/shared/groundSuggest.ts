import type { GroundKind, GroundResult } from './ground';

/** Gợi ý chọn nguồn mặt đường cho một frame của một object. */
export interface GroundAdvice {
  kind: GroundKind;
  reason: string; // vì sao gợi ý nguồn này
  conflict: boolean; // đo riêng và Patchwork++ cùng đủ tin nhưng lệch nhau quá `agree`: nên xem cả 3 bằng mắt
  dzCm: Partial<Record<GroundKind, number>>; // đáy box phải dời bao nhiêu cm để chạm mặt đường của từng nguồn (âm = hạ xuống)
  detail: string; // văn bản cho tooltip
}

const LABEL: Record<GroundKind, string> = { measured: 'local', ego: 'ego', pw: 'patchwork++', nearby: 'box quanh' };
const usable = (g: GroundResult | null | undefined): g is GroundResult => !!g && g.confident && !g.ambiguous && !g.inconsistent;
const fmtCm = (m: number) => `${m >= 0 ? '+' : '−'}${Math.round(Math.abs(m) * 100)} cm`;

/**
 * Thứ tự ưu tiên (ưu tiên mặt đường trước):
 * 1. đo riêng (đo trực tiếp mặt đường quanh object, chắc nhất khi đường rõ)
 * 2. Patchwork++ (mặt đường fit từ điểm mặt đất, lấp ca xa / thưa / bị che)
 * 3. box quanh (cao độ đáy z − sz/2 của các box xung quanh gần nhất khi không đo được mặt đường)
 * 4. ego z=0 (mốc chung của cả cảnh, dùng khi các cách trên không có).
 */
export function adviseGround(c: Partial<Record<GroundKind, GroundResult | null>>, agree: number): GroundAdvice {
  const dzCm: Partial<Record<GroundKind, number>> = {};
  for (const k of ['measured', 'pw', 'nearby', 'ego'] as const) { const g = c[k]; if (g) dzCm[k] = Math.round(g.dz * 100); }
  const m = usable(c.measured) ? c.measured : null;
  const p = usable(c.pw) ? c.pw : null;
  const nb = usable(c.nearby) ? c.nearby : null;
  const conflict = !!m && !!p && Math.abs(m.groundW - p.groundW) > agree;
  let kind: GroundKind, reason: string;
  if (m) {
    kind = 'measured';
    reason = conflict ? `đo riêng đủ tin nhưng lệch Patchwork++ ${fmtCm(m.groundW - p!.groundW)}: nên so bằng mắt (bật "hiện cả")` : 'đo riêng đủ tin';
  } else if (p) {
    kind = 'pw';
    reason = 'không đo riêng được (thưa / xa / bị che / mơ hồ), Patchwork++ đủ tin';
  } else if (nb) {
    kind = 'nearby';
    reason = `không đo được mặt đường, lấy theo đáy ${nb.n} box xung quanh`;
  } else {
    kind = 'ego';
    reason = 'không có nguồn đo hay box xung quanh nào đủ tin ở frame này, chỉ còn mốc ego z=0';
  }
  const order = (['measured', 'pw', ...(c.nearby !== undefined ? ['nearby' as const] : []), 'ego'] as const);
  const parts = order.map((k) => {
    const g = c[k];
    if (!g) return `${LABEL[k]}: không đo được`;
    return `${LABEL[k]}: ${fmtCm(g.dz)}${k === 'ego' || usable(g) ? '' : ' (chưa đủ tin)'}`;
  });
  return { kind, reason, conflict, dzCm, detail: `Gợi ý ${LABEL[kind]}: ${reason}.\nĐáy box so với mặt đường: ${parts.join(' · ')}` };
}
