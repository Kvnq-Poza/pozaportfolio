"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { DISPLAY, FOCUS, stripes } from "./styles";

interface PanelProps {
  title: string;
  /** Small line above the title. */
  eyebrow?: string;
  onClose: () => void;
  children: React.ReactNode;
}

/** The resume sheet: right-hand side on desktop, lower part of the screen on phones. */
export function Panel({ title, eyebrow, onClose, children }: PanelProps) {
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    heading.current?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [title]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !root.current) return;
    const items = root.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === heading.current)) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  return (
    <section
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={handleKeyDown}
      className="absolute inset-x-0 bottom-0 z-20 flex h-[60dvh] flex-col overflow-hidden rounded-t-lg bg-[#f6ead2] text-[#17130f] shadow-[0_-8px_30px_rgba(23,19,15,0.35)] motion-safe:animate-in motion-safe:slide-in-from-bottom-10 md:inset-y-4 md:left-auto md:right-4 md:h-auto md:w-[460px] md:rounded-lg md:motion-safe:slide-in-from-right-10"
    >
      <div style={stripes(4)} className="shrink-0" aria-hidden="true" />
      <header className="flex shrink-0 items-start justify-between gap-4 px-5 pb-3 pt-4 md:px-7 md:pt-6">
        <div>
          {eyebrow && <p className="mb-1 text-sm text-[#6b4a2f]">{eyebrow}</p>}
          <h2
            ref={heading}
            tabIndex={-1}
            className={`${DISPLAY} text-3xl leading-none outline-none md:text-4xl`}
          >
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close and go back to the street"
          className={`-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-md hover:bg-[#e8d6b2] ${FOCUS}`}
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-5 pb-6 md:px-7 md:pb-8">
        {children}
      </div>
    </section>
  );
}
