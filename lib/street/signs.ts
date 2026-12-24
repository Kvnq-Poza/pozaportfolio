import * as THREE from "three";
import { EXPERIENCES, POZA_DATA } from "@/lib/constants";
import { PALETTE } from "./config";
import { DESKS } from "./story";
import { canvasTexture, fitText } from "./textures";

// Every painted sign in the city, drawn into one sheet so they share a material

const COLUMNS = 4;
const ROWS = 16;
const CELL_W = 512;
const CELL_H = 128;

interface SignPaint {
  text: string;
  small?: string;
  background: string;
  color: string;
}

const paint = (text: string, small: string | undefined, background: string, color: string): SignPaint =>
  ({ text, small, background, color });
const { danfo, ink, paper, teal, brick, navy, hoodie } = PALETTE;

const [current, lead, support] = EXPERIENCES;
const SIGNS = {
  hoarding: paint(POZA_DATA.alias, POZA_DATA.role, danfo, ink),
  market: paint("Skills Market", undefined, brick, paper),
  press: paint("PressFeed", "Press release distribution", paper, "#2f5226"),
  hub: paint("PeerVault Hub", lead.title, navy, danfo),
  office: paint(support.company.replace(/,.*$/, ""), support.title, paper, "#155b60"),
  cinema: paint("Projects Cinema", "Now showing", brick, danfo),
  stage: paint("Launch Night", undefined, ink, danfo),
  motorpark: paint("Motor Park", "All routes", danfo, ink),
  fuel: paint("Fuel", undefined, brick, paper),
  hire: paint("Available for hire", current.title, hoodie, paper),
  goats: paint("Goat Garden", "Please close the gate", "#2f5226", paper),
} satisfies Record<string, SignPaint>;
export type SignId = keyof typeof SIGNS;

// Shop fronts: made-up businesses
const SHOPS: SignPaint[] = [
  paint("Naomi Canteen", "Rice, amala, ewedu", brick, paper),
  paint("Correct Cuts", "Barbing salon", navy, paper),
  paint("Glory Phones", "Repairs and unlocking", teal, paper),
  paint("Blessed Fabrics", "Ankara, lace, aso oke", "#7c2b52", danfo),
  paint("Sharp Sharp Print", "Banners, ID cards", danfo, ink),
  paint("Alhaji Suya Spot", "Hot from 5pm", ink, danfo),
  paint("Divine Pharmacy", undefined, "#2f7a45", paper),
  paint("Oga Tyres", "Vulcanizer", "#33302e", danfo),
  paint("Sunrise Bakery", "Fresh agege bread", paper, brick),
  paint("Chioma Provisions", undefined, teal, paper),
  paint("No Wahala Laundry", "Wash and iron", "#dfe9e6", navy),
  paint("Cool Breeze Drinks", undefined, "#1f6f86", paper),
  paint("Big Boy Boutique", undefined, ink, paper),
  paint("Peace Tailors", "Senator, agbada", hoodie, paper),
  paint("Fast Net Cafe", "Browse, print, scan", "#e9e2d2", brick),
  paint("Golden Books", "Pens, paper, ink", "#2f5226", danfo),
];

const ids = Object.keys(SIGNS) as SignId[];
const DESK_SIGNS = DESKS.map((desk) => paint(desk.sign, desk.small, desk.color, paper));
const ALL: SignPaint[] = [...ids.map((id) => SIGNS[id]), ...SHOPS, ...DESK_SIGNS];

type Cell = [number, number, number, number];
const cellAt = (i: number): Cell => [
  (i % COLUMNS) / COLUMNS,
  1 - (Math.floor(i / COLUMNS) + 1) / ROWS,
  1 / COLUMNS,
  1 / ROWS,
];
export const signCell = (id: SignId) => cellAt(ids.indexOf(id));
export const shopCell = (n: number) => cellAt(ids.length + (n % SHOPS.length));
export const deskCell = (n: number) => cellAt(ids.length + SHOPS.length + n);

export function signSheet(font: string): THREE.Texture {
  return canvasTexture(COLUMNS * CELL_W, ROWS * CELL_H, (g) => {
    ALL.forEach((sign, i) => {
      const x = (i % COLUMNS) * CELL_W;
      const y = Math.floor(i / COLUMNS) * CELL_H;
      g.fillStyle = sign.background;
      g.fillRect(x, y, CELL_W, CELL_H);
      g.strokeStyle = sign.color;
      g.lineWidth = 4;
      g.strokeRect(x + 8, y + 8, CELL_W - 16, CELL_H - 16);
      g.fillStyle = sign.color;
      g.textAlign = "center";
      g.textBaseline = "middle";
      fitText(g, sign.text.toUpperCase(), font, sign.small ? 58 : 72, CELL_W - 60);
      g.fillText(sign.text.toUpperCase(), x + CELL_W / 2, y + CELL_H * (sign.small ? 0.42 : 0.53));
      if (sign.small) {
        fitText(g, sign.small, "Inter, sans-serif", 26, CELL_W - 70);
        g.font = `600 ${g.font}`;
        g.fillText(sign.small, x + CELL_W / 2, y + CELL_H * 0.79);
      }
      // Weathering: faint streaks run down the paint
      for (let n = 0; n < 26; n++) {
        g.fillStyle = `rgba(60,40,25,${0.03 + Math.random() * 0.06})`;
        g.fillRect(x + Math.random() * CELL_W, y, 2 + Math.random() * 12, CELL_H * (0.3 + Math.random() * 0.7));
      }
    });
  });
}
