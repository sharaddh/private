import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Loader2, Search, UserPlus, X } from 'lucide-react';
import { createCancelableGet } from '../api';
import { useTranslate } from '../context/TranslateContext';
import './directory-search.css';

interface Match {
  _id: string;
  name: string;
  mobile?: string;
  customerId?: string;
}

export default function HeaderSearch({ onAdd }: { onAdd: (query: string) => void }) {
  const { uiT } = useTranslate();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<Match[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(-1);
  const query = value.trim();
  const visible = open && !!query;
  const active = matches[index];

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let abort: (() => void) | undefined;
    const timer = setTimeout(async () => {
      const request = createCancelableGet<Match[] | { data: Match[] }>(
        '/api/customers?search=' + encodeURIComponent(query) + '&limit=12'
      );
      abort = request.abort;
      try {
        const res = await request.promise;
        if (cancelled) return;
        const rows = Array.isArray(res.data) ? res.data : res.data?.data;
        if (!res.success || !Array.isArray(rows)) {
          setFailed(true);
          return;
        }
        setMatches(rows);
        setIndex(rows.length ? 0 : -1);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      abort?.();
    };
  }, [query, visible]);

  useEffect(() => {
    if (active && visible)
      document.getElementById('header-match-' + index)?.scrollIntoView({ block: 'nearest' });
  }, [active, index, visible]);

  function search(text: string) {
    setValue(text);
    if (visible && text.trim() === query) return;
    setMatches([]);
    setIndex(-1);
    setFailed(false);
    setLoading(!!text.trim());
    setOpen(!!text.trim());
  }
  function add() {
    setOpen(false);
    onAdd(query);
  }
  function select(row: Match) {
    setOpen(false);
    navigate('/customers/' + row._id);
  }
  const addLabel = uiT('Add New Customer', 'नया ग्राहक जोड़ें');
  return (
    <div
      className="relative mx-2 flex min-w-0 max-w-2xl flex-1 items-center gap-2 sm:mx-4 sm:gap-3"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <div className="directory-search header-search">
        {visible && loading ? (
          <Loader2 size={17} className="animate-spin shrink-0" />
        ) : (
          <Search size={17} className="shrink-0" />
        )}
        <input
          ref={input}
          id="header-search"
          role="combobox"
          aria-expanded={visible}
          aria-autocomplete="list"
          aria-controls={visible ? 'header-matches' : undefined}
          aria-activedescendant={visible && active ? 'header-match-' + index : undefined}
          aria-label={uiT('Search customers', 'ग्राहक खोजें')}
          placeholder={uiT('Name, phone or ID', 'नाम, फोन या आईडी')}
          autoComplete="off"
          enterKeyHint="search"
          value={value}
          onFocus={() => search(value)}
          onClick={() => {
            if (!visible) search(value);
          }}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') {
              if (visible) setOpen(false);
              else search('');
              return;
            }
            if (!visible) {
              if (e.key === 'ArrowDown' || e.key === 'Enter') search(value);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (active) select(active);
              else if (!loading && !failed) add();
            }
            if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setIndex(
                (index + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
              );
            }
          }}
        />
        {value ? (
          <button
            type="button"
            aria-label={uiT('Clear search', 'खोज हटाएं')}
            onClick={() => {
              input.current?.focus();
              search('');
            }}
          >
            <X size={16} />
          </button>
        ) : (
          <kbd aria-hidden>{/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
        )}
      </div>
      {visible && (
        <div
          className="absolute -left-12 -right-2 top-full z-50 mt-2 flex max-h-[min(25rem,60dvh)] flex-col overflow-hidden rounded-xl border border-th-border bg-th-surface shadow-xl sm:inset-x-0"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div
            id="header-matches"
            role="listbox"
            aria-label={uiT('Customers', 'ग्राहक')}
            aria-busy={loading}
            className="min-h-0 overflow-y-auto overscroll-contain"
          >
            {matches.map((row, i) => (
              <div
                key={row._id}
                role="option"
                id={'header-match-' + i}
                aria-selected={index === i}
                onClick={() => select(row)}
                className="flex cursor-pointer items-center gap-3 border-b border-th-border px-3 py-2.5 last:border-0 hover:bg-th-hover aria-selected:bg-th-hover"
              >
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-th-border bg-th-surface text-sm font-semibold text-th-text"
                >
                  {row.name?.[0]?.toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-th-text">{row.name}</p>
                  <p className="truncate text-xs tabular-nums text-th-secondary">
                    {[row.mobile, row.customerId].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <ChevronRight size={16} className="text-th-secondary" />
              </div>
            ))}
          </div>
          {!matches.length && (
            <p role="status" className="py-5 text-center text-sm text-th-secondary">
              {loading
                ? uiT('Searching…', 'खोज रहे हैं…')
                : failed
                  ? uiT('Search failed. Try again.', 'खोज विफल रही। फिर कोशिश करें।')
                  : uiT('No customer found', 'कोई ग्राहक नहीं मिला')}
            </p>
          )}
          {!loading && !failed && (
            <button
              type="button"
              onClick={add}
              className="flex min-h-11 shrink-0 items-center gap-2 border-t border-th-border bg-th-elevated px-4 text-sm font-semibold text-th-text hover:bg-th-hover"
            >
              <UserPlus size={16} />
              {addLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
