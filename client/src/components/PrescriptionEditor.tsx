import { useTranslate } from '../context/TranslateContext';
import { fmtVal } from '../utils/rx';
import {
  textValue,
  updateReading,
  hasPower,
  type EyeDraft,
  type Side,
  RX_ROWS,
} from '../utils/nearVision';
import ReadingPicker from './smart/ReadingPicker';

type Props = {
  rx: Partial<Record<Side, EyeDraft>>;
  onChange: (side: Side, eye: EyeDraft) => void;
  prism?: boolean;
};
export default function PrescriptionEditor({ rx, onChange, prism = false }: Props) {
  const { uiT } = useTranslate();
  return (
    <div className="grid md:grid-cols-2 gap-3">
      {(['rightEye', 'leftEye'] as const).map((side) => {
        const eye = rx[side] || {};
        const label =
          side === 'rightEye'
            ? uiT('Right eye (OD)', 'दाईं आँख (OD)')
            : uiT('Left eye (OS)', 'बाईं आँख (OS)');
        const auto = eye.nv?.auto === true;
        function cell(row: 'dv' | 'nv', key: 'sph' | 'cyl' | 'axis' | 'va' | 'add' | 'prism') {
          const value = textValue(eye[row]?.[key]);
          const name = side + ' ' + row + ' ' + key;
          if (row === 'nv' && auto && ['sph', 'cyl', 'axis'].includes(key)) {
            return (
              <output
                aria-label={name}
                className="block text-emerald-700 dark:text-emerald-300 font-semibold"
              >
                {value ? (key === 'axis' ? value + '°' : fmtVal(value)) : '—'}
              </output>
            );
          }
          return (
            <ReadingPicker
              kind={key}
              ariaLabel={name}
              value={String(eye[row]?.[key] ?? '')}
              onChange={(v) => onChange(side, updateReading(eye, row, key, v))}
              near={row === 'nv'}
              heading={[
                side === 'rightEye' ? 'OD' : 'OS',
                row.toUpperCase(),
                key === 'va' ? uiT('Vision', 'दृष्टि') : key.toUpperCase(),
              ].join(' · ')}
            />
          );
        }
        const auxiliary =
          prism || textValue(eye.dv?.prism) || textValue(eye.nv?.prism) || textValue(eye.nv?.add);
        return (
          <div
            key={side}
            className="min-w-0 rounded-lg border border-th-border p-2 sm:p-3 bg-th-elevated"
          >
            <table className="w-full table-fixed tabular-nums text-sm text-center [&_td]:p-0.5">
              <caption className="text-left font-bold pb-2">{label}</caption>
              <thead className="text-th-secondary text-[11px]">
                <tr>
                  <th className="w-9" scope="col">
                    Rx
                  </th>
                  {['SPH', 'CYL', uiT('Axis', 'अक्ष'), uiT('Vision', 'दृष्टि')].map((t) => (
                    <th scope="col" className="pb-1" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {RX_ROWS.map((row) =>
                  row === 'add' ? (
                    <tr key="add">
                      <th scope="row" className="text-xs">
                        ADD
                      </th>
                      <td>{cell('dv', 'add')}</td>
                      <td colSpan={3} className="text-xs text-th-secondary">
                        {auto && !textValue(eye.dv?.sph)
                          ? uiT('Enter DV SPH', 'DV SPH भरें')
                          : !auto && hasPower(eye.nv)
                            ? uiT('ADD replaces near power', 'ADD से NV बदलेगा')
                            : uiT('NV SPH = DV SPH + ADD', 'NV SPH = DV SPH + ADD')}
                      </td>
                    </tr>
                  ) : (
                    <tr key={row}>
                      <th scope="row" className="text-xs">
                        {row.toUpperCase()}
                      </th>
                      {(['sph', 'cyl', 'axis', 'va'] as const).map((key) => (
                        <td key={key}>{cell(row, key)}</td>
                      ))}
                    </tr>
                  )
                )}
              </tbody>
            </table>
            {auxiliary && (
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer py-1">
                  {uiT('Prism and additional readings', 'प्रिज़्म और अन्य माप')}
                </summary>
                <div className="grid grid-cols-2 gap-2">
                  {(['dv', 'nv'] as const).map((row) => (
                    <div key={row}>
                      {row.toUpperCase()} {uiT('Prism', 'प्रिज़्म')}
                      {cell(row, 'prism')}
                    </div>
                  ))}
                  {textValue(eye.nv?.add) && (
                    <div>
                      {uiT('Legacy NV ADD', 'पुराना NV ADD')}
                      {cell('nv', 'add')}
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
