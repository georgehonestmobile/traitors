import { HONEST_WORDMARK } from "./honestMarks";
import { Mascot } from "./Mascot";

/**
 * The finale: an old steam train pulls in with the Honest mascot riding on carriage 6045, holding a box
 * of Yorkshire Tea. The train stops, the mascot hops off to the front, the train steams away, and the
 * mascot celebrates. All one SVG, choreographed in CSS (see "The finale scene" in globals.css).
 *
 * Scene coordinates: 1600 x 600, rails at y 527. The mascot is drawn where it lands (in front of the
 * track); while riding, CSS moves and shrinks it onto the carriage.
 */
export function FinaleScene() {
  return (
    <svg className="finale-scene" viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      {/* Track */}
      <g className="finale-track">
        <rect x="-400" y="524" width="2400" height="7" fill="#485451" />
        {Array.from({ length: 60 }, (_, i) => (
          <rect key={i} x={-400 + i * 40} y="531" width="22" height="7" fill="#15211E" />
        ))}
      </g>

      {/* The train (locomotive + carriage 6045), placed so the carriage stops centre stage */}
      <g transform="translate(70 230)">
        <g className="finale-train">
          <Steam />
          <Locomotive />
          <path d="M468 214 H504" stroke="#485451" strokeWidth="6" />
          <Carriage />
        </g>
      </g>

      {/* The mascot (where it lands); CSS puts it on the carriage for the ride */}
      <g className="finale-rider">
        <Mascot holding="tea" x={644} y={217} width={311} height={420} className="mascot-finale" />
      </g>
    </svg>
  );
}

function Wheel({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g className="finale-wheel">
      <circle cx={cx} cy={cy} r={r} fill="#15211E" stroke="#A3A9A8" strokeWidth={r > 30 ? 6 : 4} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return (
          <line key={i} x1={cx} y1={cy} x2={cx + Math.cos(a) * (r - 4)} y2={cy + Math.sin(a) * (r - 4)} stroke="#A3A9A8" strokeWidth="3" />
        );
      })}
      <circle cx={cx} cy={cy} r={r * 0.22} fill="#ADF5B4" />
    </g>
  );
}

/** An old-style tank engine, facing left, in Kelp green with lime lining. */
function Locomotive() {
  const wmW = 84;
  return (
    <g>
      {/* buffer beam and buffers */}
      <rect x="50" y="203" width="22" height="20" fill="#B91C1C" />
      <rect x="36" y="206" width="16" height="6" fill="#485451" />
      <rect x="30" y="203" width="7" height="12" rx="2" fill="#A3A9A8" />
      {/* footplate */}
      <rect x="70" y="203" width="400" height="18" fill="#B91C1C" />
      {/* boiler and smokebox */}
      <rect x="104" y="112" width="262" height="92" rx="12" fill="#1A2925" />
      <rect x="86" y="106" width="30" height="98" rx="8" fill="#0A100F" />
      {[160, 240, 320].map((x) => (
        <rect key={x} x={x} y="112" width="5" height="92" fill="#ADF5B4" />
      ))}
      {/* chimney and dome */}
      <path d="M136 112 V64 H128 V52 H174 V64 H166 V112 Z" fill="#0A100F" />
      <path d="M214 112 Q214 88 236 88 Q258 88 258 112 Z" fill="#8AC490" />
      {/* cab */}
      <rect x="362" y="70" width="108" height="134" fill="#1A2925" />
      <rect x="352" y="58" width="128" height="14" rx="4" fill="#0A100F" />
      <rect x="384" y="88" width="62" height="42" rx="6" fill="#DEFBE1" opacity="0.85" />
      <rect x="366" y="140" width="100" height="58" rx="4" fill="none" stroke="#ADF5B4" strokeWidth="3" />
      <svg x={416 - wmW / 2} y="158" width={wmW} height={(wmW * 54.68) / 238.38} viewBox={HONEST_WORDMARK.viewBox}>
        {HONEST_WORDMARK.paths.map((d) => (
          <path key={d.slice(0, 24)} d={d} fill="#ADF5B4" />
        ))}
      </svg>
      {/* wheels */}
      <Wheel cx={128} cy={270} r={27} />
      <Wheel cx={212} cy={255} r={42} />
      <Wheel cx={308} cy={255} r={42} />
      <Wheel cx={410} cy={270} r={27} />
    </g>
  );
}

/** Carriage 6045: an open flatbed for the mascot to stand on, with its number on the side. */
function Carriage() {
  return (
    <g>
      <rect x="504" y="176" width="456" height="60" rx="6" fill="#1A2925" stroke="#ADF5B4" strokeWidth="3" />
      <rect x="496" y="166" width="472" height="12" rx="3" fill="#485451" />
      <text x="732" y="222" textAnchor="middle" className="finale-carriage-no">
        6045
      </text>
      <rect x="960" y="206" width="16" height="6" fill="#485451" />
      <rect x="975" y="203" width="7" height="12" rx="2" fill="#A3A9A8" />
      <Wheel cx={580} cy={265} r={30} />
      <Wheel cx={652} cy={265} r={30} />
      <Wheel cx={812} cy={265} r={30} />
      <Wheel cx={884} cy={265} r={30} />
    </g>
  );
}

/** Steam puffing from the chimney. */
function Steam() {
  return (
    <g className="finale-steam">
      {Array.from({ length: 7 }, (_, i) => (
        <circle key={i} cx="151" cy="46" r="18" fill="#F2F4F6" style={{ animationDelay: `${(i * 0.32).toFixed(2)}s` }} />
      ))}
    </g>
  );
}
