import { Eye } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import RxTable from './RxTable';
import { hasPower, type EyeDraft, type Side } from '../utils/nearVision';
import { formatPower, formatAxis } from '../utils/rx';

type Reading = Record<string, unknown>;
type Prescription = Partial<Record<Side, EyeDraft & { single?: Reading }>> & { pd?: string };

function powers(row?: Reading) {
  if (!row || !hasPower(row)) return '—';
  const sphere = formatPower(row.sph);
  if (!hasPower({ cyl: row.cyl, axis: row.axis })) return sphere;
  return sphere + ' ' + formatPower(row.cyl) + ' × ' + formatAxis(row.axis);
}

export default function OrderPrescription({
  rx,
  embedded = false,
  compact = false,
}: {
  rx: Prescription;
  embedded?: boolean;
  compact?: boolean;
}) {
  const { uiT } = useTranslate();
  if (embedded) return <RxTable rx={rx} uiT={uiT} />;
  const single = (eye?: Prescription[Side]) =>
    eye && !hasPower(eye.dv) && !hasPower(eye.nv) ? (eye.single ?? (eye as Reading)) : undefined;
  const rows = [
    ['DV', rx.rightEye?.dv, rx.leftEye?.dv],
    ['NV', rx.rightEye?.nv, rx.leftEye?.nv],
    ['Rx', single(rx.rightEye), single(rx.leftEye)],
  ] as const;
  const visible = rows.filter(([, right, left]) => hasPower(right) || hasPower(left));
  if (!visible.length) return rx.pd ? <div className="text-xs">PD {rx.pd}</div> : null;
  if (compact)
    return (
      <div className="order-rx" role="group" aria-label={uiT('Prescription', 'प्रिस्क्रिप्शन')}>
        {visible.map(([label, right, left]) => (
          <div key={label} className="order-rx-group">
            <span
              className="order-rx-distance"
              title={
                label === 'DV'
                  ? uiT('Distance vision', 'दूर की दृष्टि')
                  : label === 'NV'
                    ? uiT('Near vision', 'पास की दृष्टि')
                    : undefined
              }
            >
              {label}
            </span>
            {(
              [
                ['R', right, uiT('Right eye', 'दाईं आँख')],
                ['L', left, uiT('Left eye', 'बाईं आँख')],
              ] as const
            ).map(([side, reading, name]) => {
              if (!reading || !hasPower(reading)) return null;
              const cylinder = hasPower({ cyl: reading.cyl, axis: reading.axis });
              return (
                <span key={side} className="order-rx-reading" data-eye={side}>
                  <span role="img" aria-label={name} title={name} className="order-rx-side">
                    <Eye size={15} aria-hidden="true" />
                    {side}
                  </span>
                  <strong title={uiT('Sphere', 'स्फीयर')}>{formatPower(reading.sph)}</strong>
                  {cylinder && (
                    <>
                      <span title={uiT('Cylinder', 'सिलिंडर')}>{formatPower(reading.cyl)}</span>
                      <span className="text-th-secondary">×</span>
                      <span title={uiT('Axis', 'अक्ष')}>{formatAxis(reading.axis)}</span>
                    </>
                  )}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    );
  return (
    <div className="rx-sheet">
      <table className="rx-eye rx-order" aria-label={uiT('Prescription', 'प्रिस्क्रिप्शन')}>
        <colgroup>
          <col style={{ width: '17%' }} />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>{rx.pd ? 'PD ' + rx.pd : 'Rx'}</th>
            <th scope="col">{uiT('Right', 'दायाँ')} (OD)</th>
            <th scope="col">{uiT('Left', 'बायाँ')} (OS)</th>
          </tr>
        </thead>
        <tbody>
          {visible.map(([label, right, left]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{powers(right)}</td>
              <td>{powers(left)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
