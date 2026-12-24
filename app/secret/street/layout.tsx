import type { Metadata } from "next";
import { Danfo } from "next/font/google";
import { STREET_PATH } from "@/lib/constants";

// Lettering drawn from the hand-painted slogans on Lagos buses
const danfo = Danfo({ subsets: ["latin"], variable: "--font-danfo", display: "swap" });

export const metadata: Metadata = {
  title: "Poza Street",
  description: "James Alaribe's resume as an open-world Lagos: walk it, drive it, and bring the light back before launch night.",
  alternates: { canonical: STREET_PATH },
  robots: { index: false, follow: false },
};

export default function StreetLayout({ children }: { children: React.ReactNode }) {
  return <div className={danfo.variable}>{children}</div>;
}
