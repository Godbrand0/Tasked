"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  /** Secondary text shown beside the label in the menu. */
  hint?: string;
  disabled?: boolean;
}

/**
 * Dropdown with a styled menu, used in place of the browser's <select>.
 * Keyboard: arrows, Home/End, Enter/Space, Escape, Tab and type-to-jump.
 */
export default function Select<T extends string | number>({ label, value, options, onChange, variant = "field" }: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  variant?: "pill" | "field";
}) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState({ up: false, right: false });
  const selected = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function show() {
    const box = rootRef.current?.getBoundingClientRect();
    if (box) {
      const below = window.innerHeight - box.bottom;
      setPlace({ up: below < 300 && box.top > below, right: box.left + 260 > window.innerWidth });
    }
    setActive(Math.max(0, options.findIndex(o => o.value === value)));
    setOpen(true);
  }

  function choose(i: number) {
    const option = options[i];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
  }

  // Next enabled option from `from`, walking in `step` direction.
  function seek(from: number, step: 1 | -1) {
    for (let i = from; i >= 0 && i < options.length; i += step) {
      if (!options[i].disabled) return setActive(i);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
    else if (e.key === "ArrowDown") { e.preventDefault(); seek(active + 1, 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); seek(active - 1, -1); }
    else if (e.key === "Home") { e.preventDefault(); seek(0, 1); }
    else if (e.key === "End") { e.preventDefault(); seek(options.length - 1, -1); }
    else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const hit = options.findIndex(o => !o.disabled && o.label.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  }

  return (
    <div ref={rootRef} className="select" data-variant={variant}>
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        className="select-trigger"
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span>{selected?.label ?? "Choose"}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label={label} className="select-menu" data-up={place.up} data-right={place.right}>
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              data-active={i === active}
              onPointerEnter={() => !o.disabled && setActive(i)}
              // Keep focus on the trigger so keyboard use carries on after a click.
              onMouseDown={e => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
              {o.value === value && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
