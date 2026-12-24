import * as THREE from "three";
import { PALETTE } from "./config";

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvasTexture(w: number, h: number, draw: Draw) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g) draw(g, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Largest font size at which `text` fits in `maxWidth`, capped at `size`. */
export function fitText(
  g: CanvasRenderingContext2D,
  text: string,
  font: string,
  size: number,
  maxWidth: number
) {
  g.font = `${size}px ${font}`;
  const width = g.measureText(text).width;
  const fitted = width > maxWidth ? (size * maxWidth) / width : size;
  g.font = `${fitted}px ${font}`;
  return fitted;
}

interface SignLine {
  text: string;
  /** Share of the sign height. */
  size: number;
  color?: string;
  font?: string;
}

interface SignOptions {
  background: string;
  color: string;
  font: string;
  lines: SignLine[];
  border?: string;
  /** Black-on-yellow bus stripes along the top and bottom edge. */
  stripes?: boolean;
}

/** A painted sign: centred lines, drawn at `pxPerM` for its real size. */
export function signTexture(widthM: number, heightM: number, o: SignOptions, pxPerM = 128) {
  return canvasTexture(widthM * pxPerM, heightM * pxPerM, (g, w, h) => {
    g.fillStyle = o.background;
    g.fillRect(0, 0, w, h);
    let inset = 0;
    if (o.stripes) {
      inset = h * 0.1;
      g.fillStyle = PALETTE.ink;
      g.fillRect(0, h * 0.045, w, h * 0.045);
      g.fillRect(0, h * 0.91, w, h * 0.045);
    }
    if (o.border) {
      g.strokeStyle = o.border;
      g.lineWidth = h * 0.05;
      g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    const total = o.lines.reduce((n, l) => n + l.size, 0);
    const free = h - inset * 2;
    const gap = Math.max(0, free - total * h) / (o.lines.length + 1);
    let y = inset + gap;
    for (const line of o.lines) {
      g.fillStyle = line.color ?? o.color;
      fitText(g, line.text, line.font ?? o.font, h * line.size, w * 0.88);
      g.fillText(line.text, w / 2, y + (h * line.size) / 2);
      y += h * line.size + gap;
    }
  });
}

/** A skill token face: the logo on a cream disc with a bus-yellow rim. */
export function tokenTexture(iconUrl: string) {
  const size = 256;
  const texture = canvasTexture(size, size, (g) => {
    const c = size / 2;
    g.fillStyle = PALETTE.danfo;
    g.beginPath();
    g.arc(c, c, c, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = PALETTE.paper;
    g.beginPath();
    g.arc(c, c, c * 0.84, 0, Math.PI * 2);
    g.fill();
  });
  const image = new Image();
  image.onload = () => {
    const g = texture.image.getContext("2d");
    const box = size * 0.5;
    const scale = Math.min(box / image.width, box / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    g?.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
    texture.needsUpdate = true;
  };
  image.src = iconUrl;
  return texture;
}
