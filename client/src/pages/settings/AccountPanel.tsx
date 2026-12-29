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
  Glasses,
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
  'flex items-center justify-center gap-2 py-2 rounded-md text-sm font-semibold text-th-secondary hover:text-th-text aria-pressed:bg-th-surface aria-pressed:text-[rgb(var(--accent-text))] aria-pressed:shadow-sm transition-colors';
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

function PasswordEditor() {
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
      const res = await api.put('/api/auth/me', { password });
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
        className="flex items-center w-full gap-3 text-sm font-medium py-5 hover:underline"
      >
        <KeyRound size={18} className="text-th-secondary" />
        {uiT('Change password', 'पासवर्ड बदलें')}
        <ChevronDown size={18} className={open ? 'ml-auto rotate-180' : 'ml-auto'} />
      </button>
      {open && (
        <form className="pb-5 space-y-4" onSubmit={save}>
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
            <p role="alert" className="text-sm text-th-text">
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
  const name = isStaff
    ? user?.name?.trim() || user?.username
    : currentBranch?.settings?.ownerName?.trim();
  const initials = (name || currentBranch?.name || 'KMJ')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();
  return (
    <div className="space-y-4 text-th-text">
      <section className="relative isolate overflow-hidden flex items-center gap-4 sm:gap-5 bg-th-surface rounded-xl border border-th-border p-4 sm:p-7">
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-l from-[#1ed760]/15 to-transparent"
        />
        <Glasses
          aria-hidden="true"
          strokeWidth={1.1}
          size={180}
          className="hidden sm:block absolute -right-2 -top-8 -rotate-12 -z-10 text-[rgb(var(--accent-text))] opacity-[0.14]"
        />
        <div
          aria-hidden="true"
          className="grid place-items-center shrink-0 w-14 h-14 sm:w-16 sm:h-16 bg-[#104934] text-[#bcf8d4] text-xl rounded-xl font-bold"
        >
          {initials}
        </div>
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
              {name || uiT('Owner name not set', 'मालिक का नाम दर्ज नहीं है')}
            </h2>
            <span className="bg-[#1ed760]/10 text-[rgb(var(--accent-text))] px-2 py-1 rounded-md text-xs font-bold">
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
      <section className="rounded-xl bg-th-surface border border-th-border px-4 sm:px-6 pt-5 pb-1">
        <h2 className="font-bold text-lg">{uiT('Preferences', 'प्राथमिकताएँ')}</h2>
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
      <section className="rounded-xl bg-th-surface border border-th-border px-4 sm:px-6 pt-5">
        <h2 className="font-bold text-lg">{uiT('Security', 'सुरक्षा')}</h2>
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
