import { createElement } from 'react';
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RxTable from './RxTable';

it('shows DV, NV, and ADD in order for each eye without a PC row', () => {
  const rx = {
    rightEye: { dv: { sph: 0, add: 2 }, nv: { sph: 2 }, pc: { sph: 9 } },
    leftEye: { dv: { sph: -1 } },
  };
  const html = renderToStaticMarkup(createElement(RxTable, { rx }));
  expect([...html.matchAll(/<th scope="row"[^>]*>([^<]+)<\/th>/g)].map((m) => m[1])).toEqual([
    'DV',
    'NV',
    'ADD',
    'DV',
    'NV',
    'ADD',
  ]);
  expect(html).toContain('0.00');
  expect(html).not.toContain('+9.00');
});

it('labels each eye, preserves signs, axis and acuity, and separates a missing value from zero', () => {
  const rx = {
    rightEye: { dv: { sph: '0', cyl: '-1.25', axis: 0, va: '6/6' }, nv: { sph: 1.25 } },
    leftEye: { dv: { sph: 2, axis: '180°' } },
  };
  const html = renderToStaticMarkup(createElement(RxTable, { rx }));
  for (const value of [
    'Right (OD)',
    'Left (OS)',
    '0.00',
    '-1.25',
    '0°',
    '6/6',
    '+1.25',
    '+2.00',
    '180°',
    '—',
  ])
    expect(html).toContain(value);
  expect(html).not.toContain('180°°');
});
it('does not invent an absent eye or force unclassified readings into DV', () => {
  const html = renderToStaticMarkup(
    createElement(RxTable, { rx: { leftEye: { single: { sph: '-0.25' } } } })
  );
  expect(html).toContain('Left (OS)');
  expect(html).not.toContain('Right (OD)');
  expect(html).not.toContain('>DV<');
});
