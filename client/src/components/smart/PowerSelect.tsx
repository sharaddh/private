import SmartSuggestInput from './SmartSuggestInput';
import { OPTIONS, filterPowerOptions, type PowerKind } from '../../utils/powerOptions';
export type { PowerKind } from '../../utils/powerOptions';

interface PowerSelectProps {
  kind: PowerKind;
  value: string;
  onChange: (value: string) => void;
  onEdit?: () => void;
  className?: string;
  containerClassName?: string;
  dropdownClassName?: string;
  placeholder?: string;
  ariaLabel?: string;
  maxSuggestions?: number;
}

export default function PowerSelect({
  kind,
  value,
  onChange,
  onEdit,
  className = 'w-full rounded-md border border-th-border bg-th-elevated px-2 py-2 text-center text-sm font-medium text-th-text placeholder-th-secondary transition-all focus:border-th-accent focus:outline-none focus:ring-2 focus:ring-th-accent/20',
  containerClassName = '',
  dropdownClassName = '',
  placeholder = '-',
  ariaLabel,
  maxSuggestions = 120,
}: PowerSelectProps) {
  const options = OPTIONS[kind];
  const numeric = kind !== 'va';

  function handleChange(next: string) {
    onEdit?.();
    onChange(next);
  }

  return (
    <SmartSuggestInput
      value={value}
      onChange={handleChange}
      suggestions={options}
      filterOptions={(query, list) => filterPowerOptions(kind, query, list)}
      showOnEmpty
      maxSuggestions={maxSuggestions}
      inputMode={numeric ? 'decimal' : 'text'}
      placeholder={placeholder}
      aria-label={ariaLabel}
      spellCheck={false}
      className={className}
      containerClassName={containerClassName}
      dropdownClassName={dropdownClassName}
    />
  );
}
