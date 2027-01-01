import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import "./date-filter.css";

interface Preset {
  label: string;
  active: boolean;
  select: () => void;
}
export interface DateFilterProps {
  label: string;
  startDate: string;
  endDate: string;
  today: string;
  onChange: (start: string, end: string) => void;
  onAll?: () => void;
  className?: string;
  presets?: Preset[];
  allowOpenRange?: boolean;
  translate?: (english: string, hindi: string) => string;
}
const english = (text: string) => text;
function offset(day: string, days: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export default function DateFilter({
  label,
  startDate,
  endDate,
  today,
  onChange,
  onAll,
  className = "",
  presets,
  allowOpenRange,
  translate: t = english,
}: DateFilterProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<[string, string] | null>(null);
  const open = !!draft;
  const [start, end] = draft ?? [startDate, endDate];
  const invalid = !!(start && end && end < start);
  const canApply =
    !invalid && (allowOpenRange ? !!(start || end) : !!(start && end));

  function close() {
    setDraft(null);
    trigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const button = trigger.current,
      box = panel.current;
    if (!open || !button || !box) return;
    function place() {
      if (!button || !box) return;
      const rect = button.getBoundingClientRect();
      const gap = 8;
      const below = window.innerHeight - rect.bottom - gap * 2;
      const above = rect.top - gap * 2;
      const flip = below < box.scrollHeight && above > below;
      const height = Math.min(
        window.innerHeight - gap * 2,
        Math.max(160, flip ? above : below),
      );
      box.style.maxHeight = height + "px";
      box.style.left =
        Math.max(
          gap,
          Math.min(
            rect.right - box.offsetWidth,
            window.innerWidth - box.offsetWidth - gap,
          ),
        ) + "px";
      const top = flip ? rect.top - box.offsetHeight - gap : rect.bottom + gap;
      box.style.top =
        Math.max(
          gap,
          Math.min(top, window.innerHeight - box.offsetHeight - gap),
        ) + "px";
    }
    function outside(event: Event) {
      const target = event.target as Node;
      if (!box?.contains(target) && !button?.contains(target)) setDraft(null);
    }
    place();
    box.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(button);
    observer.observe(box);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  function preset(label: string, from: string, to = today): Preset {
    return {
      label,
      active: startDate === from && endDate === to,
      select: () => onChange(from, to),
    };
  }
  const yesterday = offset(today, -1);
  const options = presets ?? [
    preset(t("Today", "आज"), today),
    preset(t("Yesterday", "कल"), yesterday, yesterday),
    preset(
      t("This Week", "इस सप्ताह"),
      offset(today, -((new Date(today).getUTCDay() + 6) % 7)),
    ),
    preset(t("This Month", "इस महीने"), today.slice(0, 8) + "01"),
    preset(t("Last 7 Days", "पिछले 7 दिन"), offset(today, -6)),
    preset(t("Last 30 Days", "पिछले 30 दिन"), offset(today, -29)),
    ...(onAll
      ? [
          {
            label: t("All dates", "सभी तारीख"),
            active: !startDate && !endDate,
            select: onAll,
          },
        ]
      : []),
  ];
  const current = options.find((option) => option.active);
  const title = t("Filter by date", "तारीख से फ़िल्टर करें");
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={"date-filter-trigger " + className}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        title={title}
        onClick={() => setDraft(open ? null : [startDate, endDate])}
      >
        <CalendarDays size={16} aria-hidden />
        <span>{label}</span>
        <ChevronDown size={15} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={title}
            tabIndex={-1}
            id={id}
            className="date-filter-panel"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                close();
              }
            }}
          >
            <header>
              <strong>{title}</strong>
              <button
                type="button"
                aria-label={t("Close", "बंद करें")}
                onClick={close}
              >
                <X size={17} />
              </button>
            </header>
            <div className="date-filter-presets">
              {options.map((option) => (
                <button
                  type="button"
                  key={option.label}
                  aria-pressed={current === option}
                  onClick={() => {
                    option.select();
                    close();
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (canApply) {
                  onChange(start, end);
                  close();
                }
              }}
            >
              <div className="date-filter-fields">
                <label>
                  {t("Start date", "प्रारंभ तिथि")}
                  <input
                    type="date"
                    value={start}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraft([
                        value,
                        !allowOpenRange &&
                        (!end || start === end || value > end)
                          ? value
                          : end,
                      ]);
                    }}
                  />
                </label>
                <label>
                  {t("End date", "अंतिम तिथि")}
                  <input
                    type="date"
                    value={end}
                    onChange={(e) =>
                      setDraft([
                        !allowOpenRange && !start ? e.target.value : start,
                        e.target.value,
                      ])
                    }
                  />
                </label>
              </div>
              {invalid && (
                <p role="alert">
                  {t(
                    "End date must be on or after the start date.",
                    "अंतिम तिथि जाँचें।",
                  )}
                </p>
              )}
              <footer>
                {!presets && (
                  <>
                    <button
                      type="button"
                      aria-label={t("Previous period", "पिछली अवधि")}
                      disabled={!start || !end || invalid}
                      onClick={() =>
                        setDraft([offset(start, -1), offset(end, -1)])
                      }
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <button
                      type="button"
                      aria-label={t("Next period", "अगली अवधि")}
                      disabled={!start || !end || invalid || end >= today}
                      onClick={() =>
                        setDraft([offset(start, 1), offset(end, 1)])
                      }
                    >
                      <ChevronRight size={17} />
                    </button>
                  </>
                )}
                <button type="submit" disabled={!canApply}>
                  {t("Apply", "लागू करें")}
                </button>
              </footer>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
