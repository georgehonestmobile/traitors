/**
 * The sad ending's twist, after the finale: TRIPLE YOUR ANNUAL LEAVE!, in deliberately cheesy starbursts
 * (the shop-window "SALE!" kind) that pop in one after another, wobble, and sparkle.
 */

/** A starburst centred on 0,0. */
function burst(points: number, outer: number, inner: number) {
  const d: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2;
    d.push(`${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`);
  }
  return `M${d.join(" L")} Z`;
}

/** A five-pointed sparkle centred on 0,0. */
const SPARKLE = burst(5, 1, 0.42);

type Star = {
  x: number;
  y: number;
  outer: number;
  inner: number;
  points: number;
  rot: number;
  delay: number;
  fill: string;
  edge: string;
  ink: string;
  lines: string[];
  size: number;
};

const STARS: Star[] = [
  { x: 330, y: 250, outer: 210, inner: 168, points: 16, rot: -12, delay: 0, fill: "#ED4A4A", edge: "#FFE14D", ink: "#FFFFFF", lines: ["TRIPLE"], size: 82 },
  { x: 1280, y: 250, outer: 170, inner: 136, points: 14, rot: 10, delay: 550, fill: "#C6CFFF", edge: "#FFFFFF", ink: "#1A2925", lines: ["YOUR"], size: 84 },
  { x: 800, y: 520, outer: 300, inner: 248, points: 24, rot: -5, delay: 1100, fill: "#FFE14D", edge: "#E2231A", ink: "#E2231A", lines: ["ANNUAL", "LEAVE!"], size: 110 },
];

const SPARKLES = Array.from({ length: 22 }, (_, i) => ({
  x: 80 + ((i * 613) % 1440),
  y: 70 + ((i * 377) % 780),
  r: 12 + ((i * 7) % 22),
  delay: 1400 + ((i * 290) % 2200),
  fill: ["#FFE14D", "#FFFFFF", "#ADF5B4", "#C6CFFF"][i % 4],
}));

export function AnnualLeaveStars() {
  return (
    <div className="al-stars" role="img" aria-label="Triple your annual leave!">
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid meet" overflow="visible">
        {/* Sunburst rays behind the big star. */}
        <g transform="translate(800 520)">
          <g className="al-rays">
            {Array.from({ length: 18 }, (_, i) => (
              <path key={i} d="M0 0 L-70 -900 L70 -900 Z" transform={`rotate(${i * 20})`} />
            ))}
          </g>
        </g>

        {STARS.map((s, i) => (
          <g key={i} transform={`translate(${s.x} ${s.y})`}>
            <g className="al-star" style={{ "--d": `${s.delay}ms`, "--rot": `${s.rot}deg` } as React.CSSProperties}>
              <path d={burst(s.points, s.outer + 16, s.inner + 16)} fill={s.edge} />
              <path d={burst(s.points, s.outer, s.inner)} fill={s.fill} />
              <path d={burst(s.points, s.outer * 0.78, s.inner * 0.8)} fill="none" stroke={s.edge} strokeWidth="5" strokeDasharray="14 10" opacity="0.8" />
              {s.lines.map((line, j) => (
                <text
                  key={line}
                  x="0"
                  y={(j - (s.lines.length - 1) / 2) * s.size * 1.02 + s.size * 0.36}
                  textAnchor="middle"
                  fontSize={s.size}
                  fill={s.ink}
                  className="al-text"
                  stroke={s.ink === "#FFFFFF" ? "#7F1D1D" : "#FFFFFF"}
                  strokeWidth="6"
                  paintOrder="stroke"
                >
                  {line}
                </text>
              ))}
              {/* A shine across the star. */}
              <ellipse cx={-s.outer * 0.35} cy={-s.outer * 0.45} rx={s.outer * 0.28} ry={s.outer * 0.1} fill="#FFFFFF" opacity="0.45" transform="rotate(-30)" />
            </g>
          </g>
        ))}

        {SPARKLES.map((p, i) => (
          <g key={i} transform={`translate(${p.x} ${p.y}) scale(${p.r})`}>
            <path className="al-sparkle" d={SPARKLE} fill={p.fill} style={{ animationDelay: `${p.delay}ms` }} />
          </g>
        ))}
      </svg>
    </div>
  );
}
