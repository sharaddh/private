import { Store } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTranslate } from '../../context/TranslateContext';

export default function SettingsHeader({
  onSwitchBranch,
}: {
  onSwitchBranch: (id: string) => void;
}) {
  const { currentBranch, branches, isStaff } = useAuth();
  const { uiT } = useTranslate();
  return (
    <header className="flex items-center justify-between gap-3 mb-4 pt-2">
      <h1 className="text-2xl font-bold tracking-tight text-th-text">
        {uiT('Settings', 'सेटिंग्स')}
      </h1>
      {currentBranch && (isStaff || branches.length === 1) && (
        <span className="flex min-w-0 items-center gap-2 text-sm text-th-secondary">
          <Store size={16} className="shrink-0" />
          <span className="truncate">{currentBranch.name}</span>
        </span>
      )}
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
