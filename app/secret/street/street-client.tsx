"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bus, FileText, LogOut, Shirt, Users, Volume2, VolumeX, type LucideIcon } from "lucide-react";
import { CastPicker } from "@/components/street/cast-picker";
import { Dialogue } from "@/components/street/dialogue";
import { Panel } from "@/components/street/panel";
import { QuestCard } from "@/components/street/quest-card";
import { FullResume, ProjectSheet, StopSheet } from "@/components/street/stop-sheet";
import { TouchStick } from "@/components/street/touch-stick";
import { Wardrobe } from "@/components/street/wardrobe";
import {
  DARK_BUTTON, DISPLAY, FOCUS, MONO, PAPER_LINK, PRIMARY_BUTTON, stripes,
} from "@/components/street/styles";
import { useGlobalState } from "@/contexts/global-context";
import { EGGS } from "@/lib/constants";
import {
  EMPTY_PROGRESS, GOALS_FOR_LOOK, LOOKS, formatTime, isComplete, loadProgress, saveProgress, unlockedLooks,
  type LookId, type Progress,
} from "@/lib/street/config";
import type { Hud, StreetGame } from "@/lib/street/game";
import { pickQuality } from "@/lib/street/quality";
import { chapterById, type CastId, type ChapterId, type Line } from "@/lib/street/story";

type Phase = "loading" | "failed" | "title" | "playing";
type Sheet = { kind: "chapter"; id: ChapterId } | { kind: "resume" } | { kind: "wardrobe" } | { kind: "cast" } | null;

const SHOUT_MS = 2200;
const BIG_SHOUT_MS = 3400;
const DESKTOP_PX = 768;
const START_HUD: Hud = { chapter: "stack", objective: "", metres: null };

function ToolButton({ icon: Icon, label, onClick, pressed }: { icon: LucideIcon; label: string; onClick: () => void; pressed?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={pressed} title={label} className={`${DARK_BUTTON} w-11 px-0`}>
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

export function StreetClient() {
  const { addEasterEgg } = useGlobalState();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [share, setShare] = useState(0);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [hud, setHud] = useState<Hud>(START_HUD);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [line, setLine] = useState<Line | null>(null);
  const [driving, setDriving] = useState(false);
  const [active, setActive] = useState<CastId>("poza");
  const [cinematic, setCinematic] = useState(false);
  const [shout, setShout] = useState<{ text: string; big: boolean; key: number } | null>(null);
  const [routeOpen, setRouteOpen] = useState(false);
  const [busyLook, setBusyLook] = useState<LookId | null>(null);
  const [lookFailed, setLookFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [phone, setPhone] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const map = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const game = useRef<StreetGame | null>(null);

  const say = useCallback((text: string, big = false) => setShout({ text, big, key: Date.now() }), []);

  useEffect(() => {
    addEasterEgg(EGGS.STREET_FOUND.id, EGGS.STREET_FOUND.points);
  }, [addEasterEgg]);

  useEffect(() => {
    let cancelled = false;
    const saved = loadProgress();
    setProgress(saved);
    setPhone(pickQuality().phone);
    setPhase("loading");
    setShare(0);
    setActive("poza");

    const fail = (error: unknown) => {
      if (cancelled) return;
      console.error("Poza Street failed to load:", error);
      setPhase("failed");
    };
    const boot = async () => {
      const font = root.current
        ? getComputedStyle(root.current).getPropertyValue("--font-danfo").trim()
        : "";
      const [{ StreetGame }] = await Promise.all([
        import("@/lib/street/game"),
        // Signs are painted once, so the face has to be there first
        document.fonts.load(`40px ${font}`, "POZA").catch(() => []),
      ]);
      if (cancelled || !canvas.current || !map.current) return;
      game.current = new StreetGame({
        canvas: canvas.current,
        map: map.current,
        font: font || "sans-serif",
        progress: saved,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        muted: saved.muted,
        events: {
          onLoad: setShare,
          onReady: () => setPhase("title"),
          onLoadError: fail,
          onHud: setHud,
          onPrompt: setPrompt,
          onLine: setLine,
          onShout: say,
          onDriving: setDriving,
          onCast: setActive,
          onCinematic: setCinematic,
          onSkill: (name) =>
            setProgress((p) => (p.skills.includes(name) ? p : { ...p, skills: [...p.skills, name] })),
          onChapter: (id) => {
            setProgress((p) => {
              if (p.done.includes(id)) return p;
              const next = { ...p, done: [...p.done, id] };
              if (isComplete(next)) next.bestS = Math.min(p.bestS ?? Infinity, p.elapsedS);
              return next;
            });
            setSheet({ kind: "chapter", id });
          },
          onGoal: () => {
            setProgress((p) => ({ ...p, goals: p.goals + 1 }));
            say("Goal!", true);
          },
          onSecond: () => setProgress((p) => (isComplete(p) ? p : { ...p, elapsedS: p.elapsedS + 1 })),
        },
      });
    };
    boot().catch(fail);
    return () => {
      cancelled = true;
      game.current?.dispose();
      game.current = null;
    };
  }, [attempt, say]);

  const complete = isComplete(progress);
  useEffect(() => {
    if (phase === "playing" && complete) addEasterEgg(EGGS.STREET_COMPLETE.id, EGGS.STREET_COMPLETE.points);
  }, [phase, complete, addEasterEgg]);

  useEffect(() => {
    if (phase === "playing") saveProgress(progress);
  }, [phase, progress]);

  // Outfits download before anybody asks for them. A phone only fetches the ones that can be worn
  const outfits = phase === "loading" || phase === "failed" ? "" : phone ? [...unlockedLooks(progress)].join() : LOOKS.map((look) => look.id).join();
  useEffect(() => {
    if (outfits) game.current?.prepare(LOOKS.map((look) => look.id).filter((id) => outfits.split(",").includes(id)));
  }, [outfits]);

  // Keep the scene centred in whatever part of the view the sheet leaves free
  useEffect(() => {
    const place = () => {
      const wide = window.innerWidth >= DESKTOP_PX;
      game.current?.hold(
        sheet !== null,
        sheet === null ? undefined : wide ? { x: 238, y: 0 } : { x: 0, y: window.innerHeight * 0.3 }
      );
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [sheet]);

  useEffect(() => {
    if (!shout) return;
    const timer = setTimeout(() => setShout(null), shout.big ? BIG_SHOUT_MS : SHOUT_MS);
    return () => clearTimeout(timer);
  }, [shout]);

  const focusStreet = () => canvas.current?.focus();
  const start = () => {
    game.current?.start();
    setPhase("playing");
    focusStreet();
  };
  const closeSheet = () => {
    setSheet(null);
    focusStreet();
  };

  const wear = async (id: LookId) => {
    setBusyLook(id);
    setLookFailed(false);
    try {
      await game.current?.wear(id);
      setProgress((p) => ({ ...p, look: id }));
    } catch (error) {
      console.error("Outfit failed to load:", error);
      setLookFailed(true);
    } finally {
      setBusyLook(null);
    }
  };

  const become = (id: CastId) => {
    closeSheet();
    game.current?.hold(false); // the switch only works once the panel has let go
    game.current?.switchTo(id);
  };

  const act = () => game.current?.act();
  const newRun = () => {
    closeSheet();
    game.current?.reset();
    setProgress((p) => ({ ...p, done: [], skills: [], elapsedS: 0 }));
  };

  const { muted } = progress;
  const toggleSound = () => {
    game.current?.setMuted(!muted);
    setProgress((p) => ({ ...p, muted: !muted }));
  };

  const chapter = sheet?.kind === "chapter" ? chapterById(sheet.id) : null;
  const reward = chapter ? LOOKS.find((look) => look.id === chapter.reward) : undefined;
  const resuming = progress.done.length + progress.skills.length > 0;
  const quiet = cinematic || line !== null;
  const playing = phase === "playing";

  return (
    <div
      ref={root}
      className="fixed inset-0 z-[60] select-none touch-none overflow-hidden overscroll-none bg-[#f3d3a2] font-[family-name:var(--font-inter)] text-[#17130f]"
    >
      <canvas
        key={attempt} // a canvas never gets a lost graphics context back
        ref={canvas}
        tabIndex={-1}
        aria-label="Poza Street, a 3D city you can walk and drive around. The Resume button lists everything in it as text."
        className="absolute inset-0 h-full w-full touch-none outline-none"
      />

      {!playing && (
        <div className="absolute inset-0 flex items-end md:items-center">
          <div className="w-full overflow-hidden bg-[#f6ead2] shadow-[0_10px_40px_rgba(23,19,15,0.35)] md:ml-[7vw] md:max-w-[430px] md:rounded-lg">
            <div style={stripes(5)} aria-hidden="true" />
            <div className="px-6 pb-7 pt-6 md:px-8 md:pb-9 md:pt-8">
              <h1 className={`${DISPLAY} text-5xl leading-[0.95] md:text-6xl`}>Poza Street</h1>
              <p className="mt-4 text-lg leading-relaxed">
                A client is coming tonight and my whole portfolio is offline. Play as me and redeploy it,
                one project at a time.
              </p>
              {phase === "failed" ? (
                <div role="alert">
                  <p className="mt-5 font-semibold text-[#8f2429]">
                    The city did not load. It needs WebGL and a working connection.
                  </p>
                  <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`mt-4 w-full font-semibold ${PRIMARY_BUTTON}`}>
                    Try again
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={start}
                  disabled={phase === "loading"}
                  className={`mt-6 w-full font-semibold ${PRIMARY_BUTTON}`}
                >
                  {phase === "loading"
                    ? `Loading ${Math.round(share * 100)}%`
                    : resuming
                      ? "Carry on"
                      : "Step outside"}
                </button>
              )}
              <Link href="/resume" className={`mt-3 ${PAPER_LINK}`}>
                Read the plain resume
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Black bars while the lights come on */}
      {[0, 1].map((edge) => (
        <div
          key={edge}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 h-[9dvh] bg-[#17130f] transition-transform duration-500 motion-reduce:transition-none ${
            edge ? "bottom-0" : "top-0"
          } ${cinematic ? "" : edge ? "translate-y-full" : "-translate-y-full"}`}
        />
      ))}

      <div className={`pointer-events-none absolute inset-0 pb-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] ${playing ? "" : "hidden"}`}>
        <div className={`flex items-start justify-between gap-3 ${cinematic ? "invisible" : ""}`}>
          <div className={sheet ? "hidden md:block" : ""}>
            <QuestCard
              hud={hud}
              progress={progress}
              open={routeOpen}
              onToggle={() => setRouteOpen(!routeOpen)}
              onTrack={(id) => {
                setRouteOpen(false);
                game.current?.track(id);
                focusStreet();
              }}
              onRead={(id) => {
                setRouteOpen(false);
                setSheet({ kind: "chapter", id });
              }}
            />
          </div>
          <div className={`flex items-end gap-2 ${phone ? "flex-col landscape:flex-row-reverse landscape:items-start" : "flex-col"} ${sheet ? "invisible" : ""}`}>
            <canvas
              ref={map}
              role="img"
              aria-label="Map of the streets around you"
              className={`rounded-full border-[3px] border-[#17130f] bg-[#1f6f77] shadow-[0_6px_20px_rgba(23,19,15,0.35)] ${phone ? "h-24 w-24" : "h-[176px] w-[176px]"}`}
            />
            <div className={`pointer-events-auto flex gap-2 ${phone ? "flex-col landscape:flex-row" : ""}`}>
              <ToolButton icon={FileText} label="Resume" onClick={() => setSheet({ kind: "resume" })} />
              <ToolButton icon={Users} label="Switch character" onClick={() => setSheet({ kind: "cast" })} />
              <ToolButton icon={Shirt} label="Wardrobe" onClick={() => setSheet({ kind: "wardrobe" })} />
              {!driving && <ToolButton icon={Bus} label="Call the danfo" onClick={() => game.current?.callBus()} />}
              <ToolButton icon={muted ? VolumeX : Volume2} label="Mute sound" pressed={muted} onClick={toggleSound} />
              <ToolButton icon={LogOut} label="Leave" onClick={() => router.push("/resume")} />
            </div>
          </div>
        </div>

        <div aria-live="polite" className="absolute inset-x-0 top-[34%] text-center md:top-[24%]">
          {shout && !sheet && (
            <p
              key={shout.key}
              className={`inline-block rounded-md bg-[#17130f] text-[#f4a91c] motion-safe:animate-in motion-safe:zoom-in-75 ${
                shout.big ? `${DISPLAY} px-8 py-4 text-5xl md:text-7xl` : "px-5 py-2.5 text-lg font-bold"
              }`}
            >
              {shout.text}
            </p>
          )}
        </div>

        {line && !sheet && <Dialogue line={line} onNext={act} />}

        {!sheet && !quiet && (
          <>
            {!phone && prompt && (
              <div className="absolute inset-x-0 bottom-10 flex justify-center">
                <button type="button" onClick={act} className={`pointer-events-auto text-lg font-semibold shadow-[0_6px_20px_rgba(23,19,15,0.3)] ${PRIMARY_BUTTON}`}>
                  <kbd className={`${MONO} rounded border-2 border-[#17130f] px-1.5 text-sm`}>E</kbd>
                  {prompt}
                </button>
              </div>
            )}
            {!phone && (
              <p className="absolute bottom-4 left-4 hidden rounded-md bg-[#17130f] px-3 py-2 text-sm text-[#f6ead2] lg:block">
                {driving
                  ? "WASD to drive, Space for the horn, drag to look"
                  : "WASD to walk, Shift to run, Space to jump, J or click to punch, K to kick, 1 to 5 to switch, F calls your danfo"}
              </p>
            )}
            {phone && (
              <div className="absolute inset-x-5 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] flex items-end justify-between gap-4">
                <TouchStick onMove={(x, y) => game.current?.setStick(x, y)} />
                <div className="flex min-w-0 flex-col items-end gap-3">
                  {prompt && (
                    <button type="button" onClick={act} className={`pointer-events-auto min-h-14 text-left text-base font-bold leading-tight shadow-[0_6px_20px_rgba(23,19,15,0.35)] ${PRIMARY_BUTTON}`}>
                      {prompt}
                    </button>
                  )}
                  <div className="flex items-end gap-3">
                  {!driving && (["punch", "kick"] as const).map((blow) => (
                    <button
                      key={blow}
                      type="button"
                      onPointerDown={() => game.current?.strike(blow)}
                      onClick={(e) => e.detail === 0 && game.current?.strike(blow)}
                      className={`pointer-events-auto grid h-14 w-14 touch-none place-items-center rounded-full border-[3px] border-[#f6ead2] bg-[#b8353b] text-sm font-semibold capitalize text-white active:bg-[#8f2429] ${FOCUS}`}
                    >
                      {blow}
                    </button>
                  ))}
                  <button
                    type="button"
                    onPointerDown={() => game.current?.jumpOrHorn()}
                    onClick={(e) => e.detail === 0 && game.current?.jumpOrHorn()}
                    className={`pointer-events-auto grid h-20 w-20 touch-none place-items-center rounded-full border-[3px] border-[#f6ead2] bg-[#17130f] font-semibold text-[#f6ead2] active:bg-[#3a312a] ${FOCUS}`}
                  >
                    {driving ? "Horn" : "Jump"}
                  </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {chapter && (
        <Panel
          title={chapter.id === "launch" ? "You are the client" : `${chapter.id === "stack" ? "The stack" : chapter.product} is live`}
          eyebrow={chapter.id === "launch" ? `Portfolio redeployed in ${formatTime(progress.elapsedS)}` : chapter.title}
          onClose={closeSheet}
        >
          <p className="mb-5 rounded-md bg-[#ecdab5] p-3 leading-relaxed">{chapter.recap}</p>
          {chapter.projectId && <ProjectSheet id={chapter.projectId} />}
          {chapter.sheets.map((id, i) => (
            <div key={id} className={i ? "mt-6 border-t border-[#d3bd93] pt-5" : ""}>
              <StopSheet id={id} />
            </div>
          ))}
          {reward && (
            <div className="mt-6 flex items-center gap-4 rounded-md bg-[#ecdab5] p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/street/looks/${reward.id}.webp`} alt="" width={48} height={96} className="h-20 w-auto object-contain" />
              <div>
                <p className="font-semibold">New outfit: {reward.name}</p>
                <button
                  type="button"
                  disabled={busyLook !== null || progress.look === reward.id}
                  onClick={() => wear(reward.id)}
                  className={`${PAPER_LINK} disabled:no-underline disabled:opacity-80`}
                >
                  {progress.look === reward.id ? "Wearing it" : lookFailed ? "Did not load, try again" : "Put it on"}
                </button>
              </div>
            </div>
          )}
          {chapter.id === "launch" ? (
            <div className="mt-3 flex flex-wrap gap-x-6">
              <button type="button" onClick={closeSheet} className={PAPER_LINK}>Watch the fireworks</button>
              <button type="button" onClick={newRun} className={PAPER_LINK}>Start a new run</button>
            </div>
          ) : (
            <button type="button" onClick={closeSheet} className={`mt-5 w-full font-semibold ${PRIMARY_BUTTON}`}>
              Back to the street
            </button>
          )}
        </Panel>
      )}
      {sheet?.kind === "resume" && (
        <Panel title="Resume" eyebrow="The whole thing, no walking" onClose={closeSheet}>
          <FullResume />
        </Panel>
      )}
      {sheet?.kind === "cast" && (
        <Panel title="Who are you?" eyebrow="Same streets, different trouble" onClose={closeSheet}>
          <CastPicker active={active} onPick={become} />
        </Panel>
      )}
      {sheet?.kind === "wardrobe" && (
        <Panel title="Wardrobe" eyebrow={`Park goals: ${Math.min(progress.goals, GOALS_FOR_LOOK)} of ${GOALS_FOR_LOOK}`} onClose={closeSheet}>
          <Wardrobe progress={progress} busy={busyLook} failed={lookFailed} onWear={wear} />
        </Panel>
      )}
    </div>
  );
}
