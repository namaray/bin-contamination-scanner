import type { Box, CityRules } from "@/lib/types";

export function Logo({ size = 46 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      <rect width="96" height="96" rx="22" fill="#0e3a5b" />
      <g transform="translate(6 6) scale(3.5)" fill="none" stroke="#d6ec8a" strokeWidth="1.71" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 7V5a2 2 0 0 1 2-2h2" />
        <path d="M17 3h2a2 2 0 0 1 2 2v2" />
        <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
        <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      </g>
      <g transform="translate(20 26) scale(2)" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 7l16 0" />
        <path d="M10 11l0 6" />
        <path d="M14 11l0 6" />
        <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" />
        <path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" />
      </g>
      <rect x="47" y="49" width="22" height="22" rx="4" fill="none" stroke="#ff5a3c" strokeWidth="4.5" />
    </svg>
  );
}

const CLOUD = "M8 26a8 8 0 0 1 4-15 12 12 0 0 1 22-5 10 10 0 0 1 18 4 8 8 0 0 1 10 16z";

export function Cloud({ style, w = 64 }: { style: React.CSSProperties; w?: number }) {
  return (
    <svg className="bs-cloud" style={style} width={w} height={(w * 26) / 70} viewBox="0 0 70 26" aria-hidden="true">
      <path d={CLOUD} />
    </svg>
  );
}

export function Wave() {
  return (
    <svg className="bs-wave" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 30 C 260 76, 560 -6, 860 26 S 1260 56, 1440 16 L1440 72 L0 72 Z" fill="#d6ec8a" />
      <path d="M0 44 C 260 88, 560 8, 860 40 S 1260 68, 1440 30 L1440 72 L0 72 Z" fill="#ffffff" />
    </svg>
  );
}

/** A friendly wheelie bin in the bin's real colour. */
export function BinIcon({ color, size = 56 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={(size * 70) / 64} viewBox="0 0 64 70" aria-hidden="true">
      <rect x="4" y="8" width="56" height="9" rx="4" fill={color} />
      <path d="M8 19h48l-5 44a5 5 0 0 1-5 4H18a5 5 0 0 1-5-4z" fill={color} />
      <path d="M24 30v24M32 30v24M40 30v24" stroke="#fff" strokeOpacity=".45" strokeWidth="3" strokeLinecap="round" />
      <rect x="24" y="2" width="16" height="7" rx="3" fill={color} />
    </svg>
  );
}

const BIN_HEX: Record<string, string> = {
  green: "#2e9d3f",
  blue: "#1d64e0",
  black: "#1d232c",
  gray: "#5b6b7c",
  grey: "#5b6b7c",
  yellow: "#d9a400",
  brown: "#8a5a2b",
  red: "#d63a2a",
  purple: "#7a4bc4",
  orange: "#e5781b",
};

export interface BinStyle {
  label: string;
  hex: string;
}

/**
 * Works out which bin a verdict's destination means, and its real colour:
 * the city's own bin list first, then colour words, then common bin names.
 */
export function binFor(destination: string | undefined, city: CityRules): BinStyle | null {
  const d = (destination ?? "").trim();
  const low = d.toLowerCase();
  if (!d || d === "-" || /^(unknown|unclear|n\/a|none)$/.test(low)) return null;

  const bin = city.bins.find((b) => {
    const name = b.name.toLowerCase();
    return low === b.id || low.includes(name) || name.includes(low) || name.split(" (")[0] === low;
  });
  let color = bin?.color?.toLowerCase();
  if (color && !BIN_HEX[color] && !color.startsWith("#")) color = undefined;
  if (!color) color = Object.keys(BIN_HEX).find((c) => low.includes(c));
  if (!color && /trash|garbage|landfill|rubbish|waste/.test(low)) color = "black";
  if (!color && /compost|organic|food|green/.test(low)) color = "green";
  if (!color && /recycl|paper|cardboard|metal|glass|plastic/.test(low)) color = "blue";

  const hex = color?.startsWith("#") ? color : BIN_HEX[color ?? ""] ?? "#5b6b7c";
  return { label: d, hex };
}

/** Shows one detected item, cut out of the bin photo using its box. */
export function ItemCrop({
  src,
  box,
  natural,
  ring,
  size = 96,
}: {
  src: string;
  box: Box;
  natural: { w: number; h: number } | null;
  ring: string;
  size?: number;
}) {
  const base: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: 12,
    flex: "none",
    backgroundColor: "var(--mint)",
    boxShadow: `inset 0 0 0 3px ${ring}`,
  };
  if (!natural) return <div style={base} />;
  const [y0, x0, y1, x1] = box;
  const W = natural.w;
  const H = natural.h;
  const cw = ((x1 - x0) / 1000) * W;
  const ch = ((y1 - y0) / 1000) * H;
  // Fit the item in the square with a little context around it.
  const s = size / (Math.max(cw, ch, 1) * 1.12);
  const cx = ((x0 + x1) / 2000) * W;
  const cy = ((y0 + y1) / 2000) * H;
  return (
    <div
      role="img"
      style={{
        ...base,
        backgroundImage: `url("${src}")`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${W * s}px ${H * s}px`,
        backgroundPosition: `${size / 2 - cx * s}px ${size / 2 - cy * s}px`,
      }}
    />
  );
}
