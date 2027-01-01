import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import api from '../api';
import { useTranslate } from '../context/TranslateContext';
import Modal from './Modal';

type Option = {
  eventKey: string;
  language: 'en' | 'hi';
  blocked: string | null;
  header: string;
  body: string;
  footer: string;
  button: string;
};
type Contact = { name: string; phone: string | null; options: Option[] };
const field =
  'mt-1 w-full min-h-11 bg-th-elevated text-th-text border border-th-border rounded-md px-2 text-sm';
export default function CustomerReminder({
  customerId,
  onClose,
}: {
  customerId: string;
  onClose: () => void;
}) {
  const { uiT, lang } = useTranslate();
  const [contact, setContact] = useState<Contact>();
  const [language, setLanguage] = useState(lang);
  const [kind, setKind] = useState('CUSTOMER_EYE_CHECKUP');
  const [sending, setSending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState('');
  const path = '/api/communications/customers/' + encodeURIComponent(customerId) + '/reminders';
  useEffect(() => {
    let active = true;
    api
      .get<Contact>(path)
      .then((res) => {
        if (!active) return;
        if (!res.success || !Array.isArray(res.data?.options)) throw new Error();
        setContact(res.data);
      })
      .catch(() => {
        if (active)
          setError(
            uiT(
              'Cannot load reminders. Close and try again.',
              'रिमाइंडर लोड नहीं हुए। दोबारा कोशिश करें।'
            )
          );
      });
    return () => {
      active = false;
    };
  }, [path, uiT]);
  const option = contact?.options.find((o) => o.eventKey === kind && o.language === language);
  const blocked = !contact?.phone
    ? uiT('Add a valid customer mobile number first.', 'पहले सही मोबाइल नंबर भरें।')
    : !option || option.blocked === 'unverified'
      ? uiT(
          'Verify Meta approval for this language in WhatsApp → Templates.',
          'WhatsApp → टेम्पलेट में इस भाषा की Meta मंज़ूरी जाँचें।'
        )
      : option.blocked === 'disabled'
        ? uiT(
            'Enable this reminder in WhatsApp → Automation.',
            'WhatsApp → ऑटोमेशन में यह रिमाइंडर चालू करें।'
          )
        : option.blocked
          ? uiT(
              'Check the Meta connection and marketing sending settings in WhatsApp.',
              'WhatsApp में Meta कनेक्शन और मार्केटिंग सेटिंग जाँचें।'
            )
          : '';
  async function send() {
    if (sending || queued || blocked || !contact || !option) return;
    setSending(true);
    setError('');
    try {
      const res = await api.post<{ queued: boolean }>(path, {
        eventKey: kind,
        language,
        phone: contact.phone,
      });
      if (res.success && res.data?.queued) setQueued(true);
      else
        setError(res.message || uiT('Could not queue reminder.', 'रिमाइंडर कतार में नहीं जुड़ा।'));
    } catch {
      setError(
        uiT(
          'Could not confirm. Check WhatsApp → Messages before retrying.',
          'फिर कोशिश करने से पहले WhatsApp → संदेश जाँचें।'
        )
      );
    } finally {
      setSending(false);
    }
  }
  return (
    <Modal open title={uiT('WhatsApp reminder', 'WhatsApp रिमाइंडर')} onClose={onClose}>
      <div className="space-y-4 text-sm text-th-text">
        {error && (
          <p role="alert" className="text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        {!contact ? (
          !error && <p role="status">{uiT('Loading templates…', 'टेम्पलेट लोड हो रहे हैं…')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-1 [overflow-wrap:anywhere]">
              <strong className="text-base">{contact.name}</strong>
              <span className="text-th-secondary tabular-nums">{contact.phone}</span>
            </div>
            {queued ? (
              <p role="status">
                {uiT(
                  'Reminder queued. Check delivery in WhatsApp → Messages.',
                  'रिमाइंडर कतार में जुड़ गया। डिलीवरी WhatsApp → संदेश में देखें।'
                )}
              </p>
            ) : (
              <>
                <fieldset disabled={sending} className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                  <label className="min-w-0">
                    {uiT('Reminder', 'रिमाइंडर')}
                    <select
                      className={field}
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value);
                        setError('');
                      }}
                    >
                      <option value="CUSTOMER_EYE_CHECKUP">
                        {uiT('Eye checkup', 'आँखों की जाँच')}
                      </option>
                      <option value="CUSTOMER_PRESCRIPTION_REVIEW">
                        {uiT('Prescription review', 'चश्मे के नंबर की जाँच')}
                      </option>
                      <option value="CUSTOMER_FOLLOW_UP">
                        {uiT('Follow-up visit', 'फॉलो-अप विज़िट')}
                      </option>
                    </select>
                  </label>
                  <label>
                    {uiT('Language', 'भाषा')}
                    <select
                      className={field}
                      value={language}
                      onChange={(e) => {
                        setLanguage(e.target.value === 'hi' ? 'hi' : 'en');
                        setError('');
                      }}
                    >
                      <option value="en">English</option>
                      <option value="hi">हिन्दी</option>
                    </select>
                  </label>
                </fieldset>
                {option && (
                  <div
                    lang={language}
                    className="rounded-md bg-th-elevated p-3 space-y-2 leading-relaxed [overflow-wrap:anywhere]"
                  >
                    <strong>{option.header}</strong>
                    <p>{option.body}</p>
                    <p className="text-xs text-th-secondary">{option.footer}</p>
                    <p className="border-t border-th-border pt-2 text-center font-medium">
                      {option.button}
                    </p>
                  </div>
                )}
                <p role="status" className="text-sm text-th-secondary">
                  {blocked ||
                    uiT(
                      'Marketing opt-in required. Meta messaging charges may apply.',
                      'मार्केटिंग की सहमति ज़रूरी है। Meta शुल्क लग सकता है।'
                    )}
                </p>
                <button
                  type="button"
                  disabled={!!blocked || sending}
                  onClick={send}
                  className="record-action primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send size={16} />
                  {sending
                    ? uiT('Queuing…', 'भेज रहे हैं…')
                    : uiT('Send via Meta WhatsApp', 'Meta WhatsApp से भेजें')}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
