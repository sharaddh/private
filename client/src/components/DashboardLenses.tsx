import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import api from '../api';
import { lensSummary, reference, orderContact } from '../utils/orderStages';
import { compactRx } from '../utils/rx';
import type { Order } from '../types';
const eyes = ['right', 'left'] as const;
function power(o: Order, eye: (typeof eyes)[number]) {
  const rx = o.prescription?.[eye === 'right' ? 'rightEye' : 'leftEye'];
  return compactRx(rx?.dv, rx?.nv) || '—';
}
export default function DashboardLenses({
  orders,
  total,
  refresh,
}: {
  orders: Order[];
  total: number;
  refresh: () => void;
}) {
  const { uiT: t } = useTranslate();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('all');
  const [saved, setSaved] = useState<Record<string, string>>({});
  const choices = {
    pending: t('Pending', 'बाकी'),
    stock: t('In stock', 'स्टॉक में'),
    buy: t('Buy', 'खरीदें'),
    order: t('Lab order', 'लैब ऑर्डर'),
  };
  function status(o: Order, eye: (typeof eyes)[number]) {
    return (
      saved[o._id + eye] ?? o[eye === 'right' ? 'rightLensStatus' : 'leftLensStatus'] ?? 'pending'
    );
  }
  async function save(o: Order, eye: (typeof eyes)[number], value: string) {
    setSaving(true);
    try {
      const res = await api.patch('/api/orders/' + o._id + '/classify-eye', { eye, status: value });
      if (!res.success) throw Error();
      setSaved((prev) => ({ ...prev, [o._id + eye]: value }));
      refresh();
    } catch {
      toast.error(t('Could not update lens.', 'लेंस अपडेट नहीं हुआ।'));
    } finally {
      setSaving(false);
    }
  }
  const rows = orders.filter(
    (o) => filter === 'all' || eyes.some((eye) => status(o, eye) === filter)
  );
  async function copy() {
    const list = rows
      .map((o) =>
        [
          reference(o),
          lensSummary(o),
          ...eyes
            .filter((eye) => filter === 'all' || status(o, eye) === filter)
            .map((eye) => [eye, power(o, eye), status(o, eye)].join(' · ')),
        ]
          .filter(Boolean)
          .join('\n')
      )
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(list);
      toast.success(t('Lens list copied', 'सूची कॉपी हुई'));
    } catch {
      toast.error(t('Clipboard unavailable', 'कॉपी नहीं हुआ'));
    }
  }
  return (
    <div className="desk-dialog">
      <div className="flex flex-wrap justify-between gap-2">
        <Link className="desk-btn" to="/orders?dates=all&status=Draft">
          {t('All drafts', 'सभी ड्राफ्ट')} · {total}
        </Link>
        <select
          aria-label={t('Filter lenses', 'लेंस फ़िल्टर')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">{t('All lenses', 'सभी लेंस')}</option>
          {Object.entries(choices).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <button className="desk-btn desk-primary" onClick={copy} disabled={!rows.length || saving}>
          {t('Copy list', 'सूची कॉपी करें')} · {rows.length}
        </button>
      </div>
      {total > orders.length && (
        <p>
          {t('Showing the latest drafts', 'हाल के ड्राफ्ट')} · {orders.length} / {total}
        </p>
      )}
      {!rows.length && <p>{t('No matching drafts.', 'कोई ड्राफ्ट नहीं मिला।')}</p>}
      {rows.map((o) => (
        <div className="desk-lens" key={o._id}>
          <Link to={'/orders?' + new URLSearchParams({ search: reference(o), orderId: o._id })}>
            <strong>
              {orderContact(o).name} · {reference(o)}
            </strong>
          </Link>
          <small>{lensSummary(o)}</small>
          {eyes.map((eye) => (
            <label key={eye}>
              <span>
                {eye === 'right' ? t('Right', 'दायाँ') : t('Left', 'बायाँ')} · {power(o, eye)}
              </span>
              <select
                disabled={saving}
                aria-label={eye + ' ' + reference(o)}
                value={status(o, eye)}
                onChange={(e) => save(o, eye, e.target.value)}
              >
                {Object.entries(choices).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ))}
    </div>
  );
}
