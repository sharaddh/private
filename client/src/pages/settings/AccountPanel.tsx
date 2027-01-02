import { useState, type FormEvent, type ReactNode } from 'react';
import {
  Sun,
  Moon,
  Monitor,
  Languages,
  MessageCircle,
  KeyRound,
  LogOut,
  ChevronDown,
  Store,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useTranslate } from '../../context/TranslateContext';
import { useToast } from '../../context/ToastContext';
import api from '../../api';
import { Input } from './FormField';

function Preference({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-4">
      <div className="flex items-center gap-3 text-sm font-medium">
        <span className="text-th-secondary">{icon}</span>
        {title}
      </div>
      <div
        role="group"
        aria-label={title}
        className="grid grid-cols-2 gap-1 bg-th-elevated p-1 rounded-lg sm:w-56 border border-th-border"
      >
        {children}
      </div>
    </div>
  );
}
const choice =
  'flex items-center justify-center gap-2 py-2 rounded-md text-sm font-semibold text-th-secondary hover:text-th-text aria-pressed:bg-th-text aria-pressed:text-th-base transition-colors';
function LanguageChoice({ value, toggle }: { value: string; toggle: () => void }) {
  return (
    <>
      {(['en', 'hi'] as const).map((code) => (
        <button
          key={code}
          lang={code}
          className={choice}
          aria-pressed={value === code}
          onClick={() => {
            if (value !== code) toggle();
          }}
        >
          {code === 'en' ? 'English' : 'हिन्दी'}
        </button>
      ))}
    </>
  );
}

export function PasswordEditor({
  target,
}: {
  target?: { branchId: string; ownerId: string; username: string; branchName: string };
}) {
  const { uiT } = useTranslate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  function reset() {
    setOpen(false);
    setError('');
    setShow(false);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (password.trim().length < 6)
      return setError(uiT('Use at least 6 characters.', 'कम से कम 6 अक्षर लिखें।'));
    if (password !== form.get('confirm'))
      return setError(uiT('Passwords do not match.', 'पासवर्ड मेल नहीं खाते।'));
    setSaving(true);
    const fallback = uiT(
      'Could not change password. Try again.',
      'पासवर्ड नहीं बदला। फिर से कोशिश करें।'
    );
    try {
      const res = target
        ? await api.put('/api/branches/' + target.branchId, {
            expectedOwnerId: target.ownerId,
            ownerPassword: password,
          })
        : await api.put('/api/auth/me', { password });
      if (!res.success) return setError(res.message || fallback);
      reset();
      toast.success(uiT('Password changed', 'पासवर्ड बदल गया'));
    } catch {
      setError(fallback);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div>
      <button
        disabled={saving}
        aria-expanded={open}
        onClick={() => (open ? reset() : setOpen(true))}
        aria-label={
          target ? uiT('Change password for ', 'पासवर्ड बदलें ') + target.username : undefined
        }
        className={
          target
            ? 'flex items-center gap-2 min-h-10 text-sm font-medium hover:underline'
            : 'flex items-center w-full gap-3 text-sm font-medium py-5 hover:underline'
        }
      >
        <KeyRound size={18} className="text-th-secondary" />
        {uiT('Change password', 'पासवर्ड बदलें')}
        <ChevronDown size={18} className={open ? 'ml-auto rotate-180' : 'ml-auto'} />
      </button>
      {open && (
        <form className="pb-5 space-y-4" onSubmit={save}>
          {target && (
            <p className="text-sm font-semibold">
              {target.branchName} · @{target.username}
            </p>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            {['password', 'confirm'].map((name, i) => (
              <Input
                key={name}
                name={name}
                required
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                label={
                  i
                    ? uiT('Confirm password', 'पासवर्ड दोहराएँ')
                    : uiT('New password', 'नया पासवर्ड')
                }
              />
            ))}
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-4 justify-between">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
              {uiT('Show passwords', 'पासवर्ड दिखाएँ')}
            </label>
            <button
              disabled={saving}
              className="bg-[#1ed760] rounded-lg text-black font-bold text-sm px-4 py-3 disabled:opacity-50"
            >
              {uiT('Save password', 'पासवर्ड सहेजें')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function AccountPanel({ onSignOut }: { onSignOut: () => void }) {
  const { user, isStaff, currentBranch } = useAuth();
  const { uiT, uiLang, toggleUiLang, lang, toggleLang } = useTranslate();
  const { dark, toggle } = useTheme();
  const name = user?.name?.trim() || user?.username;
  const initials = (name || currentBranch?.name || 'KMJ')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();
  return (
    <div className="space-y-4 text-th-text">
      <section className="settings-profile">
        <div
          aria-hidden="true"
          className="grid place-items-center shrink-0 w-12 h-12 bg-th-elevated text-th-text text-lg rounded-lg font-semibold"
        >
          {initials}
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight">
              {name || uiT('Owner name not set', 'मालिक का नाम दर्ज नहीं है')}
            </h2>
            <span className="settings-badge">
              {isStaff ? uiT('Staff', 'स्टाफ') : uiT('Owner', 'मालिक')}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-sm text-th-secondary">
            <span>
              {uiT('Signed in as', 'लॉगिन')} @{user?.username}
            </span>
            {currentBranch && (
              <span className="flex items-center gap-2">
                <Store size={14} />
                {currentBranch.name}
              </span>
            )}
          </div>
        </div>
      </section>
      <section className="rounded-lg bg-th-surface border border-th-border px-4 sm:px-6 pt-5 pb-1">
        <h2 className="font-semibold text-base">{uiT('Preferences', 'प्राथमिकताएँ')}</h2>
        <div className="divide-y divide-th-border">
          <Preference title={uiT('Appearance', 'थीम')} icon={<Monitor size={18} />}>
            {[false, true].map((mode) => (
              <button
                key={String(mode)}
                className={choice}
                aria-pressed={dark === mode}
                onClick={(e) => {
                  if (mode !== dark) toggle({ clientX: e.clientX, clientY: e.clientY });
                }}
              >
                {mode ? <Moon size={16} /> : <Sun size={16} />}
                {mode ? uiT('Dark', 'डार्क') : uiT('Light', 'लाइट')}
              </button>
            ))}
          </Preference>
          <Preference title={uiT('App language', 'ऐप की भाषा')} icon={<Languages size={18} />}>
            <LanguageChoice value={uiLang} toggle={toggleUiLang} />
          </Preference>
          <Preference
            title={uiT('WhatsApp language', 'WhatsApp की भाषा')}
            icon={<MessageCircle size={18} />}
          >
            <LanguageChoice value={lang} toggle={toggleLang} />
          </Preference>
        </div>
      </section>
      <section className="rounded-lg bg-th-surface border border-th-border px-4 sm:px-6 pt-5">
        <h2 className="font-semibold text-base">{uiT('Security', 'सुरक्षा')}</h2>
        <PasswordEditor />
        <div className="border-t border-th-border">
          <button
            onClick={onSignOut}
            className="flex items-center gap-3 text-sm font-semibold py-5 hover:underline"
          >
            <LogOut size={18} className="text-[#e74c3c]" />
            {uiT('Sign out', 'साइन आउट')}
          </button>
        </div>
      </section>
    </div>
  );
}
