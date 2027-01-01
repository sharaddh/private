import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Edit3, Save, X } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';

export type VisitSection = 'visits' | 'prescriptions' | 'orders' | 'bills';
export type VisitPanel = {
  key: VisitSection;
  label: string;
  title: ReactNode;
  edit?: () => void;
  content: ReactNode;
};

interface Props {
  initialSection?: VisitSection;
  heading: ReactNode;
  summary: ReactNode;
  panels: VisitPanel[];
  editVisit: () => void;
  editor: { title: ReactNode; fields: ReactNode; save: () => void; cancel: () => void } | null;
  busy: boolean;
  close: () => void;
}

export default function VisitDialog({
  initialSection,
  heading,
  summary,
  panels,
  editVisit,
  editor,
  busy,
  close,
}: Props) {
  const { uiT } = useTranslate();
  const [selected, setSelected] = useState<VisitSection | undefined>(initialSection);
  const active = panels.find((p) => p.key === selected) || panels[0];
  const dialog = useRef<HTMLDivElement>(null);
  const lastEdit = useRef<VisitSection | undefined>(undefined);
  const editing = !!editor;
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    const root = dialog.current;
    if (!root) return;
    const target = editing
      ? root.querySelector<HTMLElement>('[data-editor-title]')
      : root.querySelector<HTMLElement>('[data-edit="' + lastEdit.current + '"]');
    (target || root).focus({ preventScroll: true });
  }, [editing]);
  const editButton = (key: VisitSection, label: string, start: () => void) => (
    <button
      type="button"
      data-edit={key}
      title={uiT('Edit', 'संपादित करें') + ' · ' + label}
      onClick={() => {
        lastEdit.current = key;
        start();
      }}
      className="min-h-10 inline-flex items-center gap-1.5 rounded-lg text-sm px-2 font-medium text-th-secondary hover:bg-th-hover hover:text-th-text"
    >
      <Edit3 size={15} />
      {uiT('Edit', 'संपादित')}
    </button>
  );
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-sm p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !editor && !busy) close();
      }}
    >
      <div
        role="dialog"
        ref={dialog}
        tabIndex={-1}
        aria-modal="true"
        aria-label={uiT('Visit details', 'विज़िट विवरण')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            if (
              e.target instanceof HTMLElement &&
              e.target.matches('[role="combobox"][aria-expanded="true"]')
            )
              return;
            if (!busy) {
              if (editor) editor.cancel();
              else close();
            }
          }
          if (e.key !== 'Tab') return;
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled),input:not(:disabled),select,textarea,summary,a[href]'
            )
          ).filter((el) => el.getClientRects().length);
          const first = items[0],
            last = items[items.length - 1];
          if (
            e.shiftKey &&
            (document.activeElement === first ||
              document.activeElement === dialog.current ||
              document.activeElement?.hasAttribute('data-editor-title'))
          ) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }}
        className={
          'flex flex-col w-full max-h-[calc(100dvh-2rem)] bg-th-surface text-th-text rounded-xl shadow-2xl border border-th-border outline-none [overflow-wrap:anywhere] ' +
          (!editor && panels.length < 2
            ? 'max-w-2xl'
            : !editor && panels.length === 2
              ? 'max-w-5xl'
              : 'max-w-[1380px]')
        }
      >
        <header className="flex items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-th-border max-h-[32dvh] overflow-y-auto shrink-0">
          <div className="min-w-0 flex flex-1 flex-wrap items-center gap-x-5 gap-y-1">
            {heading}
          </div>
          {!editor && (
            <div className="flex gap-1 items-center">
              {editButton('visits', uiT('Visit', 'विज़िट'), editVisit)}
              <button
                aria-label={uiT('Close visit', 'बंद करें')}
                onClick={close}
                className="w-10 h-10 grid place-items-center rounded-lg bg-th-elevated hover:bg-th-hover"
              >
                <X size={19} />
              </button>
            </div>
          )}
        </header>
        {editor ? (
          <form
            className="flex flex-col min-h-0"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) editor.save();
            }}
          >
            <div data-editor-title tabIndex={-1} className="px-4 sm:px-6 pt-3 outline-none">
              {editor.title}
            </div>
            <div
              key="fields"
              className="px-4 sm:px-6 py-4 min-h-0 overflow-y-auto overscroll-contain [&_input]:min-w-0 [&_label]:normal-case [&_label]:tracking-normal [&_label]:text-xs [&_label]:font-medium"
            >
              {editor.fields}
            </div>
            <footer className="flex justify-end gap-2 px-4 sm:px-6 py-3 border-t border-th-border">
              <button
                type="button"
                disabled={busy}
                className="text-sm font-medium px-4 h-11 rounded-lg hover:bg-th-elevated"
                onClick={editor.cancel}
              >
                {uiT('Cancel', 'रद्द करें')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex gap-2 items-center text-sm bg-[#1ed760] text-black rounded-lg px-5 h-11 font-bold disabled:opacity-50"
              >
                <Save size={16} />
                {busy ? uiT('Saving…', 'सहेज रहे हैं…') : uiT('Save', 'सहेजें')}
              </button>
            </footer>
          </form>
        ) : (
          <>
            {panels.length > 1 && (
              <nav
                aria-label={uiT('Visit sections', 'विज़िट अनुभाग')}
                className="flex lg:hidden border-b border-th-border"
              >
                {panels.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => setSelected(p.key)}
                    aria-pressed={active?.key === p.key}
                    className="text-sm font-semibold min-h-11 flex-1 text-th-secondary aria-pressed:text-th-text border-b-2 border-transparent aria-pressed:border-[#1ed760]"
                  >
                    {p.label}
                  </button>
                ))}
              </nav>
            )}
            <div
              key={active?.key}
              className="customer-panel min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5"
            >
              {summary}
              {panels.length > 0 && (
                <div
                  className={
                    'grid gap-3 sm:gap-4 ' +
                    (panels.length === 3
                      ? 'lg:grid-cols-3'
                      : panels.length === 2
                        ? 'lg:grid-cols-2'
                        : '')
                  }
                >
                  {panels.map((p) => (
                    <section
                      key={p.key}
                      className={
                        'border border-th-border rounded-xl min-w-0 lg:flex flex-col ' +
                        (active.key === p.key ? 'flex' : 'hidden')
                      }
                    >
                      <div className="flex gap-1 justify-between items-center bg-th-elevated rounded-t-xl border-b border-th-border pl-3 pr-2 py-1.5">
                        {p.title}
                        {p.edit && editButton(p.key, p.label, p.edit)}
                      </div>
                      <div className="flex-1 flex flex-col p-3 xl:p-4 gap-3 text-sm">
                        {p.content}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
