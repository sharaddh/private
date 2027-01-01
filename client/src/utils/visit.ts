import { fuzzyRankSuggestions } from './fuzzy';
export type Offer = { mode: 'amount' | 'percent'; value: number };
export type Line = { price: number; qty: number; description: string; offer?: Offer };
export type LensSpec = {
  eye?: 'Both' | 'Right' | 'Left';
  design?: string;
  layers?: string;
  expiry?: string;
  brand: string;
  features: string[];
  coating: string;
  index: string;
  sku: string;
};
export const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function reduction(base: number, d?: Offer) {
  if (!d) return 0;
  return money(d.mode === 'percent' ? (base * d.value) / 100 : d.value);
}
export function visitCurrency(n: number) {
  const amount = money(n);
  return (
    '₹' +
    amount.toLocaleString('en-IN', {
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

function exceedsLimit(base: number, offer?: Offer) {
  return (
    !!offer &&
    (!Number.isFinite(offer.value) ||
      offer.value < 0 ||
      offer.value > (offer.mode === 'percent' ? 100 : base))
  );
}

export function priceLine(item: Line) {
  const invalidQty = !Number.isInteger(item.qty) || item.qty < 1;
  const invalidPrice = !Number.isFinite(item.price) || item.price < 0;
  const gross = money(item.price * item.qty);
  const invalidDiscount = !invalidPrice && !invalidQty && exceedsLimit(gross, item.offer);
  const discount = reduction(gross, item.offer);
  return {
    gross,
    discount,
    total: money(gross - discount),
    invalidPrice,
    invalidQty,
    invalidDiscount,
    invalid: invalidQty || invalidPrice || invalidDiscount || !Number.isFinite(gross),
  };
}

export function priceVisit(items: Line[], overall: Offer, scheme = 0) {
  const rows = items.map(priceLine);
  const subtotal = money(rows.reduce((sum, r) => sum + r.gross, 0));
  const lines = money(rows.reduce((sum, r) => sum + r.discount, 0));
  const afterItems = money(subtotal - lines);
  const base = money(afterItems - scheme);
  const visit = reduction(base, overall);
  const discount = money(lines + visit + scheme);
  const invalidItems = rows.some((row) => row.invalid);
  const invalidVisit = exceedsLimit(base, overall);
  return {
    rows,
    overall,
    base,
    lines,
    afterItems,
    visit,
    scheme,
    subtotal,
    discount,
    total: money(subtotal - discount),
    invalidItems,
    invalidVisit,
    invalid:
      invalidItems ||
      items.some((item, i) => !item.description.trim() && rows[i].gross > 0) ||
      base < 0 ||
      invalidVisit,
  };
}
export type VisitPricing = ReturnType<typeof priceVisit>;
export function isHardcoat(coating: string) {
  return /^hard[\s-]*coat(?:ed)?$/i.test(coating.trim());
}

export function layerCount(raw?: string) {
  if (!raw || !/^0*[1-9]\d{0,2}\s*(?:l|layers?)?(?:\s+coating)?$/i.test(raw.trim())) return '';
  return parseInt(raw, 10) + 'L';
}

export function lensForVisit<T extends LensSpec>(lens: T, type: string) {
  const contact = type === 'contact_lens';
  return {
    ...lens,
    eye: type === 'new' ? ('Both' as const) : lens.eye,
    coating: contact ? '' : lens.coating,
    layers: contact || isHardcoat(lens.coating) ? undefined : lens.layers,
    expiry: contact ? lens.expiry : undefined,
  };
}

// Earlier visits stored the default pair as a separate part of the lens type.
export function displayLensType(value = '') {
  return (value || '')
    .split(' · ')
    .filter((part) => part !== 'Both eyes')
    .join(' · ');
}

export function displayBillItem(description: string) {
  if (!description?.startsWith('Lens: ')) return description;
  const details = displayLensType(description.slice(6));
  return details ? 'Lens: ' + details : 'Lens';
}

export function lensLabel(l: LensSpec) {
  return [
    l.design,
    l.eye === 'Right' ? 'Right OD · half pair' : l.eye === 'Left' ? 'Left OS · half pair' : '',
    ...l.features,
    !isHardcoat(l.coating) && layerCount(l.layers),
  ]
    .filter(Boolean)
    .join(' · ');
}
export function optionsFor(
  frames: { sku?: string; brand: string; model: string; color: string }[],
  lenses: LensSpec[],
  accessories: { name: string }[]
) {
  const values: Record<string, string[]> = {
    frameSku: frames.map((f) => f.sku || ''),
    frameBrand: frames.map((f) => f.brand),
    frameModel: frames.map((f) => f.model),
    frameColors: frames.map((f) => f.color),
    lensBrand: lenses.map((l) => l.brand),
    lensSku: lenses.map((l) => l.sku),
    lensIndexes: lenses.map((l) => l.index),
    lensFeatures: lenses.flatMap((l) => l.features),
    lensCoatings: lenses.map((l) => l.coating),
    lensDesigns: lenses.map((l) => l.design || ''),
    lensLayers: lenses.map((l) => (isHardcoat(l.coating) ? '' : layerCount(l.layers))),
    accessoryNames: accessories.map((a) => a.name),
  };
  return Object.entries(values).flatMap(([field, options]) =>
    [
      ...new Map(
        options
          .map((s) => s?.trim().replace(/\s+/g, ' '))
          .filter(Boolean)
          .map((s) => [s.toLowerCase(), s])
      ).values(),
    ].map((value) => ({ field, value }))
  );
}
const common =
  'Aarav Aarush Aditi Abhishek Aditya Ajay Akash Aman Amit Anil Anjali Ankit Ankita Ansh Arjun Ashish Asha Ashok Ayush Bansal Bhavna Bhavesh Choudhary Deepak Deepika Divya Dubey Fatima Gaurav Gupta Harsh Jain Jaiswal Kavita Khan Khushi Kumar Kumari Lakshmi Mahesh Manoj Meena Mishra Mohammed Mohan Mukesh Neha Nikhil Nisha Pankaj Patel Patil Pooja Prakash Priya Priyanka Rahul Raj Rajesh Rakesh Ramesh Ravi Riya Rohit Sagar Sanjay Sapna Sharma Sharad Shreya Singh Soni Sunil Verma Vijay Vikram Vivek Yadav'.split(
    ' '
  );
export function suggestName(query: string, known: string[]) {
  const words = query.trimStart().split(/\s+/);
  const last = words.pop() || '';
  const candidates = [...new Set([...common, ...known.flatMap((n) => n.split(/\s+/))])];
  const matches = last
    ? fuzzyRankSuggestions(last, candidates)
        .slice(0, 5)
        .map((s) => [...words, s].join(' '))
    : [];
  return [...new Set([...matches, ...fuzzyRankSuggestions(query, known)])];
}
export function pdTotal(right: string, left: string) {
  return Number(right) > 0 && Number(left) > 0 ? String(money(Number(right) + Number(left))) : '';
}
