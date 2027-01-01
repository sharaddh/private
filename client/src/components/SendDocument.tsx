import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import api from '../api';

type Preview = {
  name: string;
  customerId: string;
  phone: string | null;
  version: string;
  label: string;
  blocked: string | null;
};

export default function SendDocument({ kind, id }: { kind: 'bill' | 'rx'; id: string }) {
  const { user } = useAuth();
  const { uiT } = useTranslate();
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [open, setOpen] = useState(false);
  if (user?.role !== 'owner' || !id) return null;
  const isRx = kind === 'rx';
  const label = isRx ? uiT('Send Rx', 'पर्चा भेजें') : uiT('Send bill', 'बिल भेजें');
  const path = '/api/communications/documents/' + kind + '/' + encodeURIComponent(id);
  async function show() {
    setPreview(undefined);
    setError('');
    setQueued(false);
    setOpen(true);
    try {
      const res = await api.get<Preview>(path);
      if (res.success && res.data) setPreview(res.data);
      else setError(res.message || uiT('Document unavailable', 'दस्तावेज़ उपलब्ध नहीं है'));
    } catch {
      setError(uiT('Could not load document. Try again.', 'दस्तावेज़ लोड नहीं हुआ।'));
    }
  }
  async function send() {
    if (!preview?.phone || preview.blocked || sending || queued) return;
    setSending(true);
    setError('');
    const { customerId, phone, version } = preview;
    try {
      const res = await api.post<{ queued: boolean }>(path, { customerId, phone, version });
      if (res.success && res.data?.queued) setQueued(true);
      else
        setError(
          res.message ||
            uiT('Check WhatsApp logs before retrying.', 'दोबारा भेजने से पहले WhatsApp लॉग देखें।')
        );
    } catch {
      setError(uiT('Could not confirm sending. Check WhatsApp logs.', 'WhatsApp लॉग देखें।'));
    } finally {
      setSending(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={show}
        className="inline-flex items-center gap-1.5 rounded-md border border-th-border px-2.5 min-h-9 text-[13px] text-th-accent font-semibold hover:bg-th-elevated whitespace-nowrap"
      >
        <Send size={14} aria-hidden="true" />
        {label}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={(el) => {
              dialog.current = el;
              if (el && !el.open) el.showModal();
            }}
            aria-label={label}
            onKeyDown={(e) => e.stopPropagation()}
            onCancel={(e) => {
              if (sending) e.preventDefault();
            }}
            onClose={() => setOpen(false)}
            className="m-auto rounded-xl w-[min(92vw,410px)] border border-th-border p-5 text-th-text bg-th-surface backdrop:bg-black/60"
          >
            <h2 className="text-lg font-bold">{label} · WhatsApp</h2>
            <div aria-live="polite" className="my-4 text-sm space-y-3">
              {preview ? (
                <>
                  <div className="rounded-md bg-th-elevated p-3">
                    <strong>{preview.name}</strong>
                    <p className="tabular-nums">{preview.phone}</p>
                    <p className="mt-2">
                      {isRx ? uiT('Prescription PDF', 'पर्चा PDF') : uiT('Bill PDF', 'बिल PDF')} ·{' '}
                      {preview.label}
                    </p>
                  </div>
                  {queued ? (
                    <p className="text-th-accent">
                      {uiT(
                        'Queued. Check WhatsApp logs for delivery.',
                        'कतार में जोड़ा गया। WhatsApp लॉग में स्थिति देखें।'
                      )}
                    </p>
                  ) : (
                    <p>
                      {preview.blocked ||
                        uiT(
                          'Confirm this is the customer’s WhatsApp number and they requested this PDF.',
                          'पुष्टि करें कि यह ग्राहक का WhatsApp नंबर है और उन्होंने PDF माँगी है।'
                        )}
                    </p>
                  )}
                </>
              ) : (
                !error && uiT('Checking recipient…', 'नंबर जाँच रहे हैं…')
              )}
              {error && (
                <p role="alert" className="text-[rgb(var(--warning-text))]">
                  {error}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={sending}
                onClick={() => dialog.current?.close()}
                className="px-3 min-h-10 rounded-md border border-th-border text-sm"
              >
                {uiT('Close', 'बंद करें')}
              </button>
              {preview?.phone && !preview.blocked && !queued && !error && (
                <button
                  type="button"
                  disabled={sending}
                  className="rounded-md px-3 min-h-10 bg-th-text text-th-surface text-sm font-semibold"
                  onClick={send}
                >
                  {sending
                    ? uiT('Sending…', 'भेज रहे हैं…')
                    : uiT('Send via Meta WhatsApp', 'WhatsApp पर भेजें')}
                </button>
              )}
            </div>
          </dialog>,
          document.body
        )}
    </>
  );
}
