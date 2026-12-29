import { useState } from 'react';
import {
  ArrowUpRight,
  ArrowRight,
  Phone,
  MessageCircle,
  MessageSquareText,
  MapPin,
  ReceiptText,
  ScanEye,
  Package,
  Glasses,
  ChevronRight,
} from 'lucide-react';
import type { Data } from '../pages/Portal';

const day = (s: string) =>
  new Date(s).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
type Nav = (index: number) => void;

function Contact({ shop }: { shop: Data['shop'] }) {
  const digits = shop.phone.replace(/\D/g, '');
  const number =
    digits.length === 10
      ? '91' + digits
      : /^0[6-9]\d{9}$/.test(digits)
        ? '91' + digits.slice(1)
        : digits;
  const phone = /^[1-9]\d{9,14}$/.test(number);
  return (
    <div className="reach">
      {phone && (
        <>
          <a href={'tel:+' + number}>
            <Phone size={18} />
            Call
          </a>
          <a target="_blank" rel="noreferrer" href={'https://wa.me/' + number}>
            <MessageCircle size={18} />
            WhatsApp
          </a>
        </>
      )}
      {shop.address && (
        <a
          target="_blank"
          rel="noreferrer"
          href={
            'https://www.google.com/maps/search/?api=1&query=' +
            encodeURIComponent(shop.name + ' ' + shop.address)
          }
        >
          <MapPin size={18} />
          Directions
        </a>
      )}
    </div>
  );
}

export function Help({
  data,
  ask,
  busy,
}: {
  data: Data;
  ask: (message: string) => void;
  busy: boolean;
}) {
  const pending = data.enquiries.some((q) => !q.reply);
  return (
    <div className="help-panel">
      <h2>Contact the shop</h2>
      <article>
        <strong>{data.shop.name}</strong>
        <p>{data.shop.address}</p>
        <Contact shop={data.shop} />
      </article>
      {!pending && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get('question')).trim();
            if (text) ask(text);
            else {
              const field = e.currentTarget.querySelector('textarea');
              field?.setCustomValidity('Enter a question.');
              field?.reportValidity();
            }
          }}
        >
          <label>
            Ask a question
            <textarea
              name="question"
              onInput={(e) => e.currentTarget.setCustomValidity('')}
              rows={3}
              maxLength={1000}
              required
              placeholder="How can we help with your eyewear?"
            />
          </label>
          <p>Replies appear here. Tap Refresh to check for an update.</p>
          <button className="solid" disabled={busy}>
            Send question <ArrowRight size={17} />
          </button>
        </form>
      )}
      {data.enquiries.length > 0 && <h3>Recent questions</h3>}
      {data.enquiries.map((q) => (
        <article key={q.id}>
          <small>You · {day(q.createdAt)}</small>
          <p>{q.message}</p>
          {q.reply ? (
            <div className="shop-reply">
              <strong>{data.shop.name}</strong>
              <p>{q.reply}</p>
            </div>
          ) : (
            <strong className="tag">Sent · Awaiting reply</strong>
          )}
        </article>
      ))}
    </div>
  );
}

export function PortalHome({ data, go }: { data: Data; go: Nav }) {
  const { orders, bills, prescriptions, offer } = data;
  const order = orders.find((o) => ['Ready', 'In Lab', 'Ordered'].includes(o.status)) ?? orders[0];
  const [expanded, setExpanded] = useState(false);
  const last = data.enquiries[0];
  const actions = [
    { label: 'Orders', Icon: Package, to: 1 },
    { label: 'Prescription', Icon: ScanEye, to: 2 },
    { label: 'Purchases', Icon: ReceiptText, to: 3 },
    { label: 'Ask shop', Icon: MessageSquareText, to: 4 },
  ];
  return (
    <>
      <button
        className={'feature' + (offer?.banner ? ' photo' : '')}
        aria-expanded={offer ? expanded : undefined}
        onClick={() => (offer ? setExpanded(!expanded) : go(1))}
      >
        {offer?.banner ? (
          <img src={offer.banner} alt={offer.title} />
        ) : (
          <>
            <div>
              <small>{offer ? 'IN STORE' : 'YOUR EYEWEAR'}</small>
              <strong>{offer?.title || 'From lab to pickup'}</strong>
              <span>
                {offer ? 'View offer' : 'Track orders'} <ArrowRight size={16} />
              </span>
            </div>
            <div className="frame-art" aria-hidden="true">
              <i />
              <i />
              <b />
              <em />
            </div>
          </>
        )}
        {offer?.banner && (
          <span>
            {expanded ? 'Close offer' : 'View offer'} <ArrowUpRight size={15} />
          </span>
        )}
      </button>
      {offer && expanded && (
        <article className="offer-copy">
          <small>Through {day(offer.expiresAt)}</small>
          <h3>{offer.title}</h3>
          <p>{offer.message}</p>
          <button onClick={() => go(4)}>
            Ask about this offer <ArrowUpRight size={16} />
          </button>
        </article>
      )}
      <div className="shortcuts">
        {actions.map(({ Icon, label, to }) => (
          <button key={to} onClick={() => go(to)}>
            <span>
              <Icon size={21} />
            </span>
            {label}
          </button>
        ))}
      </div>
      <h2>My eyewear</h2>
      <div className="tiles">
        <button className="track-tile" onClick={() => go(1)}>
          <span className="tile-top">
            <small>{order ? 'Order status' : 'Orders'}</small>
            <ArrowUpRight size={18} />
          </span>
          <strong>{order?.status || 'No orders yet'}</strong>
          {order && (
            <span>
              {order.status === 'Ready'
                ? 'Ready for pickup'
                : order.deliveryDate && ['Ordered', 'In Lab'].includes(order.status)
                  ? 'Expected ' + day(order.deliveryDate)
                  : day(order.createdAt)}
            </span>
          )}
          <div className="box-art" aria-hidden="true">
            <div />
            <b />
            <i>
              <Glasses size={26} />
            </i>
          </div>
        </button>
        <button className="rx-tile" onClick={() => go(2)}>
          <span className="tile-top">
            <ScanEye size={22} />
            <ArrowUpRight size={18} />
          </span>
          <strong>Prescription</strong>
          <span>{prescriptions.length ? day(prescriptions[0].createdAt) : 'No readings yet'}</span>
        </button>
        <button className="bill-tile" onClick={() => go(3)}>
          <ReceiptText size={21} />
          <div>
            <strong>Purchases</strong>
            {bills.length > 0 && (
              <span>Last bill ₹{bills[0].totalAmount.toLocaleString('en-IN')}</span>
            )}
          </div>
        </button>
      </div>
      <button className="question-tile" onClick={() => go(4)}>
        <MessageSquareText size={21} />
        <div>
          <strong>
            {last ? (last.reply ? 'View shop reply' : 'Question sent') : 'Need help?'}
          </strong>
          <span>{last?.reply || last?.message || 'Send a question to the shop'}</span>
        </div>
        <ChevronRight size={18} />
      </button>
      <Contact shop={data.shop} />
    </>
  );
}
