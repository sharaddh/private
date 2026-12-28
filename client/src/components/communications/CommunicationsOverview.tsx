import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCheck,
  ChevronDown,
  Clock3,
  History,
  MessageCircle,
  Send,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';
import { useToast } from '../../context/ToastContext';
import {
  communicationsService,
  type BillingSetting,
  type WhatsAppStatusPayload,
} from '../../services/communications.service';
import CommunicationsConsent from './CommunicationsConsent';
import CommunicationsLogs from './CommunicationsLogs';

type Props = {
  data: WhatsAppStatusPayload;
  refresh: number;
  locked: boolean;
  setSaving: (saving: boolean) => void;
  reload: () => Promise<void>;
  onMessages: (status?: string) => void;
  onAutomation: () => void;
};

const configFields: Record<string, string> = {
  META_ACCESS_TOKEN: 'Meta access token',
  META_PHONE_NUMBER_ID: 'Phone number ID',
  META_WABA_ID: 'WhatsApp business account ID',
  META_APP_SECRET: 'App secret',
  META_WEBHOOK_VERIFY_TOKEN: 'Webhook verification token',
};

function Sender({ data }: { data: WhatsAppStatusPayload }) {
  const { uiT: t } = useTranslate();
  const { health, providerConfigured, config } = data;
  const live = data.provider === 'meta';
  const connected = live && providerConfigured && health?.status === 'CONNECTED';
  const label = !live
    ? t('Test mode', 'टेस्ट मोड')
    : !providerConfigured
      ? t('Setup needed', 'सेटअप अधूरा है')
      : connected
        ? t('Connected', 'कनेक्टेड')
        : health?.status === 'DISCONNECTED'
          ? t('Disconnected', 'डिस्कनेक्टेड')
          : t('Check connection', 'कनेक्शन जाँचें');
  const quality: Record<string, string> = {
    GREEN: t('High', 'अच्छी'),
    YELLOW: t('Medium', 'मध्यम'),
    RED: t('Low', 'कम'),
  };
  const warning = !live
    ? t(
        'Test mode is on. Customers will not receive messages.',
        'टेस्ट मोड में ग्राहकों को संदेश नहीं मिलेंगे।'
      )
    : !providerConfigured
      ? t('Complete Meta setup in the server settings.', 'सर्वर सेटिंग में Meta सेटअप पूरा करें।') +
        ' ' +
        (config?.missing || []).map((k) => configFields[k] || k).join(', ')
      : !connected
        ? t(
            'Could not confirm the sender connection. Refresh or check WhatsApp Manager.',
            'कनेक्शन की पुष्टि नहीं हुई। रीफ़्रेश करें या WhatsApp Manager जाँचें।'
          )
        : data.config?.sendEnabled === false
          ? t('Sending is disabled on the server.', 'सर्वर पर संदेश भेजना बंद है।')
          : null;
  return (
    <section className="wa-panel px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-th-accent/10 text-th-accent">
            <MessageCircle size={24} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold">
              {health?.verifiedName || t('WhatsApp Business', 'WhatsApp बिज़नेस')}
            </h2>
            <p className="text-sm text-th-secondary">
              {health?.displayPhoneNumber ||
                (live ? 'Meta Cloud API' : t('Test sender', 'टेस्ट नंबर'))}
            </p>
          </div>
        </div>
        {health?.qualityRating && quality[health.qualityRating] && (
          <span className="text-sm text-th-secondary">
            {t('Number quality', 'नंबर की गुणवत्ता')}{' '}
            <strong className="font-semibold text-th-text">{quality[health.qualityRating]}</strong>
          </span>
        )}
        <span
          className={`inline-flex shrink-0 items-center gap-2 rounded-badge px-3 py-1 text-sm font-medium ${connected ? 'bg-th-accent/10 text-th-accent' : 'bg-th-warning/10 text-th-warning'}`}
        >
          <span className="size-2 rounded-full bg-current" />
          {label}
        </span>
      </div>
      {warning && <p className="mt-3 text-sm text-th-warning">{warning}</p>}
    </section>
  );
}

function Setting({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 py-3.5">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-0.5 block text-sm text-th-secondary">{description}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        disabled={disabled}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export default function CommunicationsOverview({
  data,
  refresh,
  locked,
  setSaving,
  reload,
  onMessages,
  onAutomation,
}: Props) {
  const { uiT: t } = useTranslate();
  const toast = useToast();
  const [days, setDays] = useState<string | null>(null);
  const { settings, worker, queue, today } = data;
  const paused = !!settings?.killSwitch;
  const enabled = !!settings?.sendEnabled;
  const campaigns = !!settings?.campaignSendEnabled;
  const currentDays = settings?.retentionDays ?? 180;
  const retention = days ?? String(currentDays);
  const validDays =
    Number.isInteger(Number(retention)) && Number(retention) >= 30 && Number(retention) <= 3650;
  const hour = (value?: number) =>
    value === undefined ? '—' : String(value).padStart(2, '0') + ':00';
  const otherHours = worker?.windowEnabled
    ? `${hour(worker.windowStart)}–${hour(worker.windowEnd)} ${worker.windowTimezone === 'Asia/Kolkata' ? 'IST' : worker.windowTimezone || ''}`
    : worker
      ? '24/7'
      : '—';
  const metrics = [
    {
      title: t('Submitted today', 'आज भेजे गए'),
      value: today?.submitted,
      icon: Send,
      color: 'text-th-secondary',
    },
    {
      title: t('Delivered today', 'आज पहुँचे'),
      value: today?.delivered,
      icon: CheckCheck,
      color: 'text-th-accent',
    },
    {
      title: t('Failed today', 'आज विफल'),
      value: today?.failed,
      icon: AlertCircle,
      color: today?.failed ? 'text-[var(--wa-error)]' : 'text-th-secondary',
    },
    {
      title: t('In queue', 'कतार में'),
      value: queue?.pending,
      icon: Clock3,
      color: queue?.pending ? 'text-th-warning' : 'text-th-secondary',
    },
  ];
  async function save(patch: Partial<BillingSetting>, confirmText?: string) {
    if (locked || (confirmText && !window.confirm(confirmText))) return;
    setSaving(true);
    try {
      const res = await communicationsService.patchSettings(patch);
      if (!res.success)
        throw new Error(res.message || t('Could not save changes', 'बदलाव सेव नहीं हुए'));
      if (patch.retentionDays !== undefined) setDays(null);
      toast.success(t('WhatsApp settings saved', 'WhatsApp सेटिंग सेव हुई'));
      await reload();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t('Could not save changes', 'बदलाव सेव नहीं हुए')
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Sender data={data} />
      <dl className="wa-panel grid grid-cols-2 overflow-hidden md:grid-cols-4">
        {metrics.map(({ title, value, icon: Icon, color }, index) => (
          <div
            key={title}
            className={`flex flex-col gap-1 border-th-border p-4 sm:px-5 ${index > 1 ? 'border-t md:border-t-0' : ''} ${index % 2 ? 'border-l' : index ? 'md:border-l' : ''}`}
          >
            <dt className="flex items-center gap-2 text-sm text-th-secondary">
              <Icon className={`shrink-0 ${color}`} size={17} aria-hidden />
              {title}
            </dt>
            <dd className="text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">
              {value?.toLocaleString('en-IN') ?? '—'}
            </dd>
          </div>
        ))}
      </dl>
      {(paused || !!queue?.failed || (!enabled && data.provider === 'meta' && !!settings)) && (
        <div className="wa-panel flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <AlertCircle size={19} className="text-th-warning" />
          <div className="min-w-40 flex-1">
            {!paused && !enabled && (
              <p className="font-semibold">
                {t(
                  'Order and payment messages are off for all branches.',
                  'सभी शाखाओं में ऑर्डर और भुगतान संदेश बंद हैं।'
                )}
              </p>
            )}
            {paused && (
              <p className="font-semibold">
                {t(
                  'All branches are paused. Unpause, then turn on the message types you want.',
                  'सभी शाखाओं में संदेश बंद हैं। रोक हटाकर संदेश चालू करें।'
                )}
              </p>
            )}
            {!!queue?.failed && (
              <p>
                {t('Failed queue items', 'कतार में विफल संदेश')} · {queue.failed}{' '}
                {queue.lastError?.lastError && (
                  <span className="block text-th-secondary">{queue.lastError.lastError}</span>
                )}
              </p>
            )}
          </div>
          {!!queue?.failed && (
            <button className="btn-secondary btn-sm" onClick={() => onMessages('failed')}>
              {t('Review failures', 'विफल संदेश देखें')}
            </button>
          )}
        </div>
      )}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
        <CommunicationsLogs compact refresh={refresh} onAll={() => onMessages()} />
        <div className="min-w-0 space-y-4">
          <section className="wa-panel px-4 pt-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <SlidersHorizontal size={18} aria-hidden />
                {t('Sending controls', 'संदेश सेटिंग')}
              </h2>
              <span className="text-sm text-th-secondary">{t('All branches', 'सभी शाखाएँ')}</span>
            </div>
            <div className="mt-1 divide-y divide-th-border">
              <Setting
                label={t('Orders and payments', 'ऑर्डर और भुगतान')}
                description={t(
                  'Mark an order as Ordered to trigger its confirmation. Choose updates in Automation.',
                  'ऑर्डर को Ordered करने पर पुष्टि भेजी जाती है। अपडेट ऑटोमेशन में चुनें।'
                )}
                checked={enabled}
                disabled={locked || paused || (!enabled && data.config?.sendEnabled === false)}
                onChange={(value) =>
                  void save(
                    value
                      ? { sendEnabled: true }
                      : { sendEnabled: false, campaignSendEnabled: false },
                    value
                      ? t(
                          'Enable order and payment updates for all branches?',
                          'सभी शाखाओं के अपडेट चालू करें?'
                        )
                      : t(
                          'Turn off updates and announcements for all branches?',
                          'सभी शाखाओं के अपडेट और घोषणाएँ बंद करें?'
                        )
                  )
                }
              />
              <Setting
                label={t('Announcements', 'घोषणाएँ')}
                description={
                  data.config?.campaignSendEnabled === false
                    ? t('Disabled on the server.', 'सर्वर पर बंद है।')
                    : !enabled
                      ? t('Turn on orders and payments first.', 'पहले ऑर्डर और भुगतान चालू करें।')
                      : t(
                          'Requires marketing permission and an approved template.',
                          'प्रचार की अनुमति और स्वीकृत टेम्पलेट ज़रूरी हैं।'
                        )
                }
                checked={campaigns}
                disabled={
                  locked ||
                  paused ||
                  !enabled ||
                  (!campaigns && data.config?.campaignSendEnabled === false)
                }
                onChange={(value) =>
                  void save(
                    { campaignSendEnabled: value },
                    value
                      ? t(
                          'Enable announcements for all branches?',
                          'सभी शाखाओं में घोषणाएँ चालू करें?'
                        )
                      : undefined
                  )
                }
              />
              <Setting
                label={t('Pause all messages', 'सभी संदेश रोकें')}
                description={t(
                  'After unpausing, switch each type back on.',
                  'रोक हटाने के बाद हर प्रकार फिर चालू करें।'
                )}
                checked={paused}
                disabled={locked}
                onChange={(value) =>
                  void save(
                    value
                      ? { killSwitch: true, sendEnabled: false, campaignSendEnabled: false }
                      : { killSwitch: false },
                    value
                      ? t(
                          'Stop all outgoing WhatsApp messages across every branch?',
                          'सभी शाखाओं के WhatsApp संदेश रोकें?'
                        )
                      : undefined
                  )
                }
              />
            </div>
          </section>
          <section className="wa-panel p-4 sm:px-5">
            <h2 className="flex items-center gap-2 font-semibold">
              <Clock3 size={18} aria-hidden />
              {t('Sending hours', 'संदेश का समय')}
            </h2>
            <dl className="my-3 space-y-2 text-sm">
              <div className="flex flex-wrap justify-between gap-1">
                <dt className="text-th-secondary">{t('Order confirmations', 'ऑर्डर की पुष्टि')}</dt>
                <dd className="font-semibold">
                  {worker?.confirmationsAlwaysOn ? '24/7' : otherHours}
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-1">
                <dt className="text-th-secondary">{t('Other updates', 'अन्य अपडेट')}</dt>
                <dd className="font-semibold">{otherHours}</dd>
              </div>
            </dl>
            {worker?.windowEnabled && !worker.windowOpen && (
              <p className="text-sm text-th-warning">
                {t(
                  'Other updates wait until the next window.',
                  'अन्य अपडेट अगले समय पर भेजे जाएँगे।'
                )}
              </p>
            )}
            <button
              className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-th-accent"
              onClick={onAutomation}
            >
              {t('Manage automation', 'ऑटोमेशन सेटिंग')} <ArrowRight size={16} />
            </button>
          </section>
        </div>
      </div>
      <div className="wa-panel divide-y divide-th-border px-4 sm:px-5">
        <details className="group">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 text-sm font-semibold">
            <UserRound size={18} />
            {t('Customer preferences and opt-outs', 'ग्राहक की पसंद और संदेश रोकें')}
            <ChevronDown className="ml-auto group-open:rotate-180" size={17} />
          </summary>
          <div className="pb-5">
            <CommunicationsConsent />
          </div>
        </details>
        <details className="group">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 text-sm font-semibold">
            <History size={18} />
            {t('Message history', 'संदेश का इतिहास')} · {currentDays} {t('days', 'दिन')}
            <ChevronDown className="ml-auto group-open:rotate-180" size={17} />
          </summary>
          <form
            className="flex flex-wrap items-end gap-3 pb-5 text-sm"
            onSubmit={(event) => {
              event.preventDefault();
              if (validDays && Number(retention) !== currentDays)
                void save(
                  { retentionDays: Number(retention) },
                  Number(retention) < currentDays
                    ? t(
                        'Older logs may be deleted. Shorten message history for all branches?',
                        'पुराने रिकॉर्ड हट सकते हैं। सभी शाखाओं में यह अवधि घटाएँ?'
                      )
                    : undefined
                );
            }}
          >
            <label className="min-w-0">
              {t(
                'Days to keep logs for all branches (30–3,650)',
                'सभी शाखाओं के रिकॉर्ड रखने के दिन (30–3,650)'
              )}
              <input
                className="input-field mt-2 block max-w-44"
                type="number"
                min={30}
                max={3650}
                step={1}
                required
                disabled={locked}
                value={retention}
                onChange={(event) => setDays(event.target.value)}
                aria-invalid={!validDays}
              />
            </label>
            <button
              className="btn-secondary btn-sm"
              disabled={locked || !validDays || Number(retention) === currentDays}
            >
              {t('Save', 'सेव करें')}
            </button>
            {!validDays && (
              <p role="alert" className="w-full text-th-warning">
                {t('Enter a whole number from 30 to 3,650.', '30 से 3,650 तक पूर्ण संख्या डालें।')}
              </p>
            )}
          </form>
        </details>
      </div>
    </>
  );
}
