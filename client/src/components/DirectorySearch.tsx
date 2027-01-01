import { useRef, type KeyboardEventHandler } from 'react';
import { Search, Loader2, X } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import './directory-search.css';
interface Props {
  value: string;
  label: string;
  placeholder: string;
  busy: boolean;
  onChange: (value: string) => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}
export default function DirectorySearch({
  value,
  label,
  placeholder,
  busy,
  onChange,
  onKeyDown,
}: Props) {
  const searchInput = useRef<HTMLInputElement>(null);
  const { uiT } = useTranslate();
  return (
    <div className="directory-search" role="search">
      {busy ? (
        <Loader2 size={20} className="animate-spin" aria-hidden />
      ) : (
        <Search size={20} aria-hidden />
      )}
      <input
        id="directory-search"
        ref={searchInput}
        type="text"
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        value={value}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') onChange('');
          else onKeyDown?.(e);
        }}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      />
      {value ? (
        <button
          type="button"
          aria-label={uiT('Clear search', 'खोज हटाएं')}
          onClick={() => {
            onChange('');
            searchInput.current?.focus();
          }}
        >
          <X size={18} />
        </button>
      ) : (
        <kbd aria-hidden>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
      )}
    </div>
  );
}
