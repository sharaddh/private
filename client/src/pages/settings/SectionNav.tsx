import type { ReactNode } from 'react';
import { useTranslate } from '../../context/TranslateContext';
interface Section {
  id: string;
  label: string;
  icon: ReactNode;
}
export default function SectionNav({
  sections,
  activeSection,
  onSectionClick,
}: {
  sections: Section[];
  activeSection: string;
  onSectionClick: (id: string) => void;
}) {
  const { uiT } = useTranslate();
  const groups = [
    [uiT('Personal', 'व्यक्तिगत'), ['account']],
    [uiT('Business', 'व्यवसाय'), ['branches', 'staff', 'portal', 'whatsapp']],
    [uiT('Catalogue', 'कैटलॉग'), ['frames', 'lenses', 'accessories']],
  ] as const;
  const label = uiT('Settings section', 'सेटिंग्स अनुभाग');
  return (
    <nav
      aria-label={label}
      className="lg:sticky lg:top-4 lg:rounded-xl lg:border lg:border-th-border lg:bg-th-surface lg:p-2"
    >
      <select
        aria-label={label}
        className="lg:hidden w-full bg-th-surface rounded-lg border border-th-border text-th-text p-3 font-semibold"
        value={activeSection}
        onChange={(e) => onSectionClick(e.target.value)}
      >
        {groups.map(([title, ids]) => (
          <optgroup key={title} label={title}>
            {sections
              .filter((s) => ids.some((id) => s.id === id))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {groups.map(([title, ids]) => (
        <div key={title} className="hidden lg:block mb-2">
          <h2 className="px-3 pb-2 pt-3 uppercase text-[11px] tracking-widest font-bold text-th-secondary">
            {title}
          </h2>
          {sections
            .filter((s) => ids.some((id) => s.id === id))
            .map((s) => (
              <button
                key={s.id}
                aria-current={activeSection === s.id ? 'page' : undefined}
                onClick={() => onSectionClick(s.id)}
                className="flex w-full items-center gap-3 text-sm font-medium py-3 px-3 rounded-lg text-th-secondary hover:bg-th-hover aria-[current=page]:bg-[#1ed760]/10 aria-[current=page]:text-[rgb(var(--accent-text))] aria-[current=page]:font-bold"
              >
                {s.icon}
                {s.label}
              </button>
            ))}
        </div>
      ))}
    </nav>
  );
}
