import CollectionDateField from '../CollectionDateField';
import BillSummary from './BillSummary';
import type { CartLine } from '../../utils/visitCart';
import { visitCurrency as cash, type VisitPricing } from '../../utils/visit';
import { motion } from 'framer-motion';
import { Percent, CreditCard, Truck, MapPin, CalendarDays, CalendarClock } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';
import { toDateKey, formatShopDate } from '../../utils/date';
import SplitPaymentInput from '../SplitPaymentInput';
import { CANONICAL_PAYMENT_MODES } from '../../constants/paymentModes';
import { primaryRow, splitTotal, type SplitRow } from '../../utils/splitAllocation';

/** Hindi display labels, kept beside the modes so the tiles read as before. */
const MODE_LABELS: Record<string, string> = {
  Cash: 'नकद',
  Card: 'कार्ड',
  'Bank Transfer': 'बैंक',
  Insurance: 'बीमा',
};

const getDateFromOffset = (daysOffset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + daysOffset);
  return toDateKey(date);
};

interface Props {
  discountType: 'percent' | 'amount';
  setDiscountType: (t: 'percent' | 'amount') => void;
  discountPercent: number;
  setDiscountPercent: (v: number) => void;
  discountAmount: number;
  setDiscountAmount: (v: number) => void;
  pricing: VisitPricing;
  visitDate?: string;
  direct?: boolean;
  setVisitDate?: (day: string) => void;
  billItems: CartLine[];
  /**
   * The tender rows, 1 or 2. Row 1 is the legacy `amount`/`mode` pair and a
   * second non-zero row makes it a split. Controlled — the panel holds no
   * payment state of its own.
   *
   * Optional so the panel stays source-compatible with the unfired duplicate
   * screen under `pages/CustomerNewVisit/`, which still passes only the legacy
   * single-mode props. That copy is dead (never bundled) and is deliberately not
   * being kept in sync, so the shared component has to keep answering to both.
   */
  splits?: SplitRow[];
  setSplits?: (rows: SplitRow[]) => void;
  /** Legacy single-mode amount. Used only when `splits` is not supplied. */
  advancePaid?: number;
  setAdvancePaid?: (v: number) => void;
  /** Legacy single-mode mode. Used only when `splits` is not supplied. */
  paymentMode?: string;
  setPaymentMode?: (v: string) => void;
  deliveryAddress: string;
  setDeliveryAddress: (v: string) => void;
  deliveryDate: string;
  setDeliveryDate: (v: string) => void;
  hideDelivery?: boolean;
}

export default function PaymentPanel({
  discountType,
  setDiscountType,
  discountPercent,
  setDiscountPercent,
  discountAmount,
  setDiscountAmount,
  pricing,
  billItems,
  visitDate,
  direct,
  setVisitDate,
  splits,
  setSplits,
  advancePaid: legacyAdvancePaid,
  setAdvancePaid,
  paymentMode: legacyPaymentMode,
  setPaymentMode,
  deliveryAddress,
  setDeliveryAddress,
  deliveryDate,
  setDeliveryDate,
  hideDelivery = false,
}: Props) {
  const { uiT } = useTranslate();

  const rows: SplitRow[] = splits ?? [
    { mode: legacyPaymentMode ?? 'Cash', amount: legacyAdvancePaid ?? 0 },
  ];

  const visitMax = discountType === 'percent' ? 100 : Math.max(pricing.base, 0);
  const visitError = !pricing.invalidItems && (pricing.invalidVisit || pricing.base < 0);

  /**
   * Route an edit back to whichever shape the caller supplied. A caller that
   * passed both gets both kept in step, so a half-migrated screen cannot drift.
   */
  function updateRows(next: SplitRow[]) {
    if (setSplits) setSplits(next);
    setAdvancePaid?.(splitTotal(next));
    setPaymentMode?.(primaryRow(next).mode);
  }

  const PAYMENT_METHODS = CANONICAL_PAYMENT_MODES;

  const DATE_SHORTCUTS = [
    { label: uiT('Today', 'आज'), days: 0 },
    { label: uiT('Tmrw', 'कल'), days: 1 },
    { label: uiT('2 Days', '2 दिन'), days: 2 },
    { label: uiT('3 Days', '3 दिन'), days: 3 },
    { label: uiT('1 Week', '1 सप्ताह'), days: 7 },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="grid grid-cols-1 xl:grid-cols-3 gap-3 items-start"
    >
      {/* Left Column: Forms */}
      <div className="xl:col-span-2 space-y-3">
        {/* Discount & Payment Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Discount Panel */}
          <div className="bg-th-surface rounded-lg border border-th-border p-3 sm:p-4 h-full">
            {direct && visitDate !== undefined && setVisitDate && (
              <div className="pb-3 mb-3 border-b border-th-border">
                <CollectionDateField value={visitDate} onChange={setVisitDate} collecting={false} />
              </div>
            )}
            <div className="flex items-center gap-2 mb-3">
              <div className="text-th-accent">
                <Percent size={18} />
              </div>
              <div>
                <h2 className="text-base font-bold text-th-text">
                  {direct ? uiT('Bill discount', 'बिल छूट') : uiT('Visit discount', 'विज़िट छूट')}
                </h2>
                <p className="text-xs text-th-secondary">
                  {pricing.invalidItems || pricing.base < 0
                    ? uiT('Check item discounts', 'आइटम छूट जाँचें')
                    : uiT('Applied to ', 'लागू राशि ') + cash(pricing.base)}
                </p>
              </div>
            </div>

            <div className="flex bg-th-elevated rounded-md p-1 mb-4">
              <button
                type="button"
                aria-pressed={discountType === 'percent'}
                onClick={() => setDiscountType('percent')}
                className={`flex min-h-9 flex-1 items-center justify-center py-2 text-xs font-bold rounded-md transition-all ${discountType === 'percent' ? 'bg-[#1ed760] text-black' : 'text-th-secondary hover:text-th-text'}`}
              >
                {uiT('Percentage (%)', 'प्रतिशत (%)')}
              </button>
              <button
                type="button"
                aria-pressed={discountType === 'amount'}
                onClick={() => setDiscountType('amount')}
                className={`flex min-h-9 flex-1 items-center justify-center py-2 text-xs font-bold rounded-md transition-all ${discountType === 'amount' ? 'bg-[#1ed760] text-black' : 'text-th-secondary hover:text-th-text'}`}
              >
                {uiT('Flat Amount (₹)', 'निश्चित राशि (₹)')}
              </button>
            </div>

            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-th-secondary font-bold">
                {discountType === 'percent' ? '%' : '₹'}
              </span>
              <input
                type="number"
                min="0"
                max={visitMax}
                step="0.01"
                inputMode="decimal"
                aria-label={
                  direct ? uiT('Bill discount', 'बिल छूट') : uiT('Visit discount', 'विज़िट छूट')
                }
                aria-invalid={visitError}
                aria-describedby={visitError ? 'visit-discount-error' : undefined}
                onFocus={(e) => e.currentTarget.select()}
                placeholder={
                  discountType === 'percent'
                    ? uiT('Enter %', '% दर्ज करें')
                    : uiT('Enter amount', 'राशि दर्ज करें')
                }
                value={discountType === 'percent' ? discountPercent || '' : discountAmount || ''}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (discountType === 'percent') setDiscountPercent(val);
                  else setDiscountAmount(val);
                }}
                onWheel={(e) => (e.target as HTMLElement).blur()}
                className="w-full aria-[invalid=true]:border-red-500 pl-9 pr-4 py-2.5 bg-th-elevated text-th-text rounded-md text-sm font-medium placeholder-th-secondary border border-th-border focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20 transition-all"
              />
            </div>
            {visitError && (
              <p
                id="visit-discount-error"
                role="alert"
                className="text-xs text-red-700 dark:text-red-400 mt-2"
              >
                {pricing.base < 0
                  ? uiT(
                      'Item and scheme discounts exceed the subtotal.',
                      'आइटम और योजना की छूट कुल राशि से अधिक है।'
                    )
                  : uiT('Use a discount from 0 to ', '0 से यहाँ तक छूट दें ') +
                    (discountType === 'percent' ? '100%' : cash(visitMax))}
              </p>
            )}
          </div>

          {/* Payment Panel */}
          <div className="bg-th-surface rounded-lg border border-th-border p-3 sm:p-4 h-full">
            <div className="flex items-center gap-2 mb-3">
              <div className="text-th-accent">
                <CreditCard size={18} className="text-th-accent" />
              </div>
              <div>
                <h2 className="text-base font-bold text-th-text">{uiT('Payment', 'भुगतान')}</h2>
                <p className="text-xs text-th-secondary">
                  {direct
                    ? uiT('Enter the amount received', 'प्राप्त राशि भरें')
                    : visitDate
                      ? uiT('Collection date · ', 'संग्रह की तारीख · ') + formatShopDate(visitDate)
                      : uiT('Mode & advance collected', 'मोड और अग्रिम एकत्र')}
                </p>
              </div>
            </div>

            <SplitPaymentInput
              rows={rows}
              onChange={updateRows}
              collectable={pricing.invalid ? 0 : pricing.total}
              modes={PAYMENT_METHODS}
              modeLabels={MODE_LABELS}
              variant="tiles"
              showMaxButton={!pricing.invalid}
              amountPlaceholder={
                direct
                  ? uiT('Amount paid', 'भुगतान राशि')
                  : uiT('Advance Collected', 'अग्रिम एकत्र')
              }
            />
          </div>
        </div>

        {/* Delivery Panel */}
        {!hideDelivery && (
          <div className="bg-th-surface rounded-lg border border-th-border p-3 sm:p-4">
            <div className="flex items-center gap-2 mb-3">
              <div className="text-th-accent">
                <Truck size={18} className="text-th-accent" />
              </div>
              <div>
                <h2 className="text-base font-bold text-th-text">
                  {uiT('Delivery Setup', 'डिलीवरी सेटअप')}
                </h2>
                <p className="text-xs text-th-secondary">
                  {uiT(
                    'Schedule when the order will be ready',
                    'शेड्यूल करें कि ऑर्डर कब तैयार होगा'
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:p-4">
              {/* Delivery Date & Shortcuts */}
              <div className="space-y-3">
                <div className="relative">
                  <CalendarDays
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-th-secondary pointer-events-none"
                  />
                  <input
                    type="date"
                    id="visit-delivery-date"
                    aria-label={uiT('Delivery date', 'डिलीवरी की तारीख')}
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-th-elevated text-th-text rounded-md text-sm font-medium border border-th-border focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20 transition-all cursor-pointer"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {DATE_SHORTCUTS.map((shortcut) => {
                    const targetDate = getDateFromOffset(shortcut.days);
                    const isActive = deliveryDate === targetDate;
                    return (
                      <button
                        key={shortcut.label}
                        onClick={() => setDeliveryDate(targetDate)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[15px] font-bold transition-all ${
                          isActive
                            ? 'bg-[#1ed760] text-black'
                            : 'bg-th-elevated text-th-secondary hover:bg-th-card'
                        }`}
                      >
                        <CalendarClock size={12} />
                        {shortcut.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Delivery Address */}
              <div className="relative">
                <MapPin
                  size={16}
                  className="absolute left-3.5 top-3.5 text-th-secondary pointer-events-none"
                />
                <textarea
                  placeholder={uiT(
                    'Delivery / Shipping Address (Optional)',
                    'डिलीवरी / शिपिंग पता (वैकल्पिक)'
                  )}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="w-full h-full min-h-[90px] pl-10 pr-4 py-2.5 bg-th-elevated text-th-text rounded-md text-sm font-medium placeholder-th-secondary border border-th-border focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20 transition-all resize-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <BillSummary items={billItems} pricing={pricing} payments={rows} />
    </motion.div>
  );
}
