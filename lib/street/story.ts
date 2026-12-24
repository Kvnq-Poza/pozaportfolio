import { EXPERIENCES, POZA_DATA, PROJECTS } from "@/lib/constants";
import type { LookId, Point, StopId } from "./config";
import type { District } from "./map";

export type ChapterId = "stack" | "pressfeed" | "peervault" | "chainpayments" | "teledesk" | "launch";
export type CastId = "poza" | "naomi" | "chioma" | "victor" | "kenneth";
export type Body = "man" | "mama" | "elder" | "lady" | "naomi" | "chioma" | "victor" | "poza";

export interface Line {
  who: string;
  text: string;
}

/** Carry something to several desks (indexes into DESKS). */
export interface Delivery {
  kind: "deliver";
  item: string;
  desks: number[];
  /** One item at a time, each for one desk only, in this order (indexes into `desks`). Without it, any order will do. */
  sorted?: number[];
}

export type Task =
  | Delivery
  /** Find every part of the stack. */
  | { kind: "skills" }
  /** Pick people up in any vehicle and bring them to a place. */
  | { kind: "ride"; people: Point[]; target: Point; targetName: string }
  /** Put somebody on the ground. */
  | { kind: "spar"; foe: CastId }
  /** Nothing to do but turn up. */
  | { kind: "arrive" };

export interface CastMember {
  name: string;
  /** For the character picker. */
  about: string;
  body: Body;
  skin: string;
  /** Said when hit, when put on the ground, and when Poza goes down. */
  hit: string[];
  floored: string;
  won: string;
  /** What they do to anyone who hangs about, if they are the sort. */
  prank?: { text: string; kick: boolean };
}

export interface Chapter {
  id: ChapterId;
  /** What gets deployed. */
  product: string;
  /** Its entry in PROJECTS, if it has one. */
  projectId?: number;
  /** How the job just done maps to the real thing. */
  recap: string;
  /** The resume sections this chapter opens. */
  sheets: StopId[];
  /** What the switch brings back. */
  lights: District[];
  title: string;
  place: string;
  giver: Point & { id: CastId; heading: number };
  /** Where the feeder pillar stands. The finale has none. */
  switch: (Point & { turn: number }) | null;
  intro: Line[];
  task: Task;
  outro: Line[];
  reward: LookId;
}

export const CAST: Record<CastId, CastMember> = {
  poza: {
    name: POZA_DATA.alias, about: "Builds software, throws switches", body: "poza", skin: "#b97f52",
    hit: ["Ah! What did I do?"], floored: "I am filing a bug report.", won: "Closed. Won't fix.",
  },
  naomi: {
    name: "Naomi", about: "Tester. Breaks things for fun", body: "naomi", skin: "#a8714c",
    hit: ["Ooh, you want to play?", "My bangles! You will pay."], floored: "Okay, okay! That one was good.", won: "Kiss the floor for me!",
    prank: { text: "Too slow, darling!", kick: true },
  },
  chioma: {
    name: "Chioma", about: "Plans the launch", body: "chioma", skin: "#946041",
    hit: ["Not the denim!", "Is this in the sprint?"], floored: "Fine. I am taking the day off.", won: "Meeting over.",
  },
  victor: {
    name: "Victor", about: "The client's lawyer. Looks for wahala", body: "victor", skin: "#e2b28f",
    hit: ["Assault! With witnesses!", "I will see you in court!"], floored: "I withdraw the case!", won: "The defence rests.",
    prank: { text: "Sue me!", kick: false },
  },
  kenneth: {
    name: "Kenneth", about: "IT support. Phone never stops", body: "man", skin: "#6d422b",
    hit: ["Easy! I bruise!", "I am logging this."], floored: "System down. System down.", won: "Rebooted you.",
  },
};
export const CAST_IDS = Object.keys(CAST) as CastId[];
export const isCastId = (id: string): id is CastId => id in CAST;

const POZA = CAST.poza.name;
const NAOMI = CAST.naomi.name;
const CHIOMA = CAST.chioma.name;
const VICTOR = CAST.victor.name;
const KENNETH = CAST.kenneth.name;
const [, lead] = EXPERIENCES;
const FEATURED = PROJECTS.filter((p) => p.featured);

/** Street billboards, showing the newest featured projects. Lit along with the cinema. */
export const BOARDS = FEATURED.slice(0, 4).map((project, i) => ({
  projectId: project.id,
  ...[{ x: 57.5, z: 30, turn: 3 }, { x: -30, z: 127.5, turn: 2 }, { x: -197.5, z: 30, turn: 1 }, { x: -60, z: -127.5, turn: 0 }][i],
}));

/** Every counter a delivery can go to: three publishers, then three companies on TeleDesk. */
export const DESKS = [
  { sign: "Danfo Daily", small: "Publishes by CNAME", color: "#7c2b52", x: -108, z: -50.5, turn: 2, done: "Live by CNAME. Beacon answering" },
  { sign: "Lagoon Times", small: "Publishes by WordPress plugin", color: "#1f6f86", x: -80, z: -50.5, turn: 2, done: "Live by WordPress plugin. Beacon answering" },
  { sign: "Mainland Post", small: "Publishes by direct API", color: "#2f5226", x: -114, z: -9.5, turn: 0, done: "Live by direct API. Beacon answering" },
  { sign: "Suya Express", small: "Support desk", color: "#b8353b", x: 211, z: -10.5, turn: 0, done: "Delivered to Suya Express only" },
  { sign: "Keke Rentals", small: "Support desk", color: "#1f6f86", x: 222, z: -10.5, turn: 0, done: "Delivered to Keke Rentals only" },
  { sign: "Ankara House", small: "Support desk", color: "#7c2b52", x: 241, z: -10.5, turn: 0, done: "Delivered to Ankara House only" },
];

export const PROLOGUE: Line[] = [
  { who: `${KENNETH} (on the phone)`, text: "Poza! A client is coming tonight to see your work, and your whole portfolio is offline." },
  { who: POZA, text: "Then I redeploy it, one project at a time. First, the stack." },
];

export const CHAPTERS: Chapter[] = [
  {
    id: "stack",
    product: "the stack",
    recap: "TypeScript, React, Next.js, Node.js and SQL: the tools behind everything you are about to deploy.",
    sheets: ["summary", "skills"],
    lights: ["home", "market"],
    title: "Rebuild the stack",
    place: "Skills Market",
    giver: { id: "naomi", x: -92, z: 47.5, heading: 0.4 },
    switch: { x: -80, z: -9, turn: 0 },
    intro: [
      { who: NAOMI, text: "I tested your toolbox. It failed. The tools are all over the market." },
      { who: POZA, text: "Naomi, that is my whole stack!" },
      { who: NAOMI, text: "Five gold discs. Nothing you built runs without them, so hurry." },
    ],
    task: { kind: "skills" },
    outro: [{ who: POZA, text: "Front end, back end, database. That is everything I need. Deploy." }],
    reward: "street",
  },
  {
    id: "pressfeed",
    product: "PressFeed",
    projectId: 17,
    recap: "You took one press release to three publishers. PressFeed does the same through CNAME hosting, a WordPress plugin or a direct API, and a beacon in the reader's browser counts the views.",
    sheets: [],
    lights: ["press"],
    title: "One release, three publishers",
    place: "PressFeed",
    giver: { id: "chioma", x: -157, z: -71.5, heading: 0 },
    switch: { x: -153, z: -73, turn: 0 },
    intro: [
      { who: CHIOMA, text: "PressFeed first. One press release, three publishers, and each one connects a different way." },
      { who: POZA, text: "CNAME, WordPress plugin, direct API. I built all three." },
      { who: CHIOMA, text: "Then get this release live on all of them. Take any car." },
    ],
    task: { kind: "deliver", item: "the press release", desks: [0, 1, 2] },
    outro: [{ who: CHIOMA, text: "Three published, three beacons answering. Real readers, not guesses. Deploy it." }],
    reward: "festival",
  },
  {
    id: "peervault",
    product: "PeerVault",
    recap: "You got the team to the hub. On the real PeerVault, Poza led four developers building with Web5 technology.",
    sheets: ["experience"],
    lights: ["hub"],
    title: "Lead the team",
    place: "PeerVault Hub",
    giver: { id: "chioma", x: -36, z: -9.5, heading: 0 },
    switch: { x: -56, z: -9, turn: 0 },
    intro: [
      { who: CHIOMA, text: "PeerVault next. You led four developers on it, and two of them are stuck at the roadside." },
      { who: POZA, text: "A lead gets people moving. I will drive." },
    ],
    task: {
      kind: "ride",
      people: [{ x: -77.5, z: -46 }, { x: -30, z: -67.5 }],
      target: { x: -40, z: -3.5 }, targetName: "the hub",
    },
    outro: [{ who: CHIOMA, text: `Full team, just like ${lead.period}. Deploy it.` }],
    reward: "studio",
  },
  {
    id: "chainpayments",
    product: "ChainPayments",
    projectId: 16,
    recap: "You removed the middleman. ChainPayments lets merchants take crypto straight into their own wallets, with nobody holding the money on the way.",
    sheets: [],
    lights: ["cinema"],
    title: "Remove the middleman",
    place: "ChainPayments",
    giver: { id: "victor", x: 12, z: -9.5, heading: 0 },
    switch: { x: 40, z: -9, turn: 0 },
    intro: [
      { who: VICTOR, text: "I act for the client. Every payment in this city passes through me first. I keep ten percent." },
      { who: POZA, text: "Not on ChainPayments. The money goes straight to the merchant's own wallet." },
      { who: VICTOR, text: "Then remove the middleman. If you can." },
    ],
    task: { kind: "spar", foe: "victor" },
    outro: [{ who: VICTOR, text: "Middleman removed! Fine, I will tell my client it works. Deploy it." }],
    reward: "retro",
  },
  {
    id: "teledesk",
    product: "TeleDesk",
    projectId: 15,
    recap: "You gave every ticket to the right company and no other. TeleDesk runs Telegram support for many organizations on one platform, each fully isolated from the rest.",
    sheets: [],
    lights: ["office"],
    title: "Right ticket, right desk",
    place: "TeleDesk",
    giver: { id: "kenneth", x: 216.5, z: -9.5, heading: 0 },
    switch: { x: 232, z: -10.5, turn: 0 },
    intro: [
      { who: KENNETH, text: "Three companies, one support system, and tickets landing in real time. My head!" },
      { who: POZA, text: "That is what TeleDesk is for. Each company sees its own tickets and nobody else's." },
      { who: KENNETH, text: "Then read the name on each ticket and find the right desk." },
    ],
    task: { kind: "deliver", item: "the ticket", desks: [3, 4, 5], sorted: [2, 0, 1] },
    outro: [{ who: KENNETH, text: "All answered, and nobody saw what wasn't theirs. Deploy it, so I can go to the party." }],
    reward: "campus",
  },
  {
    id: "launch",
    product: "the portfolio",
    recap: "The whole portfolio is live. Here is how to reach me, and more of what I have built.",
    sheets: ["contact", "projects"],
    lights: ["beach"],
    title: "Meet the client",
    place: "The beach",
    giver: { id: "naomi", x: 251, z: 90, heading: 0.3 },
    switch: null,
    intro: [
      { who: NAOMI, text: "Everything is up, and I tried very hard to break it. So where is this client?" },
      { who: POZA, text: "Holding the controls. You rebuilt my stack and shipped four of my projects." },
      { who: POZA, text: "So, what shall we build next?" },
    ],
    task: { kind: "arrive" },
    outro: [],
    reward: "beach",
  },
];

/** The first chapter opens the rest, and the launch waits for all of them. */
export const isOpen = (id: ChapterId, done: readonly ChapterId[]) =>
  id === "launch" ? done.length >= CHAPTERS.length - 1 : id === "stack" || done.includes("stack");

/** Where the friends stand at the party. */
export const PARTY_POST: Partial<Record<CastId, Point & { heading: number }>> = {
  chioma: { x: 248.4, z: 91, heading: 0.7 },
  victor: { x: 253.8, z: 90.6, heading: -0.6 },
  kenneth: { x: 256.2, z: 91.6, heading: -0.8 },
};

/** Small talk, for whoever is asked. One at a time, in turn. */
export const BANTER: Record<CastId, string[]> = {
  poza: ["I am not lost. I am exploring edge cases.", "If it works, don't touch it. If it doesn't, blame Kenneth."],
  naomi: ["Like my tattoos? One of them is a map to your car keys.", "I didn't steal that keke. I was load testing it.", "Seven piercings and I still hear you snoring from my house."],
  chioma: ["Stand-up is in five minutes. Bring snacks.", "The client asked for two weeks. They meant two days."],
  victor: ["I am a lawyer. Everything I say is billable.", "My client has questions. I have invoices.", "Is that your danfo? Interesting. Do you have papers for it?", "I don't start trouble. I represent it."],
  kenneth: ["Have you tried turning Lagos off and on again?", "It works on my machine. My machine is a keke."],
};

export const chapterById = (id: ChapterId) => {
  const chapter = CHAPTERS.find((c) => c.id === id);
  if (!chapter) throw new Error(`Unknown chapter: ${id}`);
  return chapter;
};
