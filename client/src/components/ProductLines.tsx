import { Glasses, Layers, Package, ShoppingCart } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import { displayLensType } from '../utils/visit';
import type { OrderSummary } from '../utils/orderStages';

const icons = { Frame: Glasses, Lens: Layers, Acc: ShoppingCart, Item: Package };
type Kind = keyof typeof icons;
type Line = [Kind, string, string?];

function billLine(description: string): Line {
  const match = /^(Frame|Lens|Acc):\s*(.+)$/.exec(description);
  if (!match) return ['Item', description];
  return [match[1] as Kind, match[1] === 'Lens' ? displayLensType(match[2]) : match[2]];
}

export default function ProductLines({
  order,
  items,
  fallback,
  quantity,
}: {
  order?: Partial<OrderSummary>;
  items?: { description: string }[];
  fallback?: string;
  quantity?: number;
}) {
  const { uiT } = useTranslate();
  const labels = {
    Frame: uiT('Frame', 'फ्रेम'),
    Lens: uiT('Lens', 'लेंस'),
    Acc: uiT('Extra', 'अन्य'),
    Item: uiT('Item', 'आइटम'),
  };
  const lines: Line[] = [];
  if (order) {
    const frame = [order.frameBrand || order.frame, order.frameModel].filter(Boolean).join(' ');
    const frameSpecs = [order.frameColor, order.frameSize].filter(Boolean).join(' · ');
    if (frame || frameSpecs) lines.push(['Frame', frame, frameSpecs]);

    const [design, ...specs] = displayLensType(order.lensType).split(' · ');
    const lens = [order.lensBrand || order.lens, design].filter(Boolean).join(' ');
    const lensSpecs = [...specs, order.lensMaterial, order.lensIndex, order.coating, order.tint]
      .filter(Boolean)
      .join(' · ');
    if (lens || lensSpecs) lines.push(['Lens', lens, lensSpecs]);
    for (const extra of order.accessories || []) if (extra) lines.push(['Acc', extra]);
  }
  if (!lines.length && items) {
    for (const item of items) if (item.description) lines.push(billLine(item.description));
  }
  if (!lines.length && fallback) lines.push(['Item', fallback]);
  if (!lines.length) return null;
  return (
    <span className="grid min-w-0 gap-1.5 py-1 text-[13px] leading-5 text-th-text">
      {lines.map(([kind, value, specs], i) => {
        const Icon = icons[kind];
        const detail =
          kind === 'Lens'
            ? specs
                ?.split(' · ')
                .map((part) => {
                  const layers = /^(\d+)L$/.exec(part);
                  return layers
                    ? layers[1] + ' ' + uiT(layers[1] === '1' ? 'layer' : 'layers', 'परत')
                    : part;
                })
                .join(' · ')
            : specs;
        return (
          <span key={i} className="flex gap-2 items-start">
            <span className="inline-flex items-center gap-1.5 w-[66px] shrink-0 text-th-secondary font-medium">
              <Icon size={16} aria-hidden="true" />
              {labels[kind]}
            </span>
            <span className="min-w-0 flex-1 flex flex-wrap gap-x-2 [overflow-wrap:anywhere]">
              {value && <span className="font-medium">{value}</span>}
              {detail && <span className="text-th-secondary">{detail}</span>}
            </span>
            {i === 0 && !!quantity && (
              <span className="text-xs text-th-secondary shrink-0 tabular-nums">× {quantity}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}
