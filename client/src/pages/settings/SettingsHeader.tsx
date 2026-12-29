import { Store } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTranslate } from '../../context/TranslateContext';

export default function SettingsHeader({
  title,
  onSwitchBranch,
}: {
  title: string;
  onSwitchBranch: (id: string) => void;
}) {
  const { currentBranch, branches, isStaff } = useAuth();
  const { uiT } = useTranslate();
  return (
    <header className="flex items-center justify-between gap-3 mb-4 lg:mb-6 pt-3">
      <h1 className="text-2xl font-bold tracking-tight text-th-text">
        {uiT('Settings', 'सेटिंग्स')}
        <span className="hidden lg:inline">
          <span className="mx-3 font-normal text-th-muted">/</span>
          {title}
        </span>
      </h1>
      {!isStaff && branches.length > 1 && (
        <label className="flex items-center gap-2 max-w-[58%] rounded-lg bg-th-surface border border-th-border text-th-text px-3">
          <Store size={16} className="shrink-0" />
          <select
            aria-label={uiT('Current branch', 'वर्तमान शाखा')}
            className="min-w-0 truncate text-sm bg-th-surface py-3"
            value={currentBranch?._id ?? ''}
            onChange={(e) => onSwitchBranch(e.target.value)}
          >
            {branches.map((b) => (
              <option key={b._id} value={b._id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </header>
  );
}
