import PortalBanner from './PortalBanner';
import PortalInbox from './PortalInbox';
import { useState, useEffect } from 'react';
import { Link2 } from 'lucide-react';
import api from '../api';
import { useAuth } from '../context/AuthContext';

const base = '/api/portal/admin';
const button =
  'rounded-lg bg-th-elevated px-4 py-2 min-h-11 text-th-text font-semibold disabled:opacity-50';
const primary =
  'rounded-lg bg-[#1ed760] text-black px-4 py-2 min-h-11 font-bold disabled:opacity-50';
const input = 'block rounded-lg border border-th-border bg-th-input text-th-text w-full mt-1 p-3';

export function PortalAddress() {
  const [message, setMessage] = useState('');
  const url = location.origin + location.pathname + '?portal=1';
  return (
    <div className="space-y-2 text-th-text">
      <h3 className="font-bold">Shared portal link</h3>
      <p className="text-th-muted">
        Customers can use a personal code here. Eligible customers can also request a one-time code
        when WhatsApp login is enabled.
      </p>
      <div className="flex gap-2">
        <input
          className={input + ' min-w-0'}
          readOnly
          value={url}
          aria-label="Shared portal link"
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className={button + ' shrink-0'}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setMessage('Portal link copied.');
            } catch {
              setMessage('Select the address and copy it manually.');
            }
          }}
        >
          Copy link
        </button>
      </div>
      <p role="status">{message}</p>
    </div>
  );
}

export function PortalLink({ id }: { id: string }) {
  const { user } = useAuth();
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  if (user?.role !== 'owner') return null;
  async function change(remove: boolean) {
    if (
      !window.confirm(
        remove
          ? 'Disable personal and WhatsApp sign-in and end this customer’s session?'
          : 'Create a personal code for this customer? Any previous code and session will stop working.'
      )
    )
      return;
    setBusy(true);
    setNotice('');
    setCode('');
    try {
      const path = base + '/code/' + encodeURIComponent(id);
      const r = remove
        ? await api.del<{ code: string }>(path)
        : await api.post<{ code: string }>(path, {});
      if (!r.success) {
        setNotice(r.message || 'Please try again.');
        return;
      }
      if (remove) setNotice('Access disabled.');
      else if (r.data?.code) setCode(r.data.code);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="mt-4 border-t border-th-border pt-3 text-th-text"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          setCode('');
          setNotice('');
        }
      }}
    >
      <summary className="font-semibold cursor-pointer py-2">
        <Link2 className="inline mx-1" size={18} /> Customer portal
      </summary>
      <PortalAddress />
      <p className="my-2 text-th-muted">
        Give this reusable code only to the verified customer. It stays valid until replaced or
        disabled. They also enter their full name and last 4 mobile digits. Copy the code before
        closing this panel.
      </p>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy} onClick={() => change(false)}>
          Create personal code
        </button>
        <button className={button} disabled={busy} onClick={() => change(true)}>
          Disable access
        </button>
      </div>
      {code && (
        <div className="flex gap-2 mt-3">
          <input
            className={input + ' min-w-0'}
            aria-label="Private customer code"
            readOnly
            value={code}
            onFocus={(e) => e.target.select()}
          />
          <button
            className={button + ' shrink-0'}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setNotice('Code copied.');
              } catch {
                setNotice('Select the code and copy it manually.');
              }
            }}
          >
            Copy code
          </button>
        </div>
      )}
      <p role="status">{notice}</p>
    </details>
  );
}

type Offer = { banner: string | null; title: string; message: string; expiresAt: string };
export function PortalOffer() {
  const [banner, setBanner] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const path = base + '/offer';
  useEffect(() => {
    let valid = true;
    void api.get<Offer>(path).then((r) => {
      if (!valid) return;
      if (r.success) {
        setOffer(r.data ?? null);
        setBanner(r.data?.banner ?? null);
      } else setNotice('Could not load the current offer. Reopen this section to retry.');
      setBusy(false);
    });
    return () => {
      valid = false;
    };
  }, [path]);
  async function save(form: HTMLFormElement | null) {
    if (!form && !window.confirm('Remove the offer from all customer portals in this branch?'))
      return;
    setBusy(true);
    const fields = form && new FormData(form);
    const payload = fields && {
      title: String(fields.get('title')).trim(),
      message: String(fields.get('message')).trim(),
      banner,
      end: String(fields.get('end')),
    };
    const r = payload ? await api.put(path, payload) : await api.del(path);
    setBusy(false);
    if (r.success && !form) setBanner(null);
    if (r.success)
      setOffer(
        payload
          ? { banner, title: payload.title, message: payload.message, expiresAt: payload.end }
          : null
      );
    setNotice(
      r.success
        ? form
          ? 'Published in this branch’s customer portal.'
          : 'Offer removed.'
        : r.message || 'Could not save. Try again.'
    );
  }
  return (
    <>
      <PortalInbox />
      <form
        key={offer?.expiresAt || 'new'}
        className="space-y-4 text-th-text bg-th-card rounded-xl p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget);
        }}
      >
        <PortalAddress />
        <h2 className="font-bold text-xl">Customer portal offer</h2>
        <p className="text-th-muted">
          One announcement appears for signed-in customers at this branch until the end date. No
          messages are sent.
        </p>
        <PortalBanner
          value={banner}
          change={setBanner}
          disabled={busy || processing}
          processing={setProcessing}
        />
        <label className="block">
          Headline
          <input
            required
            className={input}
            name="title"
            maxLength={90}
            defaultValue={offer?.title}
          />
        </label>
        <label className="block">
          Offer details
          <textarea
            className={input}
            required
            name="message"
            maxLength={500}
            rows={4}
            defaultValue={offer?.message}
          />
        </label>
        <label className="block">
          Show through (India time)
          <input
            className={input}
            type="date"
            required
            name="end"
            defaultValue={offer?.expiresAt.slice(0, 10)}
          />
        </label>
        <div className="flex gap-2 flex-wrap">
          <button disabled={busy || processing} className={primary}>
            Publish offer
          </button>
          <button
            disabled={busy || processing || !offer}
            className={button}
            type="button"
            onClick={() => void save(null)}
          >
            Remove offer
          </button>
        </div>
        <p role="status">{notice}</p>
      </form>
    </>
  );
}
