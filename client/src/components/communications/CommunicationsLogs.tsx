import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCheck,
  Check,
  X,
  ChevronRight,
  CircleAlert,
  Clock3,
  Inbox,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import Modal from '../Modal';
import { useTranslate } from '../../context/TranslateContext';
import { communicationsService, type MessageLogEntry } from '../../services/communications.service';
import { eventLabel } from './eventLabel';

const statuses: Record<string, string> = {
  queued: 'In queue',
  submitted_today: 'Submitted today',
  delivered_today: 'Delivered today',
  failed_today: 'Failed today',
  submitted: 'Submitted',
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
  failed: 'Failed',
  skipped: 'Skipped',
  received: 'Received',
  submitting: 'Sending',
  retryable: 'Retry pending',
  submission_unknown: 'Unconfirmed',
};
const shortDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const fullDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'Asia/Kolkata',
});
function formatDate(value: string, full = false) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? (full ? fullDate : shortDate).format(date) : '—';
}
function messageTitle(log: MessageLogEntry) {
  if (log.campaign?.name) return log.campaign.name;
  if (log.outbox?.eventType) return eventLabel(log.outbox.eventType);
  if (log.status === 'received') return 'Incoming message';
  const title = log.templateName?.replace(/^kmj_/i, '').replace(/_/g, ' ');
  return title
    ? title.charAt(0).toUpperCase() + title.slice(1)
    : log.contentPreview || 'WhatsApp message';
}
function Status({ value }: { value: string }) {
  const delivered = ['sent', 'delivered', 'read'].includes(value);
  const warning = ['skipped', 'retryable', 'submission_unknown'].includes(value);
  const failed = value === 'failed';
  const Icon =
    value === 'sent'
      ? Check
      : delivered
        ? CheckCheck
        : warning || failed
          ? CircleAlert
          : value === 'received'
            ? Inbox
            : Clock3;
  const tone = delivered
    ? 'bg-th-accent/10 text-th-accent'
    : warning
      ? 'bg-th-warning/10 text-th-warning'
      : failed
        ? 'bg-red-500/10 text-red-700 dark:text-red-300'
        : 'bg-th-elevated text-th-secondary';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${tone}`}
    >
      <Icon size={14} aria-hidden />
      {value === 'pending'
        ? 'Queued'
        : value === 'processing'
          ? 'Processing'
          : statuses[value] || value.replace(/_/g, ' ')}
    </span>
  );
}

function MessageDetail({ message }: { message: MessageLogEntry }) {
  const [openedAt] = useState(Date.now);
  const { uiT: t } = useTranslate();
  const incoming = message.status === 'received';
  const skipped = message.status === 'skipped';
  const steps = [
    [skipped ? 'Skipped' : incoming ? 'Received' : 'Created', message.createdAt],
    ...(!incoming && !skipped
      ? [
          ['Submitted', message.submittedAt],
          ['Sent', message.sentAt],
          ['Delivered', message.deliveredAt],
          ['Read', message.readAt],
          ['Failed', message.failedAt],
        ]
      : []),
  ];
  return (
    <div className="space-y-5 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-base">
            {message.customer?.id ? (
              <Link
                className="hover:underline"
                to={'/customers/' + encodeURIComponent(message.customer.id)}
              >
                {message.customer.name}
              </Link>
            ) : (
              message.customer?.name || 'Unknown customer'
            )}
          </p>
          <p className="text-th-secondary">
            {message.phoneMasked}
            {message.customer?.customerId && ' · ' + message.customer.customerId}
          </p>
        </div>
        <Status value={message.status} />
      </div>
      <div className="rounded-xl bg-th-elevated p-4">
        <p className="font-semibold">{messageTitle(message)}</p>
        {message.contentPreview && message.contentPreview !== messageTitle(message) && (
          <p className="mt-1 text-th-secondary">{message.contentPreview}</p>
        )}
        {message.templateName && (
          <p className="mt-2 text-th-secondary">
            Template · {message.templateName}{' '}
            {message.languageCode && '(' + message.languageCode + ')'}
          </p>
        )}
        {message.category && (
          <p className="mt-1 capitalize text-th-secondary">{message.category}</p>
        )}
      </div>
      {['pending', 'processing'].includes(message.status) && (
        <div className="space-y-1">
          <p>
            {t('Attempts', 'प्रयास')} · {message.outbox?.attempts ?? 0}
          </p>
          {message.status === 'pending' && message.outbox?.availableAt && (
            <p>
              {new Date(message.outbox.availableAt).getTime() > openedAt
                ? t('Eligible from', 'भेजने का समय') +
                  ' ' +
                  formatDate(message.outbox.availableAt, true) +
                  ' IST'
                : t('Waiting to be processed', 'प्रक्रिया की प्रतीक्षा में')}
            </p>
          )}
        </div>
      )}
      {(message.errorMessageSafe || message.errorCode || skipped) && (
        <div className="rounded-xl border border-th-warning/30 bg-th-warning/5 p-4">
          <p className="font-semibold text-th-warning">
            {skipped ? 'Why this was skipped' : 'Message issue'}
          </p>
          <p className="mt-1">
            {message.errorMessageSafe || 'No further information from the sender.'}
          </p>
          {message.errorCode && (
            <p className="mt-1 text-th-secondary">Code · {message.errorCode}</p>
          )}
        </div>
      )}
      <div>
        <h4 className="mb-2 font-semibold">Activity · IST</h4>
        <ol className="divide-y divide-th-border">
          {steps.map(
            ([label, value]) =>
              value && (
                <li key={label} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex items-center gap-2">
                    <span
                      className={`size-2 rounded-full ${label === 'Failed' || skipped ? 'bg-th-warning' : 'bg-th-accent'}`}
                    />
                    {label}
                  </span>
                  <time className="text-th-secondary tabular-nums" dateTime={value}>
                    {formatDate(value, true)}
                  </time>
                </li>
              )
          )}
        </ol>
      </div>
    </div>
  );
}
type Props = {
  compact?: boolean;
  refresh?: number;
  onAll?: () => void;
  status?: string;
  onFilter?: (value: string) => void;
};
export default function CommunicationsLogs({
  compact = false,
  refresh = 0,
  onAll,
  status = '',
  onFilter,
}: Props) {
  const { uiT: t } = useTranslate();
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [checkedAt, setCheckedAt] = useState(0);
  const [logs, setLogs] = useState<MessageLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [selected, setSelected] = useState('');
  const [detail, setDetail] = useState<MessageLogEntry | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  const sequence = useRef({ version: 0 });
  const detailSequence = useRef(0);
  const filter = Object.prototype.hasOwnProperty.call(statuses, status) ? status : '';
  const queryKey = JSON.stringify([filter, applied, page, compact]);
  const [loadedKey, setLoadedKey] = useState('');
  const load = useCallback(async () => {
    const req = ++sequence.current.version;
    setLoading(true);
    setError(false);
    try {
      const res = await communicationsService.listLogs({
        status: filter || undefined,
        search: applied || undefined,
        page,
        limit: compact ? 5 : 25,
        sort: 'createdAt',
        order: 'desc',
      });
      if (req !== sequence.current.version) return;
      if (!res.success || !res.data) throw new Error();
      const last = Math.max(1, res.pages ?? 1);
      if (page > last) {
        setPage(last);
        return;
      }
      setTotal(res.total ?? res.data.length);
      setPages(last);
      setCheckedAt(Date.now());
      setLogs(res.data);
    } catch {
      if (req === sequence.current.version) setError(true);
    } finally {
      if (req === sequence.current.version) {
        setLoadedKey(queryKey);
        setLoading(false);
      }
    }
  }, [filter, applied, page, compact, queryKey]);
  useEffect(() => {
    const requests = sequence.current;
    const timer = setTimeout(() => void load(), 0);
    return function invalidateRequest() {
      clearTimeout(timer);
      requests.version++;
    };
  }, [load, refresh]);
  useEffect(() => {
    if (search.trim() === applied) return;
    const timer = setTimeout(
      () => {
        setPage(1);
        setApplied(search.trim());
      },
      search ? 280 : 0
    );
    return () => clearTimeout(timer);
  }, [search, applied]);
  function applySearch() {
    const term = search.trim();
    if (page === 1 && term === applied) void load();
    else {
      setPage(1);
      setApplied(term);
    }
  }
  async function openDetail(id: string) {
    const req = ++detailSequence.current;
    setSelected(id);
    setDetail(null);
    setDetailFailed(false);
    try {
      const res = await communicationsService.getLog(id);
      if (req !== detailSequence.current) return;
      if (!res.success || !res.data) throw new Error();
      setDetail(res.data);
    } catch {
      if (req === detailSequence.current) setDetailFailed(true);
    }
  }
  const filtered = !!filter || !!search;
  const busy = loadedKey !== queryKey || loading || search.trim() !== applied;
  return (
    <section className={compact ? 'wa-panel wa-history wa-compact' : 'wa-history'}>
      <div className="wa-history-head">
        <h2 className="text-base font-semibold">
          {compact ? t('Recent messages', 'हाल के संदेश') : t('Message history', 'संदेश का इतिहास')}
          {!compact && !busy && !error && (
            <span className="ml-2 font-medium text-th-secondary">{total}</span>
          )}
        </h2>
        {compact ? (
          <button
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-th-accent"
            onClick={onAll}
          >
            {t('View all', 'सभी देखें')}
            <ArrowRight size={16} />
          </button>
        ) : (
          <button className="btn-secondary btn-sm" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={16} className={loading ? 'motion-safe:animate-spin' : ''} />
            {t('Refresh', 'रीफ़्रेश')}
          </button>
        )}
      </div>
      {!compact && (
        <form
          className="flex flex-wrap items-center gap-2 pb-3"
          onSubmit={(e) => {
            e.preventDefault();
            applySearch();
          }}
        >
          <div className="relative min-w-0 flex-1 basis-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-th-secondary"
              size={17}
            />
            <input
              aria-label={t('Search messages', 'संदेश खोजें')}
              type="search"
              maxLength={100}
              placeholder={t('Name, phone, bill, template', 'नाम, फ़ोन, बिल या टेम्पलेट')}
              className="input-field w-full !pl-10"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label={t('Message status', 'संदेश की स्थिति')}
            className="input-field flex-1 basis-40 md:max-w-56"
            value={filter}
            onChange={(e) => {
              setPage(1);
              onFilter?.(e.target.value);
            }}
          >
            <option value="">{t('All statuses', 'सभी स्थितियाँ')}</option>
            {Object.entries(statuses).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          {filtered && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                setSearch('');
                setApplied('');
                setPage(1);
                onFilter?.('');
              }}
            >
              <X size={15} />
              {t('Clear', 'हटाएँ')}
            </button>
          )}
        </form>
      )}
      <div className="wa-entries" aria-busy={busy}>
        {error && !busy ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 p-5 text-sm"
          >
            <span>{t('Messages could not be loaded.', 'संदेश लोड नहीं हुए।')}</span>
            <button className="btn-secondary btn-sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : busy ? (
          <div role="status" className="p-5 text-sm text-th-secondary">
            Loading messages…
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center text-sm">
            <Inbox size={26} className="text-th-secondary" />
            <p className="font-semibold">{filtered ? 'No matching messages' : 'No messages yet'}</p>
            <p className="max-w-xs text-th-secondary">
              {filtered
                ? 'Try a different name, phone number or status.'
                : 'Customer updates and any skipped messages will appear here.'}
            </p>
          </div>
        ) : (
          logs.map((log) => (
            <button
              key={log.id}
              type="button"
              onClick={() => void openDetail(log.id)}
              className="wa-entry"
            >
              <span className="wa-person">
                <strong>
                  {log.customer?.name || log.phoneMasked || t('Unknown customer', 'अज्ञात ग्राहक')}
                </strong>
                {log.customer?.name && log.phoneMasked && !compact && (
                  <span className="block text-th-secondary text-[13px]">{log.phoneMasked}</span>
                )}
              </span>
              <span className="wa-subject">
                <span className="block">{messageTitle(log)}</span>
                {log.errorMessageSafe && !compact && (
                  <span className="block text-[13px] text-th-warning line-clamp-2">
                    {log.errorMessageSafe}
                  </span>
                )}
                {log.status === 'pending' &&
                  log.outbox?.availableAt &&
                  new Date(log.outbox.availableAt).getTime() > checkedAt && (
                    <span className="block text-[13px]">
                      {t('Eligible from', 'भेजने का समय')} {formatDate(log.outbox.availableAt)}
                    </span>
                  )}
              </span>
              <span className="wa-state">
                <Status value={log.status} />
                <time dateTime={log.createdAt} className="text-xs tabular-nums text-th-secondary">
                  {formatDate(log.createdAt)}
                </time>
              </span>
              <ChevronRight className="wa-arrow text-th-secondary" size={16} />
            </button>
          ))
        )}
      </div>
      {!compact && !busy && !error && (pages > 1 || page > 1) && (
        <nav
          className="flex flex-wrap items-center justify-between gap-1 border-t border-th-border p-3 text-sm"
          aria-label="Message pages"
        >
          <button
            className="btn-ghost btn-sm"
            disabled={loading || page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span>
            {page} / {pages}
          </span>
          <button
            className="btn-ghost btn-sm"
            disabled={loading || page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
      <Modal
        open={!!selected}
        title={t('Message details', 'संदेश विवरण')}
        onClose={() => {
          detailSequence.current++;
          setSelected('');
        }}
        size="md"
      >
        {detail ? (
          <MessageDetail message={detail} />
        ) : detailFailed ? (
          <div className="space-y-3">
            <p role="alert">Could not load this message.</p>
            <button className="btn-secondary btn-sm" onClick={() => void openDetail(selected)}>
              Try again
            </button>
          </div>
        ) : (
          <p role="status">Loading details…</p>
        )}
      </Modal>
    </section>
  );
}
