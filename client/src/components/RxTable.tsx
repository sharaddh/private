import { RX_ROWS, textValue, type EyeDraft, type Side } from '../utils/nearVision';
import { formatPower, formatAxis } from '../utils/rx';
import './rx-table.css';

type Reading = Record<string, unknown>;
type Props = {
  rx: Partial<Record<Side, EyeDraft & { single?: Reading }>>;
  uiT?: (english: string, hindi: string) => string;
};

function hasReading(row?: Reading) {
  return ['sph', 'cyl', 'axis', 'va', 'add'].some((k) => textValue(row?.[k]));
}

export default function RxTable({ rx, uiT = (english) => english }: Props) {
  const tables = (['rightEye', 'leftEye'] as const).flatMap((side) => {
    const eye = rx[side];
    if (!eye) return [];
    const { dv, nv } = eye;
    const single = eye.single ?? (eye as Reading);
    const paired = hasReading(dv) || hasReading(nv);
    if (!paired && !hasReading(single)) return [];
    const right = side === 'rightEye';
    const name = right ? uiT('Right', 'दायाँ') : uiT('Left', 'बायाँ');
    const code = right ? 'OD' : 'OS';
    const addition = paired ? (dv?.add ?? nv?.add) : single.add;
    const rows = paired
      ? RX_ROWS
      : textValue(addition)
        ? (['single', 'add'] as const)
        : (['single'] as const);
    return [
      <table
        key={side}
        className="rx-eye"
        aria-label={name + ' (' + code + ') · ' + uiT('Prescription', 'प्रिस्क्रिप्शन')}
      >
        <colgroup>
          <col style={{ width: '25%' }} />
          <col style={{ width: '21%' }} />
          <col style={{ width: '21%' }} />
          <col style={{ width: '15%' }} />
          <col style={{ width: '18%' }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">
              <span>{name}</span> <small>{code}</small>
            </th>
            <th scope="col">SPH</th>
            <th scope="col">CYL</th>
            <th scope="col">{uiT('Axis', 'अक्ष')}</th>
            <th scope="col">{uiT('Vision', 'दृष्टि')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((kind) => {
            const data = kind === 'single' ? single : kind === 'add' ? undefined : eye[kind];
            const fullName =
              kind === 'dv'
                ? uiT('Distance vision', 'दूर की दृष्टि')
                : kind === 'nv'
                  ? uiT('Near vision', 'पास की दृष्टि')
                  : kind === 'add'
                    ? uiT('Addition', 'अतिरिक्त पावर')
                    : 'Rx';
            return (
              <tr key={kind}>
                <th scope="row" title={fullName}>
                  {kind === 'single' ? 'Rx' : kind.toUpperCase()}
                </th>
                {kind === 'add' ? (
                  <>
                    <td>{formatPower(addition)}</td>
                    <td colSpan={3} />
                  </>
                ) : (
                  <>
                    <td>{formatPower(data?.sph)}</td>
                    <td>{formatPower(data?.cyl)}</td>
                    <td>{formatAxis(data?.axis)}</td>
                    <td>{textValue(data?.va) || '—'}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>,
    ];
  });
  if (!tables.length) return null;
  return (
    <div className="rx-sheet">
      <div className="rx-eyes">{tables}</div>
    </div>
  );
}
