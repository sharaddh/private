import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';

type Item = {
  id: string;
  message: string;
  reply: string | null;
  createdAt: string;
  customer: { name: string; id: string };
};
type Result = { rows: Item[]; more: boolean };
const path = '/api/portal/admin/enquiries';
const control =
  'px-3 py-2 rounded-lg bg-th-elevated text-th-text font-semibold disabled:opacity-50 min-h-11';

export default function PortalInbox() {
  const [filter, setFilter] = useState('open');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    let active = true;
    void api.get<Result>(path + '?filter=' + filter + '&page=' + page).then((r) => {
      if (!active) return;
      if (r.success && r.data) {
        if (page > 1 && !r.data.rows.length) setPage(page - 1);
        else setResult(r.data);
      } else setNotice('Could not load enquiries. Select Refresh to retry.');
    });
    return () => {
      active = false;
    };
  }, [filter, page, revision]);
  function refresh(next = page, mode = filter, message = '') {
    setResult(null);
    setNotice(message);
    setPage(next);
    setFilter(mode);
    setRevision((n) => n + 1);
  }
  async function answer(id: string, reply: string) {
    if (!reply.trim() || sending) return;
    setSending(true);
    try {
      const r = await api.put(path + '/' + id, { reply });
      if (r.success) refresh(page, filter, 'Reply posted to the customer portal.');
      else setNotice(r.message || 'Could not reply. Try again.');
    } finally {
      setSending(false);
    }
  }
  return (
    <section className="bg-th-card text-th-text rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Customer enquiries</h2>
        <button disabled={sending} className={control} onClick={() => refresh()}>
          Refresh
        </button>
      </div>
      <div className="flex gap-2">
        {['open', 'answered'].map((mode) => (
          <button
            key={mode}
            disabled={sending}
            aria-pressed={mode === filter}
            className={control + ' aria-pressed:ring-2 ring-[#1ed760] capitalize'}
            onClick={() => refresh(1, mode)}
          >
            {mode}
          </button>
        ))}
      </div>
      <p role="status">
        {notice ||
          (!result
            ? 'Loading enquiries…'
            : !result.rows.length
              ? 'No ' + filter + ' enquiries.'
              : '')}
      </p>
      {result?.rows.map((q) => (
        <article key={q.id} className="border-t border-th-border pt-4 space-y-2 break-words">
          <Link to={'/customers/' + q.customer.id} className="font-bold underline">
            {q.customer.name}
          </Link>
          <p className="text-th-muted text-sm">{new Date(q.createdAt).toLocaleString('en-IN')}</p>
          <p className="whitespace-pre-wrap">{q.message}</p>
          {q.reply ? (
            <p className="bg-th-elevated rounded-lg p-3 whitespace-pre-wrap">
              <strong>Shop reply</strong>
              <br />
              {q.reply}
            </p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void answer(q.id, String(new FormData(e.currentTarget).get('reply')));
              }}
            >
              <textarea
                required
                maxLength={1000}
                name="reply"
                aria-label={'Reply to ' + q.customer.name}
                placeholder="Reply in the customer portal"
                className="block w-full rounded-lg bg-th-input p-3 my-2"
              />
              <button disabled={sending} className={control}>
                Post reply
              </button>
            </form>
          )}
        </article>
      ))}
      {result && (page > 1 || result.more) && (
        <div className="flex gap-2">
          <button
            className={control}
            disabled={sending || page === 1}
            onClick={() => refresh(page - 1)}
          >
            Previous
          </button>
          <button
            className={control}
            disabled={sending || !result.more}
            onClick={() => refresh(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
