import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { communicationsService } from '../../services/communications.service';
import {
  capacity,
  parseMoney,
  remaining,
  snapshot,
  type BillingUsage,
  type Snapshot,
} from '../../utils/whatsappBilling';

const hub = 'https://business.facebook.com/billing_hub/accounts/';
const count = new Intl.NumberFormat('en-IN');
const timestamp = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }) + ' IST';

function readSnapshot(key: string): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function Estimate({ usage, storageKey }: { usage: BillingUsage; storageKey: string }) {
  const [saved, setSaved] = useState(() => readSnapshot(storageKey));
  const [input, setInput] = useState('');
  const [custom, setCustom] = useState('');
  const [category, setCategory] = useState<'utility' | 'marketing' | 'custom'>('utility');
  const [storageError, setStorageError] = useState(false);
  const estimate = saved ? remaining(usage, saved) : null;
  const entered = parseMoney(input);
  const amount = input ? entered : estimate;
  const rate =
    category === 'custom'
      ? { paid: 1, costMicros: parseMoney(custom, 6) ?? 0 }
      : usage.india[category];
  const messages = capacity(amount, rate);
  const money = (micros: number) =>
    (micros / 1_000_000).toLocaleString('en-IN', {
      style: 'currency',
      currency: usage.currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    });
  function remember(next: Snapshot | null) {
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setStorageError(false);
      setSaved(next);
      setInput('');
    } catch {
      setStorageError(true);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <h3 className="font-semibold">Message calculator</h3>
            <p className="mt-1 text-sm text-th-secondary">
              Enter a budget for this branch. Meta funds are shared across branches.
            </p>
          </div>
          <label className="block space-y-1 text-sm">
            <span>Branch budget ({usage.currency})</span>
            <input
              className="input-field w-full"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Enter an amount"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-invalid={!!input && entered === null}
            />
            {input && entered === null && (
              <span role="alert" className="block text-sm text-red-700 dark:text-red-300">
                Enter a positive amount or zero with up to two decimal places.
              </span>
            )}
          </label>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={entered === null}
                onClick={() => entered !== null && remember(snapshot(usage, entered))}
              >
                {saved ? 'Update budget' : 'Save branch budget'}
              </button>
              {saved && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => remember(null)}
                >
                  Clear saved budget
                </button>
              )}
            </div>
            {storageError && (
              <p role="alert" className="text-sm">
                Could not update browser storage. You can still calculate a budget.
              </p>
            )}
            {saved && estimate === null && (
              <p role="alert" className="text-sm">
                This estimate has expired or the rates changed. Enter your branch budget again.
              </p>
            )}
            {saved && estimate !== null && (
              <p className="text-xs text-th-secondary">
                Saved {money(saved.balanceMicros)} on {timestamp(saved.asOf)}. Refresh to subtract
                estimated branch costs. Update within 29 days.
              </p>
            )}
          </div>
          <label className="block space-y-1 text-sm">
            <span>Message type</span>
            <select
              className="input-field w-full"
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
            >
              <option value="utility">India · Utility</option>
              <option value="marketing">India · Marketing</option>
              <option value="custom">Enter a rate</option>
            </select>
          </label>
          {category === 'utility' && (
            <p className="text-xs text-th-secondary">
              Use Utility for order confirmations and payment updates.
            </p>
          )}
          {category === 'custom' && (
            <label className="block space-y-1 text-sm">
              <span>Custom rate ({usage.currency})</span>
              <input
                className="input-field w-full"
                inputMode="decimal"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
              {custom && !rate.costMicros && (
                <span role="alert" className="block text-sm text-red-700 dark:text-red-300">
                  Enter a rate above zero with up to six decimal places.
                </span>
              )}
            </label>
          )}
        </div>
        <div className="min-w-0 space-y-4 rounded-lg bg-th-elevated p-5">
          <div aria-live="polite">
            <p className="text-sm text-th-secondary">
              {input ? 'Amount entered' : 'Estimated branch budget remaining'}
            </p>
            <p className="break-words text-xl font-semibold tabular-nums">
              {amount === null ? '—' : money(amount)}
            </p>
            <p className="mt-4 text-sm text-th-secondary">Estimated paid messages</p>
            <p className="break-words text-4xl font-bold tabular-nums text-th-accent">
              {messages === null ? '—' : count.format(messages)}
            </p>
            <p className="mt-2 text-sm">
              {rate.paid > 0 && rate.costMicros > 0
                ? money(rate.costMicros / rate.paid) +
                  ' each' +
                  (category === 'custom' ? '' : ' at the shared Meta account’s average paid rate')
                : category === 'custom'
                  ? 'Enter a price to calculate capacity.'
                  : 'No recent paid India messages in this category. Choose “Enter a rate” to estimate.'}
            </p>
          </div>
          <p className="border-t border-th-border pt-3 text-xs leading-relaxed text-th-secondary">
            Estimates exclude any extra taxes and pending charges. Meta reports can lag. Rates vary
            by destination and category. Check available funds in Billing Hub before a large send.
          </p>
        </div>
      </div>
      <div className="border-t border-th-border pt-4">
        <h3 className="font-semibold">Branch activity · Last 30 days</h3>
        <p className="mt-1 text-sm text-th-secondary">Checked {timestamp(usage.asOf)}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-th-elevated p-4">
          <div>
            <dt className="text-sm text-th-secondary">Estimated cost</dt>
            <dd className="text-xl font-semibold tabular-nums">
              {usage.volume && !usage.priced ? '—' : money(usage.costMicros)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-th-secondary">Delivered</dt>
            <dd className="text-xl font-semibold tabular-nums">{count.format(usage.volume)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-th-secondary">
          Estimate covers {count.format(usage.priced)} of {count.format(usage.volume)} deliveries.
          It applies average paid rates to Indian utility and marketing messages, including any free
          deliveries. Other destinations, categories and missing rates are excluded. See Meta
          Billing Hub for actual charges.
        </p>
      </div>
    </div>
  );
}

export default function CommunicationsBilling({
  owner,
  branchId,
  refresh,
}: {
  owner: string;
  branchId: string;
  refresh: number;
}) {
  const [usage, setUsage] = useState<BillingUsage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setError('');
      try {
        const res = await communicationsService.getBillingUsage();
        if (!active) return;
        if (res.success && res.data?.branchId === branchId) setUsage(res.data);
        else setError(res.message || 'Could not load Meta pricing.');
      } catch {
        if (active) setError('Could not load Meta pricing. Try Refresh.');
      } finally {
        if (active) setBusy(false);
      }
    }
    const timer = setTimeout(() => void load(), 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [branchId, refresh]);
  const key = usage
    ? `kmj:wa-balance:${owner}:${usage.branchId}:${usage.accountKey}:${usage.currency}`
    : '';
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-th-border pb-5">
        <div className="max-w-xl">
          <h2 className="text-lg font-semibold">WhatsApp billing</h2>
          <p className="mt-1 text-sm text-th-secondary">
            For your exact balance and payments, open Meta and select the messaging account. For
            prepaid accounts, choose Add funds.
          </p>
        </div>
        <a className="btn btn-primary !gap-2" target="_blank" rel="noopener noreferrer" href={hub}>
          Meta Billing Hub <ExternalLink size={16} aria-hidden="true" />
        </a>
      </div>
      {busy && (
        <p role="status" className="text-sm">
          Checking Meta usage…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error} {usage && 'Showing the last successful report.'}
        </p>
      )}
      {usage && <Estimate key={key} usage={usage} storageKey={key} />}
    </div>
  );
}
