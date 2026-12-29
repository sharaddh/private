import { useEffect, useState } from 'react';
import { Glasses, Eye, EyeOff, LogOut, RefreshCw, Phone, Check } from 'lucide-react';
import PortalScene from '../components/PortalScene';
import { ArrowRight, Package, ScanEye, ReceiptText, UserRound, KeyRound } from 'lucide-react';
import './portal.css';

type EyeValues = Record<string, string | number | null>;
type Data = {
  profile: { name: string; city: string | null; email: string | null; address: string | null };
  shop: { name: string; address: string; phone: string };
  orders: {
    status: string;
    createdAt: string;
    deliveryDate: string | null;
    actualDeliveryDate: string | null;
    frameBrand: string | null;
    lensBrand: string | null;
    quantity: number;
  }[];
  prescriptions: {
    createdAt: string;
    rightEye: Record<string, EyeValues>;
    leftEye: Record<string, EyeValues>;
    pd: string | null;
  }[];
  bills: {
    billNumber: string;
    createdAt: string;
    totalAmount: number;
    pendingAmount: number;
    items: { description: string; quantity: number }[];
  }[];
  offer: { title: string; message: string; expiresAt: string } | null;
};
type Session = { session: string; sessionEnd: string };
const date = (s: string) =>
  new Date(s).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
const money = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const tabIcons = [Package, ScanEye, ReceiptText, UserRound];
const tabs = ['Orders', 'Prescription', 'Purchases', 'Profile'];
const stages = ['Ordered', 'In Lab', 'Ready', 'Delivered'];

class Expired extends Error {}
async function call<T>(path: string, method: string, token = '', body?: object): Promise<T> {
  const res = await fetch((import.meta.env.VITE_API_URL || '') + '/api/portal/' + path, {
    method,
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401 && token) throw new Expired();
  const json = await res.json();
  if (!res.ok) throw new Error(json.message || 'Please try again.');
  return json;
}
function Order({ order: o }: { order: Data['orders'][number] }) {
  const step = stages.indexOf(o.status);
  return (
    <article className="order-card">
      <div className="pair">
        <small>Ordered {date(o.createdAt)}</small>
        <strong className="tag">{o.status}</strong>
      </div>
      <h3>
        {[o.frameBrand, o.lensBrand].filter(Boolean).join(' · ') || 'Optical order'}{' '}
        {o.quantity > 1 ? '× ' + o.quantity : ''}
      </h3>
      {step >= 0 && (
        <ol aria-label="Order progress">
          {stages.map((s, i) => (
            <li
              className={i <= step ? 'reached' : ''}
              aria-current={i === step ? 'step' : undefined}
              key={s}
            >
              <span aria-hidden="true">{i < step ? <Check size={13} /> : i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      )}
      {o.status === 'Delivered' ? (
        o.actualDeliveryDate && <p>Delivered {date(o.actualDeliveryDate)}</p>
      ) : o.status === 'Ready' ? (
        <p>Ready for pickup</p>
      ) : (
        step >= 0 && o.deliveryDate && <p>Expected {date(o.deliveryDate)}</p>
      )}
    </article>
  );
}
export default function Portal({ link }: { link: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [ended, setEnded] = useState(false);
  const [legacy, setLegacy] = useState(/^[\w-]{43}$/.test(link));
  useEffect(() => {
    if (!session) return;
    const expire = () => {
      setEnded(true);
      setSession(null);
      setData(null);
    };
    const remaining = () => Date.parse(session.sessionEnd) - Date.now();
    const check = () => {
      if (remaining() <= 0) expire();
    };
    const timer = setTimeout(expire, remaining());
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pagehide', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pagehide', expire);
    };
  }, [session]);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await task();
    } catch (e) {
      if (e instanceof Expired) {
        setSession(null);
        setData(null);
        setEnded(true);
      } else
        setError(
          e instanceof Error && e.constructor === Error
            ? e.message
            : 'Could not connect. Please try again.'
        );
    } finally {
      setBusy(false);
    }
  }
  async function load(s: Session) {
    const result = await call<Data>('me', 'GET', s.session);
    if (Date.parse(s.sessionEnd) <= Date.now()) throw new Expired();
    setData(result);
  }
  function logout() {
    if (session) void call('logout', 'POST', session.session).catch(() => {});
    setSession(null);
    setData(null);
    setEnded(true);
  }
  return (
    <div className={session ? 'kmj-portal account' : 'kmj-portal welcome'}>
      <main>
        <header>
          <div>
            <Glasses size={34} /> KMJ Optical
          </div>
          {!session && <small className="brand-label">Customer portal</small>}
          {session && (
            <button onClick={logout}>
              <LogOut size={16} /> Sign out
            </button>
          )}
        </header>
        {!session ? (
          <div className="entry">
            <div className="poster">
              <PortalScene />
              <h1>
                See it all <em>clearly.</em>
              </h1>
              <p>Orders, prescriptions and purchases in one place.</p>
            </div>
            <form
              className="signin"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void run(async () => {
                  const s = await call<Session>('login', 'POST', '', {
                    name: form.get('name'),
                    pin: form.get('pin'),
                    link: legacy ? link : form.get('code'),
                  });
                  setTab(0);
                  setShow(false);
                  setEnded(false);
                  setSession(s);
                  await load(s);
                });
              }}
            >
              <h2>Sign in</h2>
              {ended && <p role="status">Signed out. You can sign in again here.</p>}
              <label>
                Full name
                <input
                  name="name"
                  required
                  autoComplete="username"
                  maxLength={200}
                  placeholder="As printed on your bill"
                />
              </label>
              <label htmlFor="pin">Last 4 digits of your mobile number</label>
              <div className="pin">
                <input
                  id="pin"
                  type={show ? 'text' : 'password'}
                  name="pin"
                  required
                  placeholder="0000"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  pattern="[0-9]{4}"
                />
                <button
                  type="button"
                  aria-label={show ? 'Hide digits' : 'Show digits'}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {!legacy && (
                <label>
                  Personal access code
                  <input
                    name="code"
                    type="password"
                    required
                    autoComplete="current-password"
                    minLength={16}
                    maxLength={32}
                    placeholder="Paste your code from KMJ"
                  />
                </label>
              )}
              {error && <p role="alert">{error}</p>}
              <button disabled={busy} className="solid">
                {busy ? 'Signing in…' : 'Sign in'}
                <ArrowRight size={19} />
              </button>
              {legacy ? (
                <button type="button" onClick={() => setLegacy(false)}>
                  Use a personal code instead
                </button>
              ) : (
                <details>
                  <summary>
                    <KeyRound size={15} /> Need a code?
                  </summary>
                  <p>
                    Ask KMJ Optical for your personal code. Keep it private and reuse it on every
                    visit. Five incorrect attempts lock access. The shop can replace a lost or
                    locked code.
                  </p>
                </details>
              )}
            </form>
          </div>
        ) : (
          <>
            <div className="pair greeting">
              <div>
                <small>My eyewear</small>
                <h1>{data?.profile.name || 'My account'}</h1>
              </div>
              <button disabled={busy} onClick={() => run(() => load(session))}>
                <RefreshCw size={16} />
                {busy ? 'Loading…' : 'Refresh'}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            {data && (
              <>
                {data.offer && (
                  <aside>
                    <div>
                      <small>Offer through {date(data.offer.expiresAt)}</small>
                      <h3>{data.offer.title}</h3>
                      <p>{data.offer.message}</p>
                    </div>
                    <PortalScene />
                  </aside>
                )}
                <nav>
                  {tabs.map((label, i) => (
                    <button
                      key={label}
                      aria-pressed={i === tab}
                      onClick={() => {
                        setTab(i);
                        setSaved(false);
                        setError('');
                      }}
                    >
                      {(() => {
                        const Icon = tabIcons[i];
                        return <Icon size={19} aria-hidden />;
                      })()}{' '}
                      {label}
                    </button>
                  ))}
                </nav>
                <section key={tab} className="panel">
                  {tab === 0 && (
                    <>
                      <h2>Recent orders</h2>
                      {data.orders.length ? (
                        data.orders.map((o, i) => <Order order={o} key={i} />)
                      ) : (
                        <p>No orders on file yet.</p>
                      )}
                    </>
                  )}
                  {tab === 1 && (
                    <>
                      <h2>Prescriptions</h2>
                      {!data.prescriptions.length && <p>No prescriptions on file yet.</p>}
                      {data.prescriptions.map((rx, i) => (
                        <article key={i}>
                          <small>
                            {i === 0 ? 'Latest · ' : ''}
                            {date(rx.createdAt)}
                          </small>
                          {Object.entries({
                            single: '',
                            dv: 'Distance (DV)',
                            nv: 'Near (NV)',
                            pc: 'PC',
                          }).map(([kind, label]) => {
                            const eyes = [rx.rightEye[kind], rx.leftEye[kind]];
                            if (!eyes.some(Boolean)) return null;
                            const columns = eyes.some((v) => v?.add != null)
                              ? ['sph', 'cyl', 'axis', 'add', 'va']
                              : ['sph', 'cyl', 'axis', 'va'];
                            return (
                              <table key={kind}>
                                {label && (
                                  <caption className="text-left font-semibold">{label}</caption>
                                )}
                                <thead>
                                  <tr>
                                    <th>Eye</th>
                                    {columns.map((c) => (
                                      <th key={c}>{c.toUpperCase()}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {eyes.map((eye, j) => (
                                    <tr key={j}>
                                      <th>{j ? 'Left' : 'Right'}</th>
                                      {columns.map((k) => {
                                        const v = eye?.[k];
                                        const power =
                                          typeof v === 'number' &&
                                          ['sph', 'cyl', 'add'].includes(k);
                                        return (
                                          <td key={k}>
                                            {v == null
                                              ? '—'
                                              : power
                                                ? (v > 0 ? '+' : '') + v.toFixed(2)
                                                : String(v)}
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            );
                          })}
                          {rx.pd && <p>PD {rx.pd}</p>}
                        </article>
                      ))}
                    </>
                  )}
                  {tab === 2 && (
                    <>
                      <h2>Recent purchases</h2>
                      {!data.bills.length && <p>No purchases on file yet.</p>}
                      {data.bills.map((b, i) => (
                        <article key={b.billNumber}>
                          <small>
                            {i === 0 ? 'Last purchase · ' : ''}
                            {date(b.createdAt)}
                          </small>
                          <div className="pair">
                            <h3>Bill {b.billNumber}</h3>
                            <strong>{money(b.totalAmount)}</strong>
                          </div>
                          {b.items.map((item, j) => (
                            <p key={j}>
                              {item.description} × {item.quantity}
                            </p>
                          ))}
                          <strong className="tag">
                            {b.pendingAmount > 0 ? money(b.pendingAmount) + ' due' : 'Paid'}
                          </strong>
                        </article>
                      ))}
                    </>
                  )}
                  {tab === 3 && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const form = new FormData(e.currentTarget);
                        const fields = {
                          city: form.get('city'),
                          email: form.get('email'),
                          address: form.get('address'),
                        };
                        void run(async () => {
                          await call('me', 'PUT', session.session, fields);
                          await load(session);
                          setSaved(true);
                        });
                      }}
                    >
                      <h2>Contact details</h2>
                      <p>To change your name or mobile number, contact the shop.</p>
                      <label>
                        Email
                        <input
                          type="email"
                          name="email"
                          maxLength={254}
                          defaultValue={data.profile.email || ''}
                        />
                      </label>
                      <label>
                        City
                        <input name="city" maxLength={100} defaultValue={data.profile.city || ''} />
                      </label>
                      <label>
                        Address
                        <textarea
                          name="address"
                          maxLength={300}
                          defaultValue={data.profile.address || ''}
                        />
                      </label>
                      <button disabled={busy} className="solid">
                        Save changes
                      </button>
                      {saved && <p role="status">Profile saved.</p>}
                    </form>
                  )}
                </section>
                <footer>
                  <strong>{data.shop.name}</strong>
                  <p>{data.shop.address}</p>
                  {data.shop.phone && (
                    <a href={'tel:' + data.shop.phone.replace(/[^+0-9]/g, '')}>
                      <Phone size={16} /> {data.shop.phone}
                    </a>
                  )}
                </footer>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
