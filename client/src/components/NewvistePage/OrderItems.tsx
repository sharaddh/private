import { createPortal } from 'react-dom';
import { useId, useRef, useState, type Dispatch, type SetStateAction, type ReactNode } from 'react';
import { Check, ChevronDown, Glasses, Grid3X3, Layers, Plus, ScanLine, X } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';
import SmartSuggestInput from '../smart/SmartSuggestInput';
import {
  CATALOG_OPTION_HINDI,
  cleanOption,
  optionLimit,
  type CatalogField,
  type FormOptions,
} from '../../hooks/useFormCatalog';
import type { Frame, Lens, Accessory } from '../../utils/visitCart';
import { isHardcoat, layerCount } from '../../utils/visit';
import { fuzzyRankSuggestions } from '../../utils/fuzzy';
import type { InventoryItem } from '../../types';

type Change<T> = (index: number, field: keyof T, value: T[keyof T]) => void;
interface Props {
  formOptions: FormOptions;
  visitType: string;
  orderFrames: Frame[];
  setOrderFrames: Dispatch<SetStateAction<Frame[]>>;
  updateFrame: Change<Frame>;
  removeFrame: (i: number) => void;
  orderLenses: Lens[];
  setOrderLenses: Dispatch<SetStateAction<Lens[]>>;
  updateLens: Change<Lens>;
  removeLens: (i: number) => void;
  orderAccessories: Accessory[];
  setOrderAccessories: Dispatch<SetStateAction<Accessory[]>>;
  updateAccessory: Change<Accessory>;
  removeAccessory: (i: number) => void;
  onScan: () => void;
  searchInventory: (q: string, type: 'frame', idx: number) => void;
  suggestions: InventoryItem[];
  suggestionsFor: { type: 'frame'; idx: number } | null;
}

const input =
  'block h-10 w-full min-w-0 rounded-md border border-th-border bg-th-base px-3 text-sm font-medium text-th-text placeholder:text-th-muted focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20';
const caption = 'block mb-1 text-xs font-semibold text-th-secondary';
const action =
  'flex items-center justify-center h-10 w-10 rounded-md bg-th-elevated hover:bg-th-hover text-th-text';
const grid = 'grid grid-cols-2 gap-x-3 gap-y-3';

function Section({
  icon,
  title,
  count,
  add,
  scan,
  children,
  className = '',
}: {
  icon: ReactNode;
  title: string;
  count: number;
  add: () => void;
  scan?: () => void;
  children: ReactNode;
  className?: string;
}) {
  const { uiT } = useTranslate();
  return (
    <section
      aria-label={title}
      className={'min-w-0 rounded-lg border border-th-border bg-th-surface p-3 sm:p-4 ' + className}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span className="text-th-accent">{icon}</span>
        <h2 className="mr-auto font-bold text-base text-th-text">
          {title}
          {count > 0 && (
            <span className="ml-1.5 text-sm font-medium text-th-secondary">{count}</span>
          )}
        </h2>
        {scan && (
          <button
            type="button"
            className={action}
            aria-label={uiT('Scan frame', 'फ्रेम स्कैन करें')}
            onClick={scan}
          >
            <ScanLine size={18} />
          </button>
        )}
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 rounded-md text-sm font-semibold bg-[#1ed760] text-black hover:brightness-105"
        >
          <Plus size={16} />
          {uiT('Add', 'जोड़ें')}
        </button>
      </header>
      {children}
    </section>
  );
}
function Product({
  name,
  index,
  remove,
  children,
}: {
  name: string;
  index: number;
  remove: (i: number) => void;
  children: ReactNode;
}) {
  const { uiT } = useTranslate();
  return (
    <div className="border-t border-th-border mt-3 pt-3">
      <div className="flex gap-2 items-start">
        <div className={'flex-1 min-w-0 ' + grid}>{children}</div>
        <button
          type="button"
          onClick={() => remove(index)}
          aria-label={uiT(
            'Remove ' + name + ' ' + (index + 1),
            name + ' ' + (index + 1) + ' हटाएँ'
          )}
          className="mt-5 flex shrink-0 h-10 w-8 sm:w-9 items-center justify-center rounded-md text-th-secondary hover:bg-red-500/10 hover:text-red-500"
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}

function Price({
  value,
  onChange,
  label,
  wide,
}: {
  wide?: boolean;
  value: number;
  onChange: (price: number) => void;
  label: string;
}) {
  const { uiT } = useTranslate();
  return (
    <label className={wide ? 'min-w-0 col-span-2' : 'min-w-0'}>
      <span className={caption}>{uiT('Price', 'मूल्य')} (₹)</span>
      <input
        aria-label={label}
        className={input + ' tabular-nums'}
        type="number"
        inputMode="decimal"
        min="0"
        step="0.01"
        placeholder="0.00"
        value={value || ''}
        onWheel={(e) => e.currentTarget.blur()}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

interface FieldProps {
  options: FormOptions;
  field: CatalogField;
  value: string;
  change: (v: string) => void;
  hint?: string;
  wide?: boolean;
  stock?: InventoryItem[];
  chooseStock?: (item: InventoryItem) => void;
}
function CatalogInput({
  options,
  field,
  value,
  change,
  hint,
  wide,
  stock,
  chooseStock,
}: FieldProps) {
  const id = useId();
  const { uiT } = useTranslate();
  const dirty = useRef(false);
  const [touched, setTouched] = useState(false);
  const choices = options.catalog[field];
  const inventory = new Map(stock?.map((s) => [s.sku, s]));
  const invalid = field === 'lensLayers' && touched && !!value.trim() && !layerCount(value);
  const label = options.label(field);
  return (
    <div className={'min-w-0 relative focus-within:z-30 ' + (wide ? 'col-span-2' : '')}>
      <label className={caption} htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <SmartSuggestInput
          id={id}
          showOnEmpty
          maxSuggestions={24}
          suggestions={choices}
          value={value}
          filterOptions={
            stock?.length
              ? (q, list) => [
                  ...inventory.keys(),
                  ...fuzzyRankSuggestions(
                    q,
                    list.filter((s) => !inventory.has(s))
                  ),
                ]
              : undefined
          }
          optionDisabled={(s) => (inventory.get(s)?.quantity ?? 1) <= 0}
          renderOption={(s) => {
            const item = inventory.get(s);
            if (!item) return;
            return (
              <>
                <span className="truncate">
                  <strong>{s}</strong> · {item.brand} {item.model}
                </span>
                <span className="ml-auto shrink-0 text-xs">
                  {uiT('Stock', 'स्टॉक')} {item.quantity} · ₹{item.sellingPrice}
                </span>
              </>
            );
          }}
          onChange={(next) => {
            dirty.current = true;
            setTouched(false);
            change(next);
          }}
          onSelect={(s) => {
            dirty.current = false;
            const item = inventory.get(s);
            if (item) chooseStock?.(item);
          }}
          onBlur={(e) => {
            if (!dirty.current) return;
            dirty.current = false;
            setTouched(true);
            const raw = e.currentTarget.value;
            const next = cleanOption(field, raw);
            if (field === 'lensLayers' && raw.trim() && !next) return;
            if (next !== raw) change(next);
            void options.remember(field, next);
          }}
          aria-invalid={invalid}
          aria-describedby={invalid ? id + '-error' : undefined}
          maxLength={optionLimit(field)}
          placeholder={hint || uiT('Type or select', 'लिखें या चुनें')}
          className={input + (choices.length ? ' pr-7' : '') + (invalid ? ' border-red-500' : '')}
          optionClassName="disabled:opacity-50"
          dropdownClassName="!w-full !max-w-full"
        />
        {choices.length > 0 && (
          <ChevronDown
            aria-hidden
            size={14}
            className="absolute top-1/2 -translate-y-1/2 right-2 text-th-secondary pointer-events-none"
          />
        )}
      </div>
      {invalid && (
        <p id={id + '-error'} className="mt-1 text-xs text-red-500">
          {uiT('Use a count like 2 or 10L.', '2 या 10L जैसी संख्या भरें।')}
        </p>
      )}
    </div>
  );
}

function Frames({
  formOptions,
  orderFrames,
  updateFrame,
  setOrderFrames,
  removeFrame,
  onScan,
  suggestionsFor,
  suggestions,
  searchInventory,
}: Props) {
  const { uiT } = useTranslate();
  return (
    <Section
      icon={<Glasses size={20} />}
      title={uiT('Frames', 'फ्रेम')}
      count={orderFrames.length}
      scan={onScan}
      add={() =>
        setOrderFrames((prev) => [...prev, { sku: '', brand: '', model: '', color: '', price: 0 }])
      }
    >
      {orderFrames.map((f, i) => (
        <Product key={i} name={uiT('frame', 'फ्रेम')} index={i} remove={removeFrame}>
          <CatalogInput
            wide
            field="frameSku"
            hint={uiT('Search stock or enter SKU', 'स्टॉक खोजें या SKU भरें')}
            options={formOptions}
            value={f.sku}
            change={(value) => {
              updateFrame(i, 'sku', value);
              updateFrame(i, 'quantity', undefined);
              searchInventory(value, 'frame', i);
            }}
            stock={suggestionsFor?.idx === i ? suggestions : undefined}
            chooseStock={(item) => {
              searchInventory('', 'frame', i);
              setOrderFrames((prev) =>
                prev.map((frame, j) =>
                  i !== j
                    ? frame
                    : {
                        ...frame,
                        sku: item.sku,
                        brand: item.brand || '',
                        model: item.model || '',
                        color: item.color || '',
                        price: item.sellingPrice || 0,
                        quantity: item.quantity,
                      }
                )
              );
            }}
          />
          <CatalogInput
            field="frameBrand"
            options={formOptions}
            value={f.brand}
            change={(v) => updateFrame(i, 'brand', v)}
          />
          <CatalogInput
            field="frameModel"
            options={formOptions}
            value={f.model}
            change={(v) => updateFrame(i, 'model', v)}
          />
          <CatalogInput
            field="frameColors"
            options={formOptions}
            value={f.color}
            change={(v) => updateFrame(i, 'color', v)}
          />
          <Price
            label={uiT('Frame price', 'फ्रेम मूल्य')}
            value={f.price}
            onChange={(v) => updateFrame(i, 'price', v)}
          />
        </Product>
      ))}
    </Section>
  );
}

function Features({
  options,
  selected,
  toggle,
}: {
  options: FormOptions;
  selected: string[];
  toggle: (feature: string, addOnly?: boolean) => void;
}) {
  const [draft, setDraft] = useState('');
  const { uiT } = useTranslate();
  const id = useId();
  const choices = options.catalog.lensFeatures;
  function commit(raw: string) {
    const feature = cleanOption('lensFeatures', raw);
    if (feature) {
      toggle(feature, true);
      void options.remember('lensFeatures', feature);
    }
    setDraft('');
  }
  return (
    <div className="col-span-2 relative focus-within:z-30">
      <label htmlFor={id} className={caption}>
        {uiT('Features', 'फीचर')}
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        {[...new Set([...choices.slice(0, 4), ...selected])].map((f) => {
          const on = selected.includes(f);
          return (
            <button
              type="button"
              key={f}
              onClick={() => toggle(f)}
              aria-pressed={on}
              className={
                'inline-flex items-center gap-1 min-h-9 max-w-full rounded-md border px-2.5 text-xs font-medium ' +
                (on
                  ? 'bg-th-accent/10 border-th-accent text-th-accent'
                  : 'bg-th-elevated border-th-border text-th-text hover:bg-th-hover')
              }
            >
              {on && <Check size={13} />}
              <span className="truncate">{uiT(f, CATALOG_OPTION_HINDI[f] ?? f)}</span>
            </button>
          );
        })}
        <SmartSuggestInput
          id={id}
          showOnEmpty
          suggestions={choices.filter((f) => !selected.includes(f))}
          value={draft}
          onChange={setDraft}
          onSelect={commit}
          onSubmitValue={commit}
          onBlur={(e) => commit(e.currentTarget.value)}
          containerClassName="min-w-32 flex-1"
          className={input}
          maxLength={180}
          dropdownClassName="!w-full !max-w-full"
          placeholder={uiT('Add feature', 'फीचर जोड़ें')}
        />
      </div>
    </div>
  );
}

function Lenses({
  formOptions,
  visitType,
  orderLenses,
  removeLens,
  updateLens,
  setOrderLenses,
}: Props) {
  const { uiT } = useTranslate();
  const pair = visitType === 'new';
  const contact = visitType === 'contact_lens';
  return (
    <Section
      icon={<Layers size={20} />}
      title={uiT('Lenses', 'लेंस')}
      count={orderLenses.length}
      className={pair ? 'lg:col-start-2 lg:row-start-1 lg:row-span-2' : ''}
      add={() =>
        setOrderLenses((prev) => [
          ...prev,
          { sku: '', brand: '', eye: 'Both', index: '', coating: '', features: [], price: 0 },
        ])
      }
    >
      {orderLenses.map((l, i) => (
        <Product key={i} name={uiT('lens', 'लेंस')} index={i} remove={removeLens}>
          <CatalogInput
            field="lensSku"
            options={formOptions}
            value={l.sku}
            change={(v) => updateLens(i, 'sku', v)}
          />
          <CatalogInput
            field="lensBrand"
            options={formOptions}
            value={l.brand}
            change={(v) => updateLens(i, 'brand', v)}
          />
          {!pair && (
            <label className="min-w-0">
              <span className={caption}>{uiT('Lens pair', 'लेंस जोड़ी')}</span>
              <select
                aria-label={uiT('Lens pair', 'लेंस जोड़ी')}
                className={input}
                value={l.eye || 'Both'}
                onChange={(e) => updateLens(i, 'eye', e.target.value as Lens['eye'])}
              >
                <option value="Both">{uiT('Both eyes', 'दोनों आँखें')}</option>
                <option value="Right">{uiT('Half pair · Right OD', 'आधा · दायाँ')}</option>
                <option value="Left">{uiT('Half pair · Left OS', 'आधा · बायाँ')}</option>
              </select>
            </label>
          )}
          <CatalogInput
            field="lensDesigns"
            options={formOptions}
            value={l.design || ''}
            change={(v) => updateLens(i, 'design', v)}
          />
          <CatalogInput
            field="lensIndexes"
            options={formOptions}
            value={l.index}
            change={(v) => updateLens(i, 'index', v)}
            hint={uiT('e.g. 1.61', 'जैसे 1.61')}
          />
          {contact ? (
            <label className="min-w-0">
              <span className={caption}>
                {uiT('Contact lens expiry date', 'कॉन्टैक्ट लेंस समाप्ति तिथि')}
              </span>
              <input
                type="date"
                className={input}
                value={l.expiry || ''}
                onChange={(e) => updateLens(i, 'expiry', e.target.value)}
              />
            </label>
          ) : (
            <>
              <CatalogInput
                field="lensCoatings"
                options={formOptions}
                value={l.coating}
                change={(v) => updateLens(i, 'coating', v)}
              />
              {!isHardcoat(l.coating) && (
                <CatalogInput
                  field="lensLayers"
                  options={formOptions}
                  hint={uiT('e.g. 10L', 'जैसे 10L')}
                  value={l.layers || ''}
                  change={(v) => updateLens(i, 'layers', v)}
                />
              )}
            </>
          )}
          <Price
            wide={contact || pair !== isHardcoat(l.coating)}
            label={uiT('Lens price', 'लेंस मूल्य')}
            value={l.price}
            onChange={(v) => updateLens(i, 'price', v)}
          />
          <Features
            options={formOptions}
            selected={l.features}
            toggle={(feature, addOnly) =>
              setOrderLenses((prev) =>
                prev.map((item, j) => {
                  if (i !== j) return item;
                  const match = item.features.find(
                    (f) => f.toLowerCase() === feature.toLowerCase()
                  );
                  if (match && addOnly) return item;
                  return {
                    ...item,
                    features: match
                      ? item.features.filter((f) => f !== match)
                      : [...item.features, feature],
                  };
                })
              )
            }
          />
        </Product>
      ))}
    </Section>
  );
}

function Accessories({
  formOptions,
  orderAccessories,
  setOrderAccessories,
  updateAccessory,
  removeAccessory,
}: Props) {
  const { uiT } = useTranslate();
  return (
    <Section
      icon={<Grid3X3 size={19} />}
      title={uiT('Accessories', 'एक्सेसरीज़')}
      count={orderAccessories.length}
      add={() => setOrderAccessories((prev) => [...prev, { name: '', price: 0 }])}
    >
      {orderAccessories.map((a, i) => (
        <Product key={i} name={uiT('accessory', 'एक्सेसरी')} index={i} remove={removeAccessory}>
          <CatalogInput
            field="accessoryNames"
            options={formOptions}
            value={a.name}
            change={(v) => updateAccessory(i, 'name', v)}
          />
          <Price
            label={uiT('Accessory price', 'एक्सेसरी मूल्य')}
            value={a.price}
            onChange={(v) => updateAccessory(i, 'price', v)}
          />
        </Product>
      ))}
    </Section>
  );
}

export default function OrderItems(props: Props) {
  const { uiT } = useTranslate();
  const { failed, reload } = props.formOptions;
  const frames = !['contact_lens', 'new_lens'].includes(props.visitType);
  const lenses = props.visitType !== 'frame_change';
  return (
    <>
      {failed && (
        <p role="alert" className="text-sm text-th-secondary">
          {uiT(
            'Suggestions unavailable. You can still type details.',
            'सुझाव लोड नहीं हुए। आप विवरण लिख सकते हैं।'
          )}{' '}
          <button type="button" onClick={reload} className="underline">
            {uiT('Retry', 'फिर कोशिश करें')}
          </button>
        </p>
      )}
      <div
        onFocusCapture={({ target }) => {
          if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
          // Tab navigation can put an input under the sticky visit header or checkout bar.
          const { top, bottom } = target.getBoundingClientRect();
          const footer = window.matchMedia('(min-width: 1024px)').matches ? 84 : 146;
          if (top < 154 || bottom > window.innerHeight - footer)
            target.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
        }}
        className={
          'grid gap-3 items-start ' +
          (frames && lenses ? 'lg:grid-cols-2 lg:grid-rows-[auto_1fr]' : '')
        }
      >
        {frames && <Frames {...props} />}
        {lenses && <Lenses {...props} />}
        <Accessories {...props} />
      </div>
    </>
  );
}

export function SuggestionNotice({ saved }: { saved: string }) {
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="fixed pointer-events-none top-2 left-0 right-0 flex justify-center px-4 z-[110]"
    >
      {saved && (
        <span className="flex gap-2 items-center min-w-0 rounded-md border border-th-accent/40 text-th-text bg-th-surface px-4 py-2.5 shadow-lg text-sm font-medium">
          <Check size={16} className="text-th-accent shrink-0" />
          <span className="truncate">{saved}</span>
        </span>
      )}
    </div>,
    document.body
  );
}
