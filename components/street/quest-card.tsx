"use client";

import { Check, ChevronDown, Lock } from "lucide-react";
import type { Progress } from "@/lib/street/config";
import type { Hud } from "@/lib/street/game";
import { CHAPTERS, chapterById, isOpen, type ChapterId } from "@/lib/street/story";
import { DISPLAY, FOCUS, MONO, stripes } from "./styles";

interface QuestCardProps {
  hud: Hud;
  progress: Progress;
  open: boolean;
  onToggle: () => void;
  onTrack: (id: ChapterId) => void;
  onRead: (id: ChapterId) => void;
}

/** The bus ticket: what to do now, and every stop on the route, stamped once deployed. */
export function QuestCard({ hud, progress, open, onToggle, onTrack, onRead }: QuestCardProps) {
  const current = hud.chapter ? chapterById(hud.chapter) : null;
  const lit = progress.done.length;
  return (
    <section
      aria-label="Route"
      className="pointer-events-auto w-[min(300px,calc(100vw-136px))] overflow-hidden rounded-md bg-[#f6ead2] text-[#17130f] shadow-[0_6px_20px_rgba(23,19,15,0.35)]"
    >
      <div style={stripes(3)} aria-hidden="true" />
      <div className="px-3.5 pb-2.5 pt-3">
        <p className={"text-[17px] font-extrabold leading-tight"}>{current ? current.title : "The city is yours"}</p>
        <p aria-live="polite" className="mt-1.5 text-[15px] leading-snug">{hud.objective}</p>
        {hud.metres !== null && <p className={`${MONO} mt-1.5 text-sm tabular-nums text-[#6b4a2f]`}>{hud.metres} m away</p>}
      </div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`flex min-h-11 w-full items-center justify-between gap-3 border-t-2 border-dashed border-[#c9b184] px-3.5 text-left text-[15px] font-semibold hover:bg-[#ecdab5] ${FOCUS} focus-visible:-outline-offset-4`}
      >
        <span>{lit} of {CHAPTERS.length} deployed</span>
        <ChevronDown className={`h-5 w-5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <ol className="max-h-[42dvh] touch-pan-y overflow-y-auto border-t-2 border-dashed border-[#c9b184] py-1">
          {CHAPTERS.map((chapter, i) => {
            const done = progress.done.includes(chapter.id);
            const locked = !isOpen(chapter.id, progress.done);
            const action = done ? "Read about" : "Follow";
            return (
              <li key={chapter.id}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => (done ? onRead(chapter.id) : onTrack(chapter.id))}
                  aria-current={hud.chapter === chapter.id ? "step" : undefined}
                  aria-label={locked ? `${chapter.title}, ${chapter.place}, locked` : `${action} ${chapter.title}, ${chapter.place}`}
                  className={`flex min-h-12 w-full items-center gap-3 px-3.5 text-left enabled:hover:bg-[#ecdab5] ${FOCUS} focus-visible:-outline-offset-4 ${hud.chapter === chapter.id ? "bg-[#f3d694]" : ""}`}
                >
                  <span
                    className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 ${
                      done ? "-rotate-12 border-[#b8353b] text-[#b8353b]" : locked ? "border-[#8a7355] text-[#6b4a2f]" : "border-[#17130f]"
                    }`}
                  >
                    {done ? (
                      <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
                    ) : locked ? (
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <span className={`${DISPLAY} text-sm leading-none`}>{i + 1}</span>
                    )}
                  </span>
                  <span className="leading-tight">
                    <span className="block text-[15px] font-semibold">{chapter.title}</span>
                    <span className="block text-[13px] text-[#6b4a2f]">{chapter.place}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
