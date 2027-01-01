import { type ReactNode } from 'react';

interface SectionCardProps {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  id?: string;
}

export default function SectionCard({
  icon,
  title,
  subtitle,
  children,
  className = '',
  id,
}: SectionCardProps) {
  return (
    <section
      id={id}
      className={`bg-th-surface rounded-lg border border-th-border p-4 sm:p-5 ${className}`}
    >
      {(icon || title) && (
        <div className="flex items-center gap-3 mb-4 pb-4 border-b border-th-border">
          {icon && (
            <div className="w-9 h-9 rounded-lg bg-th-elevated flex items-center justify-center text-[rgb(var(--accent-text))] shrink-0">
              {icon}
            </div>
          )}
          <div>
            <h3 className="text-base font-bold text-th-text">{title}</h3>
            {subtitle && <p className="text-[13px] text-th-secondary mt-0.5">{subtitle}</p>}
          </div>
        </div>
      )}
      {children}
    </section>
  );
}
