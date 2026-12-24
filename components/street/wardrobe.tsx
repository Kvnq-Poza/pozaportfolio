"use client";

import { Lock } from "lucide-react";
import { LOOKS, unlockedLooks, type LookId, type Progress } from "@/lib/street/config";
import { FOCUS } from "./styles";

interface WardrobeProps {
  progress: Progress;
  busy: LookId | null;
  failed: boolean;
  onWear: (id: LookId) => void;
}

export function Wardrobe({ progress, busy, failed, onWear }: WardrobeProps) {
  const unlocked = unlockedLooks(progress);
  return (
    <>
      <p className="leading-relaxed" aria-live="polite">
        {failed
          ? "That outfit did not load. Check your connection and tap it again."
          : "Poza's outfits. Every stop you finish adds one."}
      </p>
      <ul className="mt-4 grid grid-cols-3 gap-2.5">
        {LOOKS.map((look) => {
          const open = unlocked.has(look.id);
          const worn = progress.look === look.id;
          return (
            <li key={look.id}>
              <button
                type="button"
                disabled={!open || busy !== null}
                aria-pressed={worn}
                aria-busy={busy === look.id}
                onClick={() => onWear(look.id)}
                className={`flex h-full w-full flex-col items-center rounded-md border-2 px-1.5 pb-2 pt-1.5 text-center ${FOCUS} ${
                  worn ? "border-[#17130f] bg-[#f4a91c]" : "border-[#d3bd93] enabled:hover:bg-[#ecdab5]"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/street/looks/${look.id}.webp`}
                  alt=""
                  width={96}
                  height={192}
                  className={`h-28 w-auto object-contain ${open ? "" : "opacity-60 brightness-0"} ${busy === look.id ? "motion-safe:animate-pulse" : ""}`}
                />
                <span className="mt-1 text-sm font-semibold">{look.name}</span>
                {!open && (
                  <span className="mt-0.5 flex items-start gap-1 text-xs text-[#6b4a2f]">
                    <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                    {look.earn}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
