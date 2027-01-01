import { useState } from 'react';
import { Bell } from 'lucide-react';
import Modal from './Modal';
import api from '../api';
import { useTranslate } from '../context/TranslateContext';
import { visitCurrency } from '../utils/visit';

interface Preview {
  customerId: string;
  version: string;
  name: string;
  phone: string | null;
  billNumber: string;
  amount: number;
  blocked: string | null;
}
export default function BalanceReminder({ id, number }: { id: string; number: string }) {
  const { uiT: t } = useTranslate();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [sending, setSending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState('');
  const path = '/api/communications/bills/' + encodeURIComponent(id) + '/balance-reminder';
  const label = t('Remind', 'रिमाइंडर');
  async function show() {
    setOpen(true);
    setError('');
    setPreview(undefined);
    try {
      const res = await api.get<Preview>(path);
      if (res.success && res.data) setPreview(res.data);
      else setError(res.message || t('Refresh the bill and try again.', 'बिल रीफ़्रेश करें।'));
    } catch {
      setError(t('Unable to load this bill.', 'बिल लोड नहीं हुआ।'));
    }
  }
  async function send() {
    if (!preview?.phone || preview.blocked || sending || queued) return;
    setSending(true);
    try {
      const { customerId, version, phone, amount } = preview;
      const res = await api.post<{ queued: boolean }>(path, { customerId, version, phone, amount });
      if (res.success && res.data?.queued) setQueued(true);
      else setError(res.message || t('Could not queue reminder.', 'रिमाइंडर कतार में नहीं जुड़ा।'));
    } catch {
      setError(
        t('Check WhatsApp messages before retrying.', 'दोबारा भेजने से पहले WhatsApp जाँचें।')
      );
    } finally {
      setSending(false);
    }
  }
  return (
    <>
      <button
        className="inline-flex gap-1.5 items-center text-[13px] font-semibold rounded-md px-2.5 min-h-10 border border-th-border bg-th-surface hover:bg-th-hover"
        disabled={queued}
        aria-label={label + ' ' + number}
        onClick={show}
      >
        <Bell size={15} />
        {queued ? t('Queued', 'कतार में') : label}
      </button>
      {open && (
        <Modal
          open
          title={t('WhatsApp payment reminder', 'WhatsApp भुगतान रिमाइंडर')}
          size="sm"
          onClose={() => {
            if (!sending) setOpen(false);
          }}
        >
          <div className="space-y-4 text-sm text-th-text">
            {queued ? (
              <p role="status">
                {t(
                  'Reminder queued. Check WhatsApp messages for delivery status.',
                  'रिमाइंडर कतार में है। स्थिति WhatsApp में देखें।'
                )}
              </p>
            ) : (
              <>
                {preview ? (
                  <div className="rounded-lg bg-th-elevated p-3 space-y-1">
                    <strong>{preview.name}</strong>
                    <p>{preview.phone}</p>
                    <p>
                      {preview.billNumber} · {visitCurrency(preview.amount)} {t('due', 'बाकी')}
                    </p>
                  </div>
                ) : (
                  !error && <p>{t('Checking balance…', 'बकाया जाँच रहे हैं…')}</p>
                )}
                {error || preview?.blocked ? (
                  <p role="alert">{error || preview?.blocked}</p>
                ) : (
                  preview && (
                    <p>
                      {t(
                        'Send this customer an English payment reminder for the balance shown above?',
                        'यह बकाया राशि याद दिलाने के लिए ग्राहक को अंग्रेज़ी में संदेश भेजें?'
                      )}
                    </p>
                  )
                )}
              </>
            )}
            <div className="flex justify-end flex-wrap gap-2">
              <button
                className="min-h-10 px-3 rounded-md bg-th-elevated font-semibold"
                disabled={sending}
                onClick={() => setOpen(false)}
              >
                {t('Close', 'बंद करें')}
              </button>
              {!queued && !error && preview && !preview.blocked && (
                <button
                  className="min-h-10 px-3 rounded-md bg-th-text text-th-surface font-semibold"
                  disabled={sending}
                  onClick={send}
                >
                  {sending ? t('Queuing…', 'भेज रहे हैं…') : t('Send reminder', 'रिमाइंडर भेजें')}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
