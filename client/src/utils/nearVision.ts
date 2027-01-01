export type Side = 'rightEye' | 'leftEye';
export const RX_ROWS = ['dv', 'nv', 'add'] as const;
export type Row = 'dv' | 'nv' | 'pc';
export type EyeDraft = Partial<Record<Row, Record<string, unknown>>>;

export function textValue(v: unknown) {
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
}
export function hasPower(row?: Record<string, unknown>) {
  return ['sph', 'cyl', 'axis'].some((k) => textValue(row?.[k]) !== '');
}

// Only a newly entered ADD or a previously linked near row opts into calculation.
// Older records stored "Near / ADD" in one field and must not be reinterpreted.
export function updateReading(eye: EyeDraft, section: Row, field: string, value: string): EyeDraft {
  const next = { ...eye, [section]: { ...eye[section], [field]: value } };
  if (section !== 'dv' || (field !== 'add' && !eye.nv?.auto)) return next;
  const nv = { ...eye.nv };
  const add = textValue(next.dv?.add);
  const sphere = textValue(next.dv?.sph);
  if (!add && !eye.nv?.auto) return next;
  for (const key of ['sph', 'cyl', 'axis', 'auto']) delete nv[key];
  if (add) {
    nv.auto = true;
    if (sphere && Number.isFinite(Number(sphere)) && Number.isFinite(Number(add))) {
      nv.sph = Number((Number(sphere) + Number(add)).toFixed(6));
      for (const key of ['cyl', 'axis']) if (textValue(next.dv?.[key])) nv[key] = next.dv?.[key];
    }
  }
  return { ...next, nv };
}

export function serializeEye(eye: EyeDraft = {}) {
  const result: EyeDraft = {};
  for (const kind of ['dv', 'nv', 'pc'] as const) {
    const row = eye[kind];
    if (!row) continue;
    const output: Record<string, unknown> = {};
    for (const key of ['sph', 'cyl', 'axis', 'add', 'prism', 'h', 'v', 'va']) {
      const value = textValue(row[key]);
      if (!value) continue;
      if (['va', 'prism', 'h', 'v'].includes(key)) {
        output[key] = row[key];
        continue;
      }
      if (!Number.isFinite(Number(value)))
        throw new Error('Check the ' + key.toUpperCase() + ' reading');
      output[key] = Number(value);
    }
    if (kind === 'nv' && row.auto === true) {
      if (result.dv?.sph == null || result.dv.add == null)
        throw new Error('Enter DV SPH and ADD for the same eye. Enter 0 for plano.');
      output.auto = true;
      output.sph = Number((Number(result.dv.sph) + Number(result.dv.add)).toFixed(6));
      for (const key of ['cyl', 'axis']) {
        if (result.dv[key] == null) delete output[key];
        else output[key] = result.dv[key];
      }
    }
    if (Object.keys(output).length) result[kind] = output;
  }
  return result;
}
