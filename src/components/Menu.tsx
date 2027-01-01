import { useEffect, useId, useRef, useState, type ReactNode } from "react";

function menuItems(list: HTMLElement | null): HTMLButtonElement[] {
  return Array.from(list?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
}

function focusMenuItem(list: HTMLElement | null, index: number) {
  const all = menuItems(list);
  if (all.length) all[((index % all.length) + all.length) % all.length].focus();
}

export type MenuItem = { label: string; icon?: ReactNode; onSelect: () => void; disabled?: boolean };

// A small accessible menu button: Enter, Space or Arrow Down opens it, arrows move between
// items, Escape or Tab closes it and returns focus to the button.
export function Menu({ label, title, icon, items, className = "icon-btn" }: {
  /** Accessible name of the button. */
  label: string;
  title?: string;
  icon: ReactNode;
  items: MenuItem[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  const focusItem = (index: number) => focusMenuItem(list.current, index);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => focusMenuItem(list.current, 0));
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        className={className}
        title={title ?? label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); }
        }}
      >
        {icon}
      </button>
      {open && (
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          className="menu-pop"
          onKeyDown={(e) => {
            const all = menuItems(list.current);
            const at = all.indexOf(document.activeElement as HTMLButtonElement);
            if (e.key === "ArrowDown") { e.preventDefault(); focusItem(at + 1); }
            else if (e.key === "ArrowUp") { e.preventDefault(); focusItem(at - 1); }
            else if (e.key === "Home") { e.preventDefault(); focusItem(0); }
            else if (e.key === "End") { e.preventDefault(); focusItem(-1); }
            else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
            else if (e.key === "Tab") close(false);
          }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item"
              disabled={item.disabled}
              onClick={() => { close(); item.onSelect(); }}
            >
              {item.icon}{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
