import { expect, it } from 'vitest';
import { OPTIONS, readingOptions } from './powerOptions';

it('shows the full list of powers and axes without duplicates or a suggestion limit', () => {
  for (const kind of ['sph', 'cyl', 'axis', 'add', 'prism', 'va'] as const) {
    const values = readingOptions(kind, '', false);
    expect(values).toHaveLength(OPTIONS[kind].length);
    expect(new Set(values)).toEqual(new Set(OPTIONS[kind]));
  }
  const sph = readingOptions('sph', '', false);
  expect(sph).toContain('-20.00');
  expect(sph).toContain('+20.00');
  expect(readingOptions('axis', '', false)).toHaveLength(181);
  expect(readingOptions('axis', '178', false)).toEqual(['178']);
});

it('keeps negative and positive choices together and respects a typed sign or decimal', () => {
  expect(readingOptions('cyl', '', false).slice(0, 5)).toEqual([
    '0.00',
    '-0.25',
    '-0.50',
    '+0.25',
    '+0.50',
  ]);
  expect(readingOptions('sph', '-1.', false)).toEqual(['-1.00', '-1.25', '-1.50', '-1.75']);
  expect(readingOptions('sph', '+.5', false)).toEqual(['+0.50']);
  expect(readingOptions('cyl', '.75', false)).toEqual(['-0.75', '+0.75']);
  expect(readingOptions('sph', '0.00', false)).toEqual(['0.00']);
});

it('prioritizes positive additions and near acuities in their own fields', () => {
  expect(readingOptions('add', '', false)[1]).toBe('+0.25');
  expect(readingOptions('add', '-4', false)).toEqual(['-4.00']);
  expect(readingOptions('va', '', true)[0]).toBe('N6');
  expect(readingOptions('va', '6/6', true)[0]).toBe('6/6');
  expect(readingOptions('va', '', false)[0]).toBe('6/6');
});
