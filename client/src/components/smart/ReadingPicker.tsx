import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Eraser } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';
import { readingOptions, type PowerKind } from '../../utils/powerOptions';

type Props = {
  kind: PowerKind;
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
  heading: string;
  near: boolean;
};

// The Rx table is also used inside the scrollable visit editor. Measure against
// the visible viewport so the menu stays usable above a phone's keyboard.
function position(input: HTMLInputElement, menu: HTMLDivElement) {
  const box = input.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;
  const menuWidth = Math.min(340, width - 16);
  const table = input.closest('table')?.getBoundingClientRect();
  let left = box.left + (box.width - menuWidth) / 2;
  if (table && table.width >= menuWidth)
    left = Math.max(table.left, Math.min(left, table.right - menuWidth));
  left = Math.min(Math.max(x + 8, left), x + width - menuWidth - 8);
  const below = y + height - box.bottom - 14;
  const above = box.top - y - 14;
  // Fit up to seven full rows, including the header, padding and grid gaps.
  const pitch = window.matchMedia('(min-width: 640px)').matches ? 44 : 48;
  const chrome = 55;
  const flip = above > below && below < chrome + 7 * pitch;
  const available = Math.max(0, flip ? above : below);
  const rows = Math.min(7, Math.floor((available - chrome) / pitch));
  const maxHeight = rows > 0 ? chrome + rows * pitch : available;
  Object.assign(menu.style, {
    left: left + 'px',
    width: menuWidth + 'px',
    maxHeight: maxHeight + 'px',
    visibility: box.bottom < y || box.top > y + height ? 'hidden' : 'visible',
    top: (flip ? box.top - 6 : box.bottom + 6) + 'px',
    transform: flip ? 'translateY(-100%)' : 'none',
  });
}

export default function ReadingPicker({ kind, value, onChange, ariaLabel, heading, near }: Props) {
  const { uiT } = useTranslate();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);
  const query = filtering ? value : '';
  const options = open ? readingOptions(kind, query, near) : [];
  const columns = kind === 'axis' ? 6 : 4;
  const zeroRow = options[0] === '0.00';
  const selected = options.findIndex((v) =>
    kind === 'va' ? v === value : !!value.trim() && Number(v) === Number(value)
  );

  useLayoutEffect(() => {
    if (!open) return;
    function align(event?: Event) {
      if (!menu.current || !input.current) return;
      if (event?.target instanceof Node && menu.current.contains(event.target)) return;
      position(input.current, menu.current);
    }
    align();
    const viewport = window.visualViewport;
    window.addEventListener('resize', align);
    window.addEventListener('scroll', align, true);
    viewport?.addEventListener('resize', align);
    viewport?.addEventListener('scroll', align);
    return () => {
      window.removeEventListener('resize', align);
      window.removeEventListener('scroll', align, true);
      viewport?.removeEventListener('resize', align);
      viewport?.removeEventListener('scroll', align);
    };
  }, [open]);

  useLayoutEffect(() => {
    const panel = list.current;
    if (!open || !panel) return;
    const index = active >= 0 ? active : filtering ? -1 : selected;
    const row = panel.children[index] as HTMLElement | undefined;
    if (!row) panel.scrollTop = 0;
    else if (row.offsetTop < panel.scrollTop) panel.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = row.offsetTop + row.offsetHeight - panel.clientHeight;
  }, [open, active, filtering, selected, query]);

  function show() {
    if (open) return;
    setFiltering(false);
    setActive(-1);
    setOpen(true);
    input.current?.select();
  }
  function choose(next: string) {
    onChange(next);
    setOpen(false);
    setActive(-1);
    input.current?.focus({ preventScroll: true });
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    const key = event.key;
    if (key === 'Escape' && open) {
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    } else if (key === 'Enter' && open) {
      event.preventDefault();
      if (options[active] !== undefined) choose(options[active]);
      else setOpen(false);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        show();
        return;
      }
      if (!options.length) return;
      if (active < 0) {
        setActive(!filtering && selected >= 0 ? selected : 0);
        return;
      }
      const step = key === 'ArrowDown' ? columns : -columns;
      const next = zeroRow && active === 0 && step > 0 ? 1 : active + step;
      setActive(Math.min(options.length - 1, Math.max(0, next)));
    } else if (open && active >= 0 && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      event.preventDefault();
      setActive(
        Math.max(0, Math.min(options.length - 1, active + (key === 'ArrowRight' ? 1 : -1)))
      );
    }
  }

  return (
    <div className="relative">
      <input
        ref={input}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && options[active] !== undefined ? listId + '-' + active : undefined
        }
        autoComplete="off"
        spellCheck={false}
        inputMode={kind === 'va' ? 'text' : kind === 'axis' ? 'numeric' : 'decimal'}
        value={value}
        placeholder="—"
        onFocus={show}
        onClick={show}
        onBlur={() => setOpen(false)}
        onKeyDown={keyDown}
        onChange={(e) => {
          setActive(-1);
          setFiltering(true);
          setOpen(true);
          onChange(e.target.value);
        }}
        className="h-11 sm:h-10 w-full min-w-0 rounded-md border border-th-border bg-th-surface px-0.5 xl:pr-4 text-center text-xs sm:text-sm font-medium text-th-text outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20"
      />
      <ChevronDown
        size={13}
        aria-hidden
        className={
          'pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-th-secondary ' +
          (value ? 'hidden xl:block ' : '') +
          (open ? 'rotate-180' : '')
        }
      />
      {open &&
        createPortal(
          <div
            ref={menu}
            onMouseDown={(e) => e.preventDefault()}
            className="fixed z-[110] flex flex-col overflow-hidden rounded-lg border border-th-border bg-th-surface text-th-text shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-th-border px-3 py-1 text-xs font-semibold">
              <span>{heading}</span>
              <button
                type="button"
                disabled={!value}
                tabIndex={-1}
                onClick={() => choose('')}
                className="inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-th-secondary hover:bg-th-hover disabled:opacity-40"
              >
                <Eraser size={14} />
                {uiT('Clear', 'हटाएँ')}
              </button>
            </div>
            <div
              ref={list}
              id={listId}
              role="listbox"
              aria-label={heading}
              className={
                'relative grid min-h-0 gap-1 overflow-y-auto overscroll-contain p-2 text-sm font-medium tabular-nums ' +
                (columns === 6 ? 'grid-cols-6' : 'grid-cols-4')
              }
            >
              {options.map((v, i) => (
                <div
                  key={v}
                  role="option"
                  id={listId + '-' + i}
                  aria-selected={selected === i}
                  onClick={() => choose(v)}
                  className={
                    'flex cursor-pointer items-center justify-center rounded-md min-h-11 sm:min-h-10 ' +
                    (zeroRow && i === 0 ? 'col-span-full ' : '') +
                    (active === i ? 'ring-2 ring-inset ring-th-accent ' : '') +
                    (selected === i
                      ? 'bg-[#1ed760] font-bold text-black'
                      : 'bg-th-elevated hover:bg-th-hover hover:ring-1 hover:ring-inset hover:ring-th-accent ' +
                        (v.startsWith('+') ? 'text-th-accent' : ''))
                  }
                >
                  {v}
                  {kind === 'axis' ? '°' : ''}
                </div>
              ))}
              {!options.length && (
                <p className="col-span-full p-2 text-sm text-th-secondary">
                  {uiT('No matches', 'कोई मेल नहीं')}
                </p>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
