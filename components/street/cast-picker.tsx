"use client";

import { CAST, CAST_IDS, type CastId } from "@/lib/street/story";
import { DISPLAY, FOCUS, MONO } from "./styles";

/** Clothes and hair of each, for the badge. */
const COLOURS: Record<CastId, [string, string]> = {
  poza: ["#c25524", "#17130f"],
  naomi: ["#8f1f5c", "#3a1f8f"],
  chioma: ["#8fb9cc", "#2f4a73"],
  victor: ["#f0c419", "#4a4d2c"],
  kenneth: ["#2b6f86", "#b8353b"],
};

export function CastPicker({ active, onPick }: { active: CastId; onPick: (id: CastId) => void }) {
  return (
    <ul className="space-y-2">
      {CAST_IDS.map((id, i) => (
        <li key={id}>
          <button
            type="button"
            aria-pressed={id === active}
            onClick={() => onPick(id)}
            className={`flex min-h-16 w-full items-center gap-4 rounded-md border-2 px-3 py-2 text-left ${FOCUS} ${
              id === active ? "border-[#17130f] bg-[#f4a91c]" : "border-[#d3bd93] hover:bg-[#ecdab5]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`${DISPLAY} grid h-11 w-11 shrink-0 place-items-center rounded-full text-xl text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]`}
              style={{ background: `linear-gradient(${COLOURS[id][0]} 50%, ${COLOURS[id][1]} 50%)` }}
            >
              {CAST[id].name[0]}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-lg font-semibold">{CAST[id].name}</span>
              <span className="block text-sm text-[#4a3828]">{CAST[id].about}</span>
            </span>
            <kbd className={`${MONO} hidden rounded border-2 border-[#17130f] px-1.5 text-sm [@media(hover:hover)]:block`}>{i + 1}</kbd>
          </button>
        </li>
      ))}
    </ul>
  );
}
