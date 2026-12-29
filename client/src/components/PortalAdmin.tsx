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

export function PortalLink({ id }: { id: string }) {
  const { user } = useAuth();
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  if (user?.role !== 'owner') return null;
  async function change(remove: boolean) {
    if (
      !window.confirm(
        remove
          ? 'Disable this customer’s link and end their session?'
          : 'Create a private link for this customer? Any previous link and session will stop working.'
      )
    )
      return;
    setBusy(true);
    setNotice('');
    setUrl('');
    try {
      const path = base + '/link/' + encodeURIComponent(id);
      const r = remove
        ? await api.del<{ link: string }>(path)
        : await api.post<{ link: string }>(path, {});
      if (!r.success) {
        setNotice(r.message || 'Please try again.');
        return;
      }
      if (remove) setNotice('Access disabled.');
      else if (r.data?.link)
        setUrl(location.origin + location.pathname + '?portal=1#/portal/' + r.data.link);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="mt-4 border-t border-th-border pt-3 text-th-text"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          setUrl('');
          setNotice('');
        }
      }}
    >
      <summary className="font-semibold cursor-pointer py-2">
        <Link2 className="inline mx-1" size={18} /> Customer portal
      </summary>
      <p className="my-2 text-th-muted">
        Share privately with the verified customer only. Valid for 7 days. Sign in with the full
        name on file and last 4 mobile digits.
      </p>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy} onClick={() => change(false)}>
          Create private link
        </button>
        <button className={button} disabled={busy} onClick={() => change(true)}>
          Disable access
        </button>
      </div>
      {url && (
        <div className="flex gap-2 mt-3">
          <input
            className={input + ' min-w-0'}
            aria-label="Private customer link"
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <button
            className={button + ' shrink-0'}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setNotice('Link copied.');
              } catch {
                setNotice('Select the link and copy it manually.');
              }
            }}
          >
            Copy link
          </button>
        </div>
      )}
      <p role="status">{notice}</p>
    </details>
  );
}

type Offer = { title: string; message: string; expiresAt: string };
export function PortalOffer() {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const path = base + '/offer';
  useEffect(() => {
    let valid = true;
    void api.get<Offer>(path).then((r) => {
      if (!valid) return;
      if (r.success) setOffer(r.data ?? null);
      else setNotice('Could not load the current offer. Reopen this section to retry.');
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
      end: String(fields.get('end')),
    };
    const r = payload ? await api.put(path, payload) : await api.del(path);
    setBusy(false);
    if (r.success)
      setOffer(
        payload ? { title: payload.title, message: payload.message, expiresAt: payload.end } : null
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
    <form
      key={offer?.expiresAt || 'new'}
      className="space-y-4 text-th-text bg-th-card rounded-xl p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save(e.currentTarget);
      }}
    >
      <h2 className="font-bold text-xl">Customer portal offer</h2>
      <p className="text-th-muted">
        One announcement appears for signed-in customers at this branch until the end date. No
        messages are sent.
      </p>
      <label className="block">
        Headline
        <input required className={input} name="title" maxLength={90} defaultValue={offer?.title} />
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
        <button disabled={busy} className={primary}>
          Publish offer
        </button>
        <button
          disabled={busy || !offer}
          className={button}
          type="button"
          onClick={() => void save(null)}
        >
          Remove offer
        </button>
      </div>
      <p role="status">{notice}</p>
    </form>
  );
}
