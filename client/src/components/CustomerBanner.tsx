import { useState } from 'react';
import { Bell, ChevronRight, Contact, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import type { Customer } from '../types';
import { useTranslate } from '../context/TranslateContext';
import { useAuth } from '../context/AuthContext';
import { formatShopDate } from '../utils/date';
import { PortalLink } from './PortalAdmin';
import CustomerReminder from './CustomerReminder';
import Modal from './Modal';

type Metric = readonly [string, string | number, 'visits' | 'orders' | 'bills'];
export default function CustomerBanner({
  customer: c,
  stats,
  onSelect,
  due,
}: {
  customer: Customer;
  stats: readonly Metric[];
  onSelect: (section: Metric[2]) => void;
  due: number;
}) {
  const { uiT } = useTranslate();
  const { isStaff } = useAuth();
  const [dialog, setDialog] = useState<'reminder' | 'details' | null>(null);
  const close = () => setDialog(null);
  const phone = (c.mobile || '').replace(/\D/g, '');
  const chat = phone.length === 10 ? '91' + phone : phone;
  const names = c.name.trim().split(/\s+/);
  const initials = [names[0], names.length > 1 ? names[names.length - 1] : '']
    .map((n) => Array.from(n)[0])
    .join('')
    .toUpperCase();
  return (
    <>
      <header className="customer-banner">
        <div className="customer-cover">
          <div className="customer-person">
            <span aria-hidden="true" className="customer-monogram">
              {initials}
            </span>
            <div className="min-w-0">
              <h1>{c.name}</h1>
              <div className="customer-byline">
                {phone && (
                  <a href={'tel:' + c.mobile}>
                    <Phone size={14} />
                    {c.mobile}
                  </a>
                )}
                {c.age != null && (
                  <span>
                    {c.age} {uiT('years', 'वर्ष')}
                  </span>
                )}
                {c.city && <span>{c.city}</span>}
                {c.isAyushman && <span>Ayushman</span>}
              </div>
            </div>
          </div>
          <div className="customer-tools">
            <button onClick={() => setDialog('details')} aria-haspopup="dialog">
              <Contact size={17} />
              {uiT('Details', 'विवरण')}
            </button>
            {phone && (
              <a href={'tel:' + c.mobile}>
                <Phone size={16} />
                {uiT('Call', 'कॉल')}
              </a>
            )}
            {!isStaff && (
              <button
                className="customer-remind"
                onClick={() => setDialog('reminder')}
                aria-haspopup="dialog"
              >
                <Bell size={16} />
                {uiT('Reminder', 'रिमाइंडर')}
              </button>
            )}
          </div>
        </div>
        <div className="customer-stats">
          {stats.map(([label, value, key], i) => (
            <button key={label} onClick={() => onSelect(key)}>
              <span>
                {label}
                <ChevronRight size={13} />
              </span>
              <strong className={i === 3 && due > 0 ? 'text-[rgb(var(--warning-text))]' : ''}>
                {value}
              </strong>
            </button>
          ))}
        </div>
      </header>
      {dialog === 'reminder' && !isStaff && <CustomerReminder customerId={c._id} onClose={close} />}
      {dialog === 'details' && (
        <Modal open onClose={close} title={uiT('Customer details', 'ग्राहक विवरण')}>
          <div className="space-y-4 text-sm text-th-text [overflow-wrap:anywhere]">
            <div>
              <h3 className="text-lg font-semibold">{c.name}</h3>
              <p className="text-th-secondary">
                {[c.customerId, c.age != null ? c.age + ' ' + uiT('years', 'वर्ष') : '', c.gender]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {c.createdAt && (
                <p className="mt-1 text-th-secondary">
                  {uiT('Customer since', 'ग्राहक बने')} {formatShopDate(c.createdAt)}
                </p>
              )}
            </div>
            <div className="space-y-3">
              {[c.mobile, c.alternateMobile].map(
                (n, i) =>
                  n && (
                    <a
                      className="flex items-center gap-2 hover:underline"
                      key={i}
                      href={'tel:' + n}
                    >
                      <Phone size={16} />
                      {n}
                    </a>
                  )
              )}
              {c.email && (
                <a href={'mailto:' + c.email} className="flex gap-2 items-center hover:underline">
                  <Mail className="shrink-0" size={16} />
                  {c.email}
                </a>
              )}
              {(c.address || c.city) && (
                <p className="flex gap-2 items-center">
                  <MapPin className="shrink-0" size={16} />
                  {[c.address, c.city].filter(Boolean).join(', ')}
                </p>
              )}
              {!!c.tags?.length && <p className="text-th-secondary">{c.tags.join(' · ')}</p>}
              {chat.length >= 10 && (
                <a
                  href={'https://wa.me/' + chat}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-[rgb(var(--accent-text))] font-semibold min-h-10"
                >
                  <MessageCircle size={17} />
                  {uiT('Open WhatsApp chat', 'WhatsApp चैट खोलें')}
                </a>
              )}
            </div>
            <PortalLink id={c._id} />
          </div>
        </Modal>
      )}
    </>
  );
}
