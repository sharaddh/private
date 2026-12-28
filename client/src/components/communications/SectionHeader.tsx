import { RefreshCw } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';

interface Props {
  title: string;
  description: string;
  loading: boolean;
  onReload: () => void;
  error: string;
  children?: React.ReactNode;
}
export default function SectionHeader({
  title,
  description,
  loading,
  onReload,
  error,
  children,
}: Props) {
  const { uiT: t } = useTranslate();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-secondary btn-sm" disabled={loading} onClick={onReload}>
            <RefreshCw
              size={16}
              className={loading ? 'motion-safe:animate-spin' : ''}
              aria-hidden
            />
            {error ? t('Try again', 'फिर कोशिश करें') : t('Refresh', 'रीफ़्रेश')}
          </button>
          {children}
        </div>
      </div>
      {error ? (
        <p role="alert" className="wa-panel p-4 text-sm text-th-warning">
          {error}
        </p>
      ) : (
        <p className="text-sm text-th-secondary">{description}</p>
      )}
      {loading && (
        <p role="status" className="text-sm text-th-secondary">
          {t('Loading…', 'लोड हो रहा है…')}
        </p>
      )}
    </div>
  );
}
