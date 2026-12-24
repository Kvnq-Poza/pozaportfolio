import { ABOUT_SKILLS } from "@/lib/constants";
import { CHAPTERS, type ChapterId } from "./story";

export type StopId =
  | "summary"
  | "skills"
  | "experience"
  | "projects"
  | "contact";

export type LookId =
  | "original"
  | "street"
  | "festival"
  | "studio"
  | "retro"
  | "campus"
  | "beach"
  | "game"
  | "weekend";

export interface Point {
  x: number;
  z: number;
}

export interface Look {
  id: LookId;
  name: string;
  wear: string[];
  /** How the outfit is earned, shown while it is locked. */
  earn: string;
}

export const PALETTE = {
  danfo: "#f4a91c",
  ink: "#17130f",
  paper: "#f6ead2",
  hoodie: "#c25524",
  laterite: "#b9633a",
  lagoon: "#1f7f86",
  teal: "#2b9f98",
  brick: "#b8353b",
  navy: "#242c3a",
  leaf: "#4d7a3a",
  asphalt: "#4a4648",
  haze: "#f3d3a2",
  sky: "#79b9b4",
} as const;

export const LOOKS: Look[] = [
  { id: "original", name: "Original", wear: [], earn: "Yours from the start" },
  {
    id: "street",
    name: "Street",
    wear: ["hair-rows", "top-varsity", "bot-jeans", "shoe-high", "acc-chain"],
    earn: "Rebuild the stack",
  },
  {
    id: "festival",
    name: "Festival",
    wear: ["hair-locs", "eye-visor", "top-tee", "bot-cargo", "shoe-boot", "acc-beads"],
    earn: "Deploy PressFeed",
  },
  {
    id: "studio",
    name: "Studio",
    wear: ["hat-phones", "beard-goatee", "top-tee", "bot-joggers", "shoe-run", "acc-chain"],
    earn: "Deploy PeerVault",
  },
  {
    id: "beach",
    name: "Beach day",
    wear: ["hat-bucket", "eye-aviator", "top-camp", "bot-cargo", "shoe-slide", "acc-beads", "beard-short"],
    earn: "Reach the launch party",
  },
  {
    id: "campus",
    name: "On call",
    wear: ["eye-square", "bot-jeans", "shoe-boot", "acc-pack", "acc-watch"],
    earn: "Deploy TeleDesk",
  },
  {
    id: "retro",
    name: "Retro",
    wear: ["hair-afro", "eye-round", "beard-goatee", "top-camp", "bot-jeans", "shoe-high"],
    earn: "Deploy ChainPayments",
  },
  {
    id: "game",
    name: "Game day",
    wear: ["hair-top", "beard-short", "top-jersey", "bot-joggers", "shoe-run", "acc-watch"],
    earn: "Yours from the start",
  },
  {
    id: "weekend",
    name: "Weekend",
    wear: ["hat-beanie", "eye-round", "top-tee", "bot-jeans", "shoe-high", "acc-studs"],
    earn: "Score three goals in the park",
  },
];

// Around the market, all within sight of one another
const SKILL_SPOTS: Point[] = [
  { x: -108, z: -22 },
  { x: -92, z: -38 },
  { x: -118, z: -3 },
  { x: -75, z: -28 },
  { x: -88, z: 3 },
];

/** The stack behind the projects in this story. */
const STACK = ["Typescript", "React", "Next.js", "Node.js", "SQL"];
export const SKILL_TOKENS = ABOUT_SKILLS.filter((skill) => STACK.includes(skill.name)).map(
  (skill, i) => ({ ...skill, ...SKILL_SPOTS[i] })
);

export const SPAWN = { player: { x: -97, z: 53.6 }, bus: { x: -84, z: 57.6 } };
export const GOALS_FOR_LOOK = 3;

export const TUNING = {
  walkSpeed: 5.4, // m/s
  runSpeed: 9.5, // m/s, holding Shift or a full joystick push
  jumpSpeed: 6.8, // m/s
  gravity: 18, // m/s²
  fallGravity: 26, // m/s², coming down is quicker than going up
  crouchS: 0.08, // knees bend this long before a jump leaves the ground
  jumpBufferS: 0.14, // a jump pressed this early still counts on landing
  grip: 11, // how fast speed follows the controls on the ground
  airGrip: 2.5, // the same, in the air
  reverseSpeed: 7, // m/s
  talkRadius: 3.2, // m
  useRadius: 3, // m, switches and items
  useRadiusBus: 13, // m, reaches the pavement from either lane without a perfect stop
  skillRadius: 1.7, // m
  boardRadius: 1.5, // m, from the side of a vehicle, to get in
  maxStepS: 0.05, // longest simulated frame, seconds
};

// Saved progress

export interface Progress {
  done: ChapterId[];
  skills: string[];
  goals: number;
  look: LookId;
  muted: boolean;
  elapsedS: number;
  /** Best finish time in seconds, kept across new runs. */
  bestS: number | null;
}

export const EMPTY_PROGRESS: Progress = {
  done: [],
  skills: [],
  goals: 0,
  look: "original",
  muted: false,
  elapsedS: 0,
  bestS: null,
};

export const isComplete = (p: Progress) => p.done.length === CHAPTERS.length;

export function unlockedLooks(p: Progress): Set<LookId> {
  const looks = new Set<LookId>(["original", "game"]);
  CHAPTERS.forEach((c) => p.done.includes(c.id) && looks.add(c.reward));
  if (p.goals >= GOALS_FOR_LOOK) looks.add("weekend");
  if (p.bestS !== null) LOOKS.forEach((look) => looks.add(look.id));
  return looks;
}

export const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const STORAGE_KEY = "portfolio-street";

export function loadProgress(): Progress {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof raw !== "object" || raw === null) return EMPTY_PROGRESS;
    const saved = raw as Partial<Record<keyof Progress, unknown>>;
    if (!Array.isArray(saved.done)) return EMPTY_PROGRESS; // not this game's format
    const has = (list: unknown, value: string) => Array.isArray(list) && list.includes(value);
    const count = (value: unknown) =>
      typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
    // Saved in an earlier version of the story: keep the best time, start the new one afresh
    if (saved.done.some((id) => !CHAPTERS.some((c) => c.id === id))) return { ...EMPTY_PROGRESS, bestS: count(saved.bestS), muted: saved.muted === true };
    const progress: Progress = {
      done: CHAPTERS.map((c) => c.id).filter((id) => has(saved.done, id)),
      skills: SKILL_TOKENS.map((s) => s.name).filter((name) => has(saved.skills, name)),
      goals: count(saved.goals) ?? 0,
      look: "original",
      muted: saved.muted === true,
      elapsedS: count(saved.elapsedS) ?? 0,
      bestS: count(saved.bestS),
    };
    const look = LOOKS.find((l) => l.id === saved.look);
    if (look && unlockedLooks(progress).has(look.id)) progress.look = look.id;
    return progress;
  } catch {
    return EMPTY_PROGRESS;
  }
}

export function saveProgress(progress: Progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Private mode or a full quota: the run still works, it just is not kept
  }
}
