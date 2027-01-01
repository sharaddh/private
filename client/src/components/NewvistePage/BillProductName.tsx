import { useTranslate } from '../../context/TranslateContext';
import type { CartLine } from '../../utils/visitCart';

// The saved bill keeps the full description. Only the visible product heading is localized.
export default function BillProductName({
  item,
  compact = false,
}: {
  item: CartLine;
  compact?: boolean;
}) {
  const { uiT } = useTranslate();
  if (item.source === 'manual')
    return <span className="[overflow-wrap:anywhere]">{item.description}</span>;
  const type =
    item.source === 'frame'
      ? uiT('Frame', 'फ्रेम')
      : item.source === 'lens'
        ? uiT('Lens', 'लेंस')
        : uiT('Accessory', 'एक्सेसरी');
  const [name, ...details] = item.description.replace(/^(Frame|Lens|Acc):\s*/, '').split(' · ');
  return (
    <span className="[overflow-wrap:anywhere]">
      <span className={compact ? '' : 'font-semibold'}>{type}</span>
      {name && <span> · {name}</span>}
      {!compact && details.length > 0 && (
        <span className="block mt-0.5 text-xs leading-relaxed text-th-secondary">
          {details.join(' · ')}
        </span>
      )}
    </span>
  );
}
