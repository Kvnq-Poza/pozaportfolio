"use client";

import type { Line } from "@/lib/street/story";
import { FOCUS, MONO, stripes } from "./styles";

/** One line of conversation. The whole box moves it on. */
export function Dialogue({ line, onNext }: { line: Line; onNext: () => void }) {
  return (
    <div className="absolute inset-x-3 bottom-4 flex justify-center md:bottom-10">
      <button
        type="button"
        onClick={onNext}
        className={`pointer-events-auto w-full max-w-[640px] overflow-hidden rounded-md bg-[#f6ead2] text-left text-[#17130f] shadow-[0_10px_34px_rgba(23,19,15,0.45)] ${FOCUS}`}
      >
        <span style={stripes(3)} className="block" aria-hidden="true" />
        <span className="block px-5 pb-4 pt-3.5 md:px-6" aria-live="polite">
          <span className={"block text-[17px] font-extrabold leading-none text-[#8a3a14]"}>{line.who}</span>
          <span className="mt-1.5 block text-[17px] leading-relaxed">{line.text}</span>
        </span>
        <span className="flex items-center justify-end gap-2 px-5 pb-3.5 text-sm font-semibold md:px-6">
          Next
          <kbd className={`${MONO} hidden rounded border-2 border-[#17130f] px-1.5 text-xs [@media(hover:hover)]:inline`}>E</kbd>
        </span>
      </button>
    </div>
  );
}
