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
    <nav aria-label={label} className="settings-nav">
      {groups.map(([title, ids]) => (
        <div key={title}>
          <h2>{title}</h2>
          {sections
            .filter((s) => ids.some((id) => s.id === id))
            .map((s) => (
              <button
                key={s.id}
                aria-current={activeSection === s.id ? 'page' : undefined}
                onClick={() => onSectionClick(s.id)}
              >
                {s.icon}
                <span>{s.label}</span>
              </button>
            ))}
        </div>
      ))}
    </nav>
  );
}
