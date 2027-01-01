import { textValue, serializeEye, type EyeDraft } from './nearVision';
/**
 * Shared prescription formatting utilities.
 * Follows standard optometry notation:
 *   SPH -2.00 / CYL -1.25 × AXIS 180
 *   ADD +2.00   PD 62   VA 6/6
 */

export function fmtVal(v: number | string): string {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  if (isNaN(n)) return String(v);
  return n > 0 ? `+${n.toFixed(2)}` : n.toFixed(2);
}

/** Check if a single eye has any prescription data */
export function hasEyeData(eye: any): boolean {
  if (!eye || typeof eye !== 'object') return false;
  for (const sub of ['dv', 'nv'] as const) {
    const section = eye[sub];
    if (section && typeof section === 'object') {
      for (const val of Object.values(section)) {
        if (val != null && val !== '') return true;
      }
    }
  }
  return false;
}

export function cleanEyeSet(e: EyeDraft) {
  // A new visit may be prefilled from an older record. Do not carry hidden PC fields forward.
  const out = serializeEye({ dv: e?.dv, nv: e?.nv });
  return Object.keys(out).length ? out : undefined;
}

export function formatPower(value: unknown) {
  const raw = textValue(value);
  if (!raw) return '—';
  return Number.isFinite(Number(raw)) ? fmtVal(Number(raw)) : raw;
}
export function formatAxis(value: unknown) {
  const raw = textValue(value);
  return raw && Number.isFinite(Number(raw)) ? raw + '°' : raw || '—';
}

// Compact previews always identify the selected distance. Never mix DV and NV values.
export function compactRx(
  dv?: Record<string, unknown>,
  nv?: Record<string, unknown>
): string | null {
  const has = (row?: Record<string, unknown>) =>
    ['sph', 'cyl', 'axis', 'va'].some((key) => textValue(row?.[key]));
  const row = has(dv) ? dv : has(nv) ? nv : null;
  if (!row) return null;
  const fields = [row === dv ? 'DV' : 'NV'];
  if (textValue(row.sph)) fields.push('SPH ' + formatPower(row.sph));
  if (textValue(row.cyl)) fields.push('CYL ' + formatPower(row.cyl));
  if (textValue(row.axis)) fields.push('× ' + formatAxis(row.axis));
  if (textValue(row.va)) fields.push('VA ' + textValue(row.va));
  return fields.join(' ');
}
