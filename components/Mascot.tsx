import { HONEST_ICON, HONEST_WORDMARK } from "./honestMarks";

/**
 * The Honest Mobile mascot: a walking lime SIM card (clipped top-right corner, "h" badge, chip outline,
 * "honest" across the bottom), with white gloves and shoes. Drawn as an SVG so it can be animated in CSS:
 * it jumps, its arms wave and its legs kick (classes in globals.css under "The mascot").
 */
export function Mascot({
  className = "",
  holding,
  ...box
}: {
  className?: string;
  /** Something held up in the right hand. */
  holding?: "tea";
  /** Position and size when drawn inside another SVG. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}) {
  const kelp = "#1A2925";
  const wmW = 176;
  const wmH = (wmW * 54.6797) / 238.378;
  return (
    <svg {...box} className={`mascot ${className}`} viewBox="0 0 400 540" overflow="visible" role="img" aria-label="The Honest Mobile mascot celebrating">
      <defs>
        <linearGradient id="mascot-body" x1="0" y1="0" x2="1" y2="0.3">
          <stop offset="0" stopColor="#BDF7C3" />
          <stop offset="0.55" stopColor="#ADF5B4" />
          <stop offset="1" stopColor="#8AC490" />
        </linearGradient>
        <linearGradient id="mascot-chip" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#C9CDD0" />
          <stop offset="1" stopColor="#8E9497" />
        </linearGradient>
      </defs>

      <ellipse className="mascot-shadow" cx="200" cy="522" rx="110" ry="12" fill="#000" opacity="0.35" />

      <g className="mascot-jump">
        {/* Legs and shoes */}
        <g className="mascot-leg mascot-leg-left">
          <path d="M168 330 L158 452" stroke="#8AC490" strokeWidth="24" strokeLinecap="round" />
          <ellipse cx="140" cy="462" rx="34" ry="17" fill="#fff" stroke="#D1D4D3" strokeWidth="3" />
        </g>
        <g className="mascot-leg mascot-leg-right">
          <path d="M232 330 L242 452" stroke="#8AC490" strokeWidth="24" strokeLinecap="round" />
          <ellipse cx="260" cy="462" rx="34" ry="17" fill="#fff" stroke="#D1D4D3" strokeWidth="3" />
        </g>

        {/* Arms, raised in celebration, with white gloves */}
        <g className="mascot-arm mascot-arm-left">
          <path d="M96 196 Q66 170 52 120" stroke="#8AC490" strokeWidth="16" strokeLinecap="round" fill="none" />
          <Glove x={50} y={104} flip />
        </g>
        <g className="mascot-arm mascot-arm-right">
          <path d="M304 196 Q334 170 348 120" stroke="#8AC490" strokeWidth="16" strokeLinecap="round" fill="none" />
          {holding === "tea" && <TeaBox x={352} y={36} />}
          <Glove x={350} y={104} />
        </g>

        {/* The SIM card body */}
        <g className="mascot-body">
          <path
            d="M106 40 H262 L310 88 V328 Q310 344 294 344 H106 Q90 344 90 328 V56 Q90 40 106 40 Z"
            fill="url(#mascot-body)"
            stroke="#8AC490"
            strokeWidth="3"
          />
          {/* "h" badge */}
          <svg x="104" y="54" width="44" height="44" viewBox={HONEST_ICON.viewBox}>
            {HONEST_ICON.paths.map((d) => (
              <path key={d.slice(0, 24)} d={d} fill={kelp} />
            ))}
          </svg>
          {/* SIM outline and chip */}
          <path
            d="M134 132 H262 L286 156 V206 Q286 220 272 220 H134 Q120 220 120 206 V146 Q120 132 134 132 Z"
            fill="none"
            stroke={kelp}
            strokeWidth="9"
            strokeLinejoin="round"
          />
          <rect x="138" y="148" width="62" height="46" rx="7" fill="url(#mascot-chip)" stroke="#6F7578" strokeWidth="1.5" />
          <path d="M138 163 H158 M138 179 H158 M200 163 H180 M200 179 H180 M158 148 V194 M180 148 V194" stroke="#E7E9EA" strokeWidth="2" fill="none" />
          {/* "honest" */}
          <svg x={200 - wmW / 2} y="268" width={wmW} height={wmH} viewBox={HONEST_WORDMARK.viewBox}>
            {HONEST_WORDMARK.paths.map((d) => (
              <path key={d.slice(0, 24)} d={d} fill={kelp} />
            ))}
          </svg>
        </g>
      </g>
    </svg>
  );
}

/**
 * A box of Yorkshire Tea, held aloft: a simple cartoon nod to the box (green dales either side of a red
 * band, black label), centred on (x, y).
 */
function TeaBox({ x, y }: { x: number; y: number }) {
  const w = 120;
  const h = 84;
  const d = 14; // depth, for the top and side faces
  return (
    // Drawn at 120 x 84, then scaled up about its bottom centre (where the glove holds it) so the label reads on a big screen.
    <g transform={`translate(${x} ${y + h / 2}) scale(1.4) translate(${-w / 2} ${-h}) rotate(6 ${w / 2} ${h / 2})`}>
      {/* top and side faces */}
      <path d={`M0 0 L${d} ${-d} H${w + d} L${w} 0 Z`} fill="#9CC97A" stroke="#2B3A1E" strokeWidth="2" />
      <path d={`M${w} 0 L${w + d} ${-d} V${h - d} L${w} ${h} Z`} fill="#6E9B50" stroke="#2B3A1E" strokeWidth="2" />
      <path d={`M${w / 2 - 20 + d * 0.5} ${-d / 2} H${w / 2 + 20 + d * 0.5}`} stroke="#E2231A" strokeWidth={d - 4} />
      {/* front: dales, red band, label */}
      <rect width={w} height={h} fill="#8CC26B" stroke="#2B3A1E" strokeWidth="2" />
      <path d={`M0 ${h * 0.45} Q${w * 0.2} ${h * 0.3} ${w * 0.4} ${h * 0.42} T${w} ${h * 0.36} V${h} H0 Z`} fill="#6FA552" />
      <path d={`M0 ${h * 0.72} H${w}`} stroke="#9A8F7A" strokeWidth="5" strokeDasharray="7 3" />
      <rect x={w / 2 - 20} width="40" height={h} fill="#E2231A" />
      <rect x="6" y="14" width={w - 12} height="24" fill="#111" stroke="#fff" strokeWidth="1.5" />
      <text x={w / 2} y="32" textAnchor="middle" fill="#fff" fontFamily="Arial Black, Impact, sans-serif" fontWeight="900" fontSize="16" letterSpacing="0.5">
        YORKSHIRE
      </text>
      <rect x={w / 2 - 18} y="37" width="36" height="20" fill="#111" stroke="#fff" strokeWidth="1.5" />
      <text x={w / 2} y="53" textAnchor="middle" fill="#fff" fontFamily="Arial Black, Impact, sans-serif" fontWeight="900" fontSize="15">
        TEA
      </text>
    </g>
  );
}

/** A cartoon white glove, fingers spread, centred on (x, y). */
function Glove({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <g fill="#fff" stroke="#D1D4D3" strokeWidth="2.5">
        <ellipse cx="-6" cy="-24" rx="6.5" ry="13" transform="rotate(-18 -6 -24)" />
        <ellipse cx="6" cy="-27" rx="6.5" ry="14" />
        <ellipse cx="17" cy="-22" rx="6" ry="12" transform="rotate(16 17 -22)" />
        <ellipse cx="-18" cy="-4" rx="11" ry="6" transform="rotate(-30 -18 -4)" />
        <ellipse cx="2" cy="0" rx="19" ry="17" />
      </g>
      <path d="M-8 14 Q2 20 12 14" stroke="#D1D4D3" strokeWidth="2.5" fill="none" />
    </g>
  );
}
