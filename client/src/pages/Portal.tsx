import { PortalHome, Help } from '../components/PortalHome';
import { useEffect, useState } from 'react';
import {
  House,
  Settings,
  MessageSquareText,
  ClipboardCheck,
  ShoppingBag,
  FlaskConical,
  Glasses,
  Eye,
  EyeOff,
  LogOut,
  RefreshCw,
  Check,
} from 'lucide-react';
import PortalScene from '../components/PortalScene';
import { ArrowRight, Package, ScanEye, ReceiptText, KeyRound } from 'lucide-react';
import './portal.css';

type EyeValues = Record<string, string | number | null>;
export type Data = {
  enquiries: { id: string; message: string; reply: string | null; createdAt: string }[];
  profile: { name: string; city: string | null; email: string | null; address: string | null };
  shop: { name: string; address: string; phone: string };
  orders: {
    orderNumber?: string;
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
  offer: { banner: string | null; title: string; message: string; expiresAt: string } | null;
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
const stepIcons = [ClipboardCheck, FlaskConical, Glasses, ShoppingBag];
const tabIcons = [House, Package, ScanEye, ReceiptText, MessageSquareText, Settings];
const tabs = ['Home', 'Orders', 'Prescription', 'Purchases', 'Help', 'Settings'];
const stages = ['Ordered', 'In Lab', 'Ready', 'Delivered'];

class Expired extends Error {}
async function call<T>(path: string, method: string, token = '', body?: object): Promise<T> {
  const res = await fetch((import.meta.env.VITE_API_URL || '') + '/api/portal/' + path, {
    method,
    cache: 'no-store',
    credentials: 'include',
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(path === 'session' ? { 'X-Portal-Restore': '1' } : {}),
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
        <small>
          {o.orderNumber && o.orderNumber + ' · '}
          {date(o.createdAt)}
        </small>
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
              {(() => {
                const Icon = stepIcons[i];
                return <Icon size={21} aria-hidden />;
              })()}
              <b>{s}</b>
              <span aria-hidden="true">{i < step ? <Check size={15} /> : i + 1}</span>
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
  const [available, setAvailable] = useState(false);
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [wait, setWait] = useState(0);
  useEffect(() => {
    let active = true;
    void call<{ enabled: boolean }>('otp', 'GET')
      .then((r) => {
        if (active) {
          setAvailable(r.enabled);
          setOtp(r.enabled && !link);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(!link);
  useEffect(() => {
    if (link) return;
    let active = true;
    void call<Session | null>('session', 'GET')
      .then(async (saved) => {
        if (!active || !saved) return;
        await load(saved);
        if (active) setSession(saved);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [link]);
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
    const timer = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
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
    setData({ ...result, enquiries: result.enquiries ?? [] });
  }
  function go(i: number) {
    setTab(i);
    setError('');
    setSaved(false);
    document.querySelector('.kmj-portal')?.scrollTo(0, 0);
  }
  function logout() {
    if (!session || busy) return;
    void run(async () => {
      await call('logout', 'POST', session.session);
      setSession(null);
      setData(null);
      setError('');
      setSaved(false);
      setEnded(true);
      document.querySelector('.kmj-portal')?.scrollTo(0, 0);
    });
  }
  return (
    <div className={session ? 'kmj-portal account' : 'kmj-portal welcome'}>
      <main>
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
                  if (otp && !challenge) {
                    const response = await call<{ challenge: string }>('otp/request', 'POST', '', {
                      name: form.get('name'),
                      mobile: form.get('mobile'),
                    });
                    setChallenge(response.challenge);
                    setWait(60);
                    return;
                  }
                  const s = otp
                    ? await call<Session>('otp/verify', 'POST', '', {
                        challenge,
                        code: form.get('otp'),
                      })
                    : await call<Session>('login', 'POST', '', {
                        name: form.get('name'),
                        pin: form.get('pin'),
                        link: legacy ? link : form.get('code'),
                      });
                  setChallenge('');
                  setMobile('');
                  setOtp(available);
                  go(0);
                  setShow(false);
                  setEnded(false);
                  setSession(s);
                  await load(s);
                });
              }}
            >
              <h2>Sign in</h2>
              {!legacy && (
                <p>You’ll stay signed in for three months. Sign out on shared devices.</p>
              )}
              {ended && <p role="status">Signed out. You can sign in again here.</p>}
              {available && !legacy && (
                <div className="login-options" role="group" aria-label="Sign-in method">
                  {[false, true].map((method) => (
                    <button
                      key={String(method)}
                      type="button"
                      disabled={busy}
                      aria-pressed={otp === method}
                      onClick={() => {
                        setError('');
                        if (!method) {
                          setChallenge('');
                          setMobile('');
                        }
                        setOtp(method);
                      }}
                    >
                      {method ? 'WhatsApp code' : 'Personal code'}
                    </button>
                  ))}
                </div>
              )}
              <label>
                Full name
                <input
                  name="name"
                  readOnly={otp && !!challenge}
                  required
                  autoComplete="username"
                  maxLength={200}
                  placeholder="As printed on your bill"
                />
              </label>
              {otp ? (
                <>
                  <label>
                    Registered mobile number
                    <input
                      type="tel"
                      name="mobile"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      required
                      autoComplete="tel"
                      minLength={8}
                      maxLength={24}
                      placeholder="10 digits or include country code"
                      readOnly={!!challenge}
                    />
                  </label>
                  {challenge ? (
                    <>
                      <p role="status">
                        If this number is eligible, a six-digit WhatsApp code will arrive shortly.
                        It expires in five minutes.
                      </p>
                      <label>
                        WhatsApp code
                        <input
                          name="otp"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          required
                          pattern="[0-9]{6}"
                          maxLength={6}
                          placeholder="6 digits"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || wait > 0}
                        onClick={() => {
                          setError('');
                          setChallenge('');
                        }}
                      >
                        {wait ? 'Request again in ' + wait + 's' : 'Change number or request again'}
                      </button>
                    </>
                  ) : (
                    <p>
                      Use your registered WhatsApp number. If you share a number or haven’t opted
                      in, ask the store for a personal code.
                    </p>
                  )}
                </>
              ) : (
                <>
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
                </>
              )}
              {error && <p role="alert">{error}</p>}
              <button disabled={busy} className="solid">
                {otp && !challenge
                  ? busy
                    ? 'Requesting…'
                    : 'Send WhatsApp code'
                  : busy
                    ? 'Signing in…'
                    : 'Sign in'}
                <ArrowRight size={19} />
              </button>
              {otp ? null : legacy ? (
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
            <div className="salute">
              <button className="avatar" aria-label="Open profile settings" onClick={() => go(5)}>
                {data?.profile.name.trim().charAt(0).toUpperCase() || '•'}
              </button>
              <div>
                <h1>
                  {data ? 'Hello, ' + data.profile.name.trim().split(/\s+/)[0] : 'My account'}
                </h1>
                <small>
                  {new Date().toLocaleDateString('en-IN', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'short',
                    timeZone: 'Asia/Kolkata',
                  })}
                </small>
              </div>
              <button
                aria-label="Refresh"
                title="Refresh"
                className="reload"
                disabled={busy}
                onClick={() => run(() => load(session))}
              >
                <RefreshCw size={19} />
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            {!data && busy && <p role="status">Loading your profile…</p>}
            {!data && !busy && <button onClick={logout}>Sign out</button>}
            {data && (
              <>
                <nav aria-label="Customer navigation">
                  {tabs.map((label, i) => (
                    <button
                      aria-label={label}
                      title={label}
                      key={label}
                      aria-pressed={i === tab}
                      onClick={() => go(i)}
                    >
                      {(() => {
                        const Icon = tabIcons[i];
                        return <Icon size={19} aria-hidden />;
                      })()}{' '}
                      <span>{label}</span>
                    </button>
                  ))}
                </nav>
                <section key={tab} className="panel">
                  {tab === 0 && <PortalHome data={data} go={go} />}
                  {tab === 4 && (
                    <Help
                      data={data}
                      busy={busy}
                      ask={(message) =>
                        run(async () => {
                          const sent = await call<Data['enquiries'][number]>(
                            'enquiries',
                            'POST',
                            session.session,
                            { message }
                          );
                          setData(
                            (prev) =>
                              prev && { ...prev, enquiries: [sent, ...prev.enquiries].slice(0, 20) }
                          );
                        })
                      }
                    />
                  )}
                  {tab === 1 && (
                    <>
                      <h2>Recent orders</h2>
                      {data.orders.length ? (
                        data.orders.map((o, i) => <Order order={o} key={i} />)
                      ) : (
                        <p>No orders on file yet.</p>
                      )}
                    </>
                  )}
                  {tab === 2 && (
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
                  {tab === 3 && (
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
                  {tab === 5 && (
                    <>
                      <h2>Settings</h2>
                      <article className="settings-brand">
                        <div>
                          <Glasses size={28} /> KMJ Optical
                        </div>
                        <p>
                          {data.profile.name} · {data.shop.name}
                        </p>
                        <button onClick={logout}>
                          <LogOut size={16} /> Sign out
                        </button>
                      </article>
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
                          <input
                            name="city"
                            maxLength={100}
                            defaultValue={data.profile.city || ''}
                          />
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
                    </>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
