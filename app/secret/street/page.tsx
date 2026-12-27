import { DOWNLOADS } from "@/lib/street/downloads";
import { StreetClient } from "./street-client";

export default function StreetPage() {
  return (
    <>
      {/* Plain links, not `preload()`: that one would also fire when another page prefetches this route */}
      {Object.values(DOWNLOADS).map((href) => (
        <link key={href} rel="preload" as="fetch" crossOrigin="anonymous" href={href} />
      ))}
      <StreetClient />
    </>
  );
}
