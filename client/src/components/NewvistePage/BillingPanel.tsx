import BillProductName from './BillProductName';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { FileText, Minus, Plus, Search, Trash2 } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';
import { visitCurrency as cash, type Offer, type VisitPricing } from '../../utils/visit';
import type { CartLine, ManualItem, stockLines } from '../../utils/visitCart';
import type { InventoryItem } from '../../types';
import SmartSuggestInput from '../smart/SmartSuggestInput';
import api from '../../api';

interface Props {
  direct?: boolean;
  billItems: CartLine[];
  setBillItems: Dispatch<SetStateAction<ManualItem[]>>;
  updateBillItem: (
    i: number,
    field: 'description' | 'price' | 'qty' | 'offer',
    value: string | number | Offer
  ) => void;
  removeBillItem: (i: number) => void;
  pricing: VisitPricing;
  stock: ReturnType<typeof stockLines>;
}

const field =
  'block min-w-0 w-full h-11 md:h-10 text-sm font-medium tabular-nums text-th-text rounded-md border bg-th-base px-2.5 outline-none placeholder:text-th-muted focus:ring-2 focus:ring-th-accent/20 focus:border-th-accent aria-[invalid=true]:border-red-500 border-th-border';
const group =
  'flex min-w-0 w-full h-11 md:h-10 rounded-md border border-th-border bg-th-base items-stretch focus-within:ring-2 focus-within:ring-th-accent/20 focus-within:border-th-accent';
const inner =
  'min-w-0 w-full text-sm tabular-nums font-medium text-th-text bg-transparent outline-none';
const mobileHeading = 'mb-1 block text-xs font-medium text-th-secondary md:hidden';
const cell = 'min-w-0 md:align-middle md:px-2 md:py-3';
const errorStyle = 'text-xs font-medium text-red-700 dark:text-red-400';
const numeric = {
  type: 'number',
  min: 0,
  step: 0.01,
  inputMode: 'decimal',
  onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
  onWheel: (e: React.WheelEvent<HTMLInputElement>) => e.currentTarget.blur(),
} as const;

function InventorySearch({ add, direct }: { direct?: boolean; add: (item: ManualItem) => void }) {
  const { uiT } = useTranslate();
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<InventoryItem[]>([]);
  const [loaded, setLoaded] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const response = await api.get<{ data: InventoryItem[] }>(
          '/api/inventory?limit=12&q=' + encodeURIComponent(text)
        );
        if (!current) return;
        if (!response.success) throw new Error();
        if (!Array.isArray(response.data?.data)) throw Error();
        setMatches(response.data.data);
        setLoaded(text);
      } catch {
        if (current) setFailed(true);
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  const items = new Map(matches.map((item) => [item.sku, item]));
  function change(next: string) {
    setQuery(next);
    setLoaded('');
    setMatches([]);
    setFailed(false);
  }
  return (
    <div className="relative col-span-2 row-start-2 md:col-auto md:row-auto md:w-full md:max-w-lg md:justify-self-end">
      <Search
        size={16}
        className="pointer-events-none absolute left-3 top-3.5 md:top-3 z-10 text-th-secondary"
      />
      <SmartSuggestInput
        autoFocus={direct && window.matchMedia('(pointer:fine)').matches}
        loading={query.trim().length >= 2 && !failed && loaded !== query.trim()}
        aria-label={uiT('Search inventory', 'इन्वेंटरी खोजें')}
        placeholder={uiT('Search by SKU, brand or model', 'SKU, ब्रांड या मॉडल से खोजें')}
        className={field + ' pl-9'}
        value={query}
        onChange={change}
        suggestions={[...items.keys()]}
        maxSuggestions={12}
        filterOptions={(_, list) => list}
        optionDisabled={(sku) => (items.get(sku)?.quantity ?? 0) <= 0}
        dropdownClassName="!w-full !max-w-full"
        optionClassName="disabled:opacity-50"
        renderOption={(sku) => {
          const item = items.get(sku)!;
          return (
            <>
              <span className="min-w-0 text-left">
                <span className="block truncate font-semibold">
                  {item.brand} {item.model} {item.color}
                </span>
                <span className="block truncate text-xs text-th-secondary">
                  {sku} · {uiT('Stock', 'स्टॉक')} {item.quantity}
                </span>
              </span>
              <span className="ml-auto shrink-0 tabular-nums">{cash(item.sellingPrice || 0)}</span>
            </>
          );
        }}
        onSelect={(sku) => {
          const item = items.get(sku);
          if (!item || item.quantity <= 0) return;
          const description =
            [item.brand, item.model, item.color ? '(' + item.color + ')' : '']
              .filter(Boolean)
              .join(' ') || sku;
          add({
            description,
            sku,
            price: item.sellingPrice || 0,
            qty: 1,
            availableQty: item.quantity,
          });
          change('');
        }}
      />
      {loaded && !matches.length && (
        <p role="status" className="mt-1 text-xs text-th-secondary">
          {uiT(
            'No stock match. Use Add item for a manual entry.',
            'स्टॉक नहीं मिला। आइटम जोड़ें चुनें।'
          )}
        </p>
      )}
      {failed && (
        <p role="alert" className={errorStyle}>
          {uiT('Could not search stock. Try again.', 'स्टॉक नहीं मिला। फिर कोशिश करें।')}
        </p>
      )}
    </div>
  );
}

function Quantity({
  value,
  max,
  label,
  onChange,
  invalid,
  describedBy,
}: {
  value: number;
  max?: number;
  label: string;
  onChange: (qty: number) => void;
  invalid: boolean;
  describedBy?: string;
}) {
  const { uiT } = useTranslate();
  const button =
    'hidden min-[500px]:flex w-7 xl:w-8 shrink-0 items-center justify-center rounded-md hover:bg-th-hover disabled:text-th-muted disabled:opacity-50 disabled:hover:bg-transparent';
  return (
    <div className={group + (invalid ? ' !border-red-500' : '')}>
      <button
        type="button"
        tabIndex={-1}
        disabled={value <= 1}
        aria-label={uiT('Decrease ', 'घटाएँ ') + label}
        className={button}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={14} />
      </button>
      <input
        {...numeric}
        inputMode="numeric"
        step={1}
        min={1}
        max={max}
        aria-label={label}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={inner + ' text-center'}
        placeholder="0"
        value={value || ''}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={max !== undefined && value >= max}
        aria-label={uiT('Increase ', 'बढ़ाएँ ') + label}
        className={button}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

function ItemDiscount({
  offer,
  gross,
  invalid,
  onChange,
  index,
  describedBy,
}: {
  offer?: Offer;
  gross: number;
  invalid: boolean;
  onChange: (d: Offer) => void;
  index: number;
  describedBy?: string;
}) {
  const { uiT } = useTranslate();
  const mode = offer?.mode || 'percent';
  const label = uiT('Item discount', 'आइटम छूट') + ' ' + index;
  return (
    <div
      role="group"
      aria-label={label + ' ' + uiT('type', 'प्रकार')}
      className={group + (invalid ? ' !border-red-500' : '')}
    >
      <input
        {...numeric}
        max={mode === 'percent' ? 100 : gross}
        aria-label={label}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className={inner + ' text-right px-2 placeholder:text-th-muted'}
        placeholder="0"
        value={offer?.value ?? ''}
        onChange={(e) => onChange({ mode, value: Number(e.target.value) })}
      />
      <div className="flex shrink-0 gap-0.5 p-0.5 border-l border-th-border">
        {(['percent', 'amount'] as const).map((next) => (
          <button
            type="button"
            key={next}
            aria-label={
              uiT(
                next === 'percent' ? 'Percentage discount' : 'Flat discount',
                next === 'percent' ? 'प्रतिशत छूट' : 'निश्चित छूट'
              ) +
              ' ' +
              index
            }
            aria-pressed={mode === next}
            onClick={() => onChange({ mode: next, value: offer?.value ?? 0 })}
            className={
              'w-8 min-[375px]:w-9 md:w-8 xl:w-9 text-sm font-semibold rounded ' +
              (mode === next
                ? 'bg-th-accent/15 text-th-accent'
                : 'text-th-secondary hover:text-th-text hover:bg-th-hover')
            }
          >
            {next === 'percent' ? '%' : '₹'}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function BillingPanel({
  direct,
  billItems,
  setBillItems,
  updateBillItem,
  removeBillItem,
  pricing,
  stock,
}: Props) {
  const { uiT } = useTranslate();
  const table = useRef<HTMLTableElement>(null);
  const focusNew = useRef(false);
  const bySku = new Map(stock.map((entry) => [entry.sku.toLowerCase(), entry]));
  const title = uiT('Bill items', 'बिल आइटम');
  const priceHeader = uiT('Unit price', 'इकाई मूल्य');
  const quantityHeader = uiT('Qty', 'मात्रा');
  const discountHeader = uiT('Discount', 'छूट');
  const amountHeader = uiT('Net amount', 'शुद्ध राशि');
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    table.current?.querySelector<HTMLInputElement>('tbody tr:last-child input[data-name]')?.focus();
  }, [billItems.length]);
  function add(item: ManualItem) {
    setBillItems((items) => {
      const idx = item.sku
        ? items.findIndex(
            (line) =>
              line.sku === item.sku &&
              line.price === item.price &&
              !line.offer?.value &&
              line.description === item.description
          )
        : -1;
      if (idx === -1) return [...items, item];
      return items.map((line, i) =>
        i === idx ? { ...line, qty: line.qty + 1, availableQty: item.availableQty } : line
      );
    });
  }

  return (
    <section
      aria-label={title}
      className="rounded-lg bg-th-surface border border-th-border text-th-text"
    >
      <header className="grid grid-cols-[1fr_auto] md:grid-cols-[auto_1fr_auto] gap-3 items-center p-3 md:px-4">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <FileText size={19} className={direct ? 'text-th-secondary' : 'text-th-accent'} />
          {title}
          {!!billItems.length && (
            <span className="text-sm font-medium text-th-secondary">{billItems.length}</span>
          )}
        </h2>
        <InventorySearch direct={direct} add={add} />
        <button
          type="button"
          onClick={() => {
            focusNew.current = true;
            add({ description: '', price: 0, qty: 1 });
          }}
          className={
            'flex h-11 md:h-10 items-center justify-center gap-1.5 px-3.5 rounded-md text-sm font-semibold hover:opacity-90 ' +
            (direct ? 'bg-[var(--text-base)] text-[var(--bg-surface)]' : 'bg-[#1ed760] text-black')
          }
        >
          <Plus size={16} />
          {uiT('Add item', 'आइटम जोड़ें')}
        </button>
      </header>
      {!billItems.length ? (
        <p className="text-sm text-th-secondary border-t border-th-border px-4 py-6 text-center">
          {uiT(
            'Search inventory or add an item to start the bill.',
            'बिल शुरू करने के लिए इन्वेंटरी खोजें या आइटम जोड़ें।'
          )}
        </p>
      ) : (
        <>
          <table
            ref={table}
            aria-label={title}
            className="block md:table table-fixed w-full text-sm tabular-nums"
            onKeyDown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.nativeEvent.isComposing ||
                !(event.target instanceof HTMLInputElement)
              )
                return;
              event.preventDefault();
              const inputs = Array.from(event.currentTarget.querySelectorAll('input'));
              const next = inputs.indexOf(event.target) + (event.shiftKey ? -1 : 1);
              inputs[next]?.focus();
            }}
            onFocusCapture={({ target }) => {
              if (!(target instanceof HTMLInputElement)) return;
              const rect = target.getBoundingClientRect();
              const footer = window.matchMedia('(min-width:1024px)').matches ? 90 : 150;
              if (rect.top < 160 || rect.bottom > window.innerHeight - footer)
                target.scrollIntoView({ block: 'center', behavior: 'instant' });
            }}
          >
            <thead className="sr-only md:not-sr-only md:table-header-group text-xs text-th-secondary bg-th-elevated">
              <tr className="border-y border-th-border [&_th]:font-semibold [&_th]:py-2.5">
                <th scope="col" className="text-left pl-4">
                  {uiT('Item', 'आइटम')}
                </th>
                <th scope="col" className="w-[104px] xl:w-[144px]">
                  {priceHeader} (₹)
                </th>
                <th scope="col" className="w-[108px] xl:w-[132px]">
                  {quantityHeader}
                </th>
                <th scope="col" className="w-[154px] xl:w-[196px]">
                  {discountHeader}
                </th>
                <th scope="col" className="w-[104px] xl:w-[132px] pr-2 text-right">
                  {amountHeader}
                </th>
                <th scope="col" className="w-12">
                  <span className="sr-only">{uiT('Remove', 'हटाएँ')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {billItems.map((item, i) => {
                const n = i + 1;
                const row = pricing.rows[i];
                const entry = item.sku ? bySku.get(item.sku.toLowerCase()) : undefined;
                const available = entry?.available;
                const over = available != null && entry != null && entry.quantity > available;
                const max =
                  available != null && entry
                    ? Math.max(0, available - (entry.quantity - item.qty))
                    : undefined;
                const errId = 'bill-error-' + n;
                const error = row.invalidQty
                  ? uiT(
                      'Enter a whole quantity of at least 1.',
                      'मात्रा कम से कम 1 और पूर्ण अंक में भरें।'
                    )
                  : over
                    ? uiT(
                        'Only ' + available + ' in stock across all rows.',
                        'सभी पंक्तियों के लिए स्टॉक में केवल ' + available + ' हैं।'
                      )
                    : row.invalidPrice
                      ? uiT('Price cannot be negative.', 'मूल्य ऋणात्मक नहीं हो सकता।')
                      : row.invalidDiscount
                        ? item.offer?.mode === 'percent'
                          ? uiT('Use 0 to 100%.', '0 से 100% भरें।')
                          : uiT(
                              'Use ₹0 to ' + cash(row.gross) + '.',
                              '₹0 से ' + cash(row.gross) + ' भरें।'
                            )
                        : '';
                return (
                  <tr
                    key={item.source + '-' + item.index}
                    className="relative grid grid-cols-[minmax(0,1fr)_minmax(0,.59fr)_minmax(0,1.6fr)] min-[500px]:grid-cols-[1fr_1fr_1.35fr] gap-x-2 gap-y-2.5 p-3 border-t md:table-row md:border-t-0 md:border-b border-th-border focus-within:bg-th-hover/30"
                  >
                    <td className={cell + ' col-span-3 pr-11 md:pr-2 md:pl-4'}>
                      {item.source === 'manual' ? (
                        <input
                          data-name
                          className={field}
                          placeholder={uiT('Item name', 'आइटम का नाम')}
                          aria-label={uiT('Item name', 'आइटम का नाम') + ' ' + n}
                          value={item.description}
                          onChange={(e) => updateBillItem(i, 'description', e.target.value)}
                        />
                      ) : (
                        <div
                          title={uiT(
                            'Edit product details on the Order step',
                            'ऑर्डर में विवरण बदलें'
                          )}
                        >
                          <BillProductName item={item} />
                        </div>
                      )}
                      {available != null && !over && (
                        <p className="mt-1 text-xs text-th-secondary">
                          {item.source === 'manual' && item.sku ? item.sku + ' · ' : ''}
                          {uiT('In stock', 'स्टॉक में')} {available}
                        </p>
                      )}
                      {error && (
                        <p id={errId} role="alert" className={errorStyle + ' mt-1'}>
                          {error}
                        </p>
                      )}
                    </td>
                    <td className={cell}>
                      <span aria-hidden className={mobileHeading}>
                        {priceHeader} (₹)
                      </span>
                      <input
                        {...numeric}
                        aria-label={priceHeader + ' ' + n}
                        aria-invalid={row.invalidPrice}
                        aria-describedby={row.invalidPrice ? errId : undefined}
                        className={field + ' text-right'}
                        value={item.price || ''}
                        placeholder="0"
                        onChange={(e) => updateBillItem(i, 'price', Number(e.target.value))}
                      />
                    </td>
                    <td className={cell}>
                      <span aria-hidden className={mobileHeading + ' text-center'}>
                        {quantityHeader}
                      </span>
                      <Quantity
                        label={uiT('Quantity', 'मात्रा') + ' ' + n}
                        value={item.qty}
                        max={max}
                        invalid={over || row.invalidQty}
                        describedBy={over || row.invalidQty ? errId : undefined}
                        onChange={(qty) => updateBillItem(i, 'qty', qty)}
                      />
                    </td>
                    <td className={cell}>
                      <span aria-hidden className={mobileHeading}>
                        {discountHeader}
                      </span>
                      <ItemDiscount
                        index={n}
                        offer={item.offer}
                        gross={row.gross}
                        invalid={row.invalidDiscount}
                        describedBy={row.invalidDiscount ? errId : undefined}
                        onChange={(offer) => updateBillItem(i, 'offer', offer)}
                      />
                    </td>
                    <td
                      className={
                        cell +
                        ' col-span-3 flex items-center justify-end gap-2 text-right md:table-cell'
                      }
                    >
                      <span aria-hidden className="text-xs text-th-secondary md:hidden">
                        {amountHeader}
                      </span>
                      <strong className="whitespace-nowrap">
                        {row.invalid ? '—' : cash(row.total)}
                      </strong>
                      {!row.invalid && row.discount > 0 && (
                        <span className="mr-auto -order-1 text-xs font-medium text-th-accent md:block md:mt-1">
                          {uiT('Saved', 'बचत')} {cash(row.discount)}
                        </span>
                      )}
                    </td>
                    <td className="absolute top-0.5 right-1 md:static md:align-middle">
                      <button
                        type="button"
                        className="flex h-11 w-11 md:w-10 md:h-10 items-center justify-center rounded-md text-th-secondary hover:text-red-500 hover:bg-red-500/10"
                        aria-label={
                          uiT('Remove item', 'आइटम हटाएँ') +
                          ' ' +
                          n +
                          (item.description ? ' · ' + item.description : '')
                        }
                        onClick={() => removeBillItem(i)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-th-border md:border-t-0 px-3 md:pl-4 md:pr-14 py-3 text-sm">
            <span className="text-th-secondary">
              {pricing.lines > 0 && !pricing.invalidItems
                ? uiT('After item discounts', 'आइटम छूट के बाद')
                : uiT('Items subtotal', 'आइटम का योग')}
            </span>
            <strong className="tabular-nums text-base">
              {pricing.invalidItems ? '—' : cash(pricing.afterItems)}
            </strong>
          </div>
        </>
      )}
    </section>
  );
}
