import { it, expect } from 'vitest';
import { updateReading, serializeEye } from './nearVision';
import { cleanEyeSet } from './rx';

it('uses signed sphere and keeps measured acuities independent', () => {
  const eye = updateReading(
    { dv: { sph: '-2.75', cyl: '-1.25', axis: 0, va: '6/6' }, nv: { va: 'N6' } },
    'dv',
    'add',
    '+2.00'
  );
  expect(eye.nv).toEqual({ auto: true, sph: -0.75, cyl: '-1.25', axis: 0, va: 'N6' });
  expect(cleanEyeSet(eye)?.nv).toEqual({ ...eye.nv, cyl: -1.25 });
  expect(updateReading(eye, 'dv', 'sph', '+0.50').nv?.sph).toBe(2.5);
  expect(updateReading(eye, 'dv', 'cyl', '').nv?.cyl).toBeUndefined();
});
it('allows ADD before DV, requires DV to save and accepts explicit zero', () => {
  const eye = updateReading({}, 'dv', 'add', '2');
  expect(eye.nv?.sph).toBeUndefined();
  expect(() => serializeEye(eye)).toThrow(/DV SPH/);
  const zero = updateReading(eye, 'dv', 'sph', '0');
  expect(serializeEye(zero).nv?.sph).toBe(2);
  expect(updateReading(zero, 'dv', 'add', '0').nv?.sph).toBe(0);
});
it('does not infer addition or replace a legacy near reading on distance edits', () => {
  const eye = { dv: { sph: -2 }, nv: { sph: 1.25, cyl: -0.75, axis: 180 }, pc: { h: '2', v: '3' } };
  expect(serializeEye(updateReading(eye, 'dv', 'sph', '-3'))).toEqual({ ...eye, dv: { sph: -3 } });
});
it('removes calculated fields on clearing ADD without erasing near vision acuity', () => {
  const eye = updateReading({ dv: { sph: -1, cyl: 0 }, nv: { va: 'N8' } }, 'dv', 'add', '1');
  expect(serializeEye(updateReading(eye, 'dv', 'add', '')).nv).toEqual({ va: 'N8' });
});

it('leaves historical PC on the original record without copying it to new visits', () => {
  const old = { dv: { sph: 0 }, pc: { sph: -1, axis: 90 } };
  expect(serializeEye(old)).toEqual(old);
  expect(cleanEyeSet(old)).toEqual({ dv: { sph: 0 } });
  expect(cleanEyeSet({ pc: old.pc })).toBeUndefined();
});
