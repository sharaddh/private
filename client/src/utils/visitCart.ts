import { lensLabel, type Line, type LensSpec, type Offer } from './visit';
import type { Order } from '../types';
type Sale = { price: number; qty?: number; offer?: Offer };
export type Frame = Sale & {
  sku: string;
  brand: string;
  model: string;
  color: string;
  quantity?: number;
};
export type Lens = Sale & LensSpec;
export type Accessory = Sale & { name: string };
export type ManualItem = Line & { sku?: string; availableQty?: number };
export type CartLine = ManualItem & {
  source: 'frame' | 'lens' | 'accessory' | 'manual';
  index: number;
};
export function visitCart(
  frames: Frame[],
  lenses: Lens[],
  accessories: Accessory[],
  manual: ManualItem[]
): CartLine[] {
  const lines: CartLine[] = [];
  function add(
    source: CartLine['source'],
    index: number,
    item: Sale,
    description: string,
    sku?: string,
    availableQty?: number
  ) {
    lines.push({
      source,
      index,
      description: source === 'manual' ? description : description.replace(/\s+/g, ' ').trim(),
      sku: sku?.trim() || undefined,
      availableQty,
      price: item.price,
      qty: item.qty ?? 1,
      offer: item.offer,
    });
  }
  frames.forEach((f, i) =>
    add(
      'frame',
      i,
      f,
      'Frame: ' +
        [f.brand, f.model, f.color ? '(' + f.color + ')' : '', f.sku].filter(Boolean).join(' '),
      f.sku,
      f.quantity
    )
  );
  lenses.forEach((l, i) =>
    add(
      'lens',
      i,
      l,
      'Lens: ' +
        [l.brand, lensLabel(l), l.coating, l.index ? 'Index ' + l.index : '', l.expiry, l.sku]
          .filter(Boolean)
          .join(' · '),
      l.sku
    )
  );
  accessories.forEach((a, i) => add('accessory', i, a, 'Acc: ' + a.name));
  manual.forEach((m, i) => add('manual', i, m, m.description, m.sku, m.availableQty));
  return lines;
}
export function stockLines(lines: CartLine[]) {
  const totals = new Map<string, { sku: string; quantity: number; available?: number }>();
  for (const row of lines) {
    if (!row.sku) continue;
    const key = row.sku.toLowerCase();
    const entry = totals.get(key) ?? { sku: row.sku, quantity: 0 };
    entry.quantity += row.qty;
    if (row.availableQty != null) entry.available = row.availableQty;
    totals.set(key, entry);
  }
  return [...totals.values()];
}
export type SavedOrder = Order & {
  frame?: string;
  lens?: string;
  lensDetails?: Partial<Lens>[];
  extraFrames?: Frame[];
  accessoryDetails?: Accessory[];
};
export function repeatProducts(order: SavedOrder) {
  const frames: Frame[] = [],
    lenses: Lens[] = [];
  if (order.frame || order.frameBrand || order.frameModel || order.framePrice)
    frames.push({
      sku: order.frame || '',
      brand: order.frameBrand || '',
      model: order.frameModel || '',
      color: order.frameColor || '',
      price: order.framePrice || 0,
      qty: order.quantity || 1,
    });
  for (const f of order.extraFrames || [])
    frames.push({
      sku: f.sku,
      brand: f.brand,
      model: f.model,
      color: f.color,
      price: f.price,
      qty: f.qty,
    });
  const details = order.lensDetails?.length
    ? order.lensDetails
    : order.lensType || order.lens || order.lensBrand || order.lensPrice
      ? [{ design: order.lensType }]
      : [];
  details.forEach((l, i) =>
    lenses.push({
      sku: (!i ? order.lens : undefined) ?? l.sku ?? '',
      brand: (!i ? order.lensBrand : undefined) ?? l.brand ?? '',
      features: l.features || [],
      design: l.design || '',
      eye: l.eye || 'Both',
      layers: l.layers,
      index: (!i ? order.lensIndex : undefined) ?? l.index ?? '',
      coating: (!i ? order.coating : undefined) ?? l.coating ?? '',
      price: (!i ? order.lensPrice : undefined) ?? l.price ?? 0,
      qty: l.qty || (!frames.length && !i ? order.quantity || 1 : 1),
    })
  );
  const accessories = (order.accessories || []).map((name, i) => {
    const a = order.accessoryDetails?.[i];
    return { name, price: a?.name === name ? a.price : 0, qty: a?.name === name ? a.qty : 1 };
  });
  const type = order.lensDetails?.some((l) => l.expiry)
    ? 'contact_lens'
    : lenses.length && !frames.length
      ? 'new_lens'
      : frames.length && !lenses.length
        ? 'frame_change'
        : 'new';
  return { frames, lenses, accessories, type };
}
