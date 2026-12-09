"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Choice, ScreenView } from "@/lib/endgame";
import { FinaleScene } from "./FinaleScene";
import { SmokeLayer } from "./Smoke";

/**
 * The end-game screen, for a monitor. Everything is driven from Slack: this page only polls and
 * plays the reveal (one square at a time, with smoke) as the host moves it on.
 */

type Decision = Choice | "none";

/** Smoke colours from the Honest palette: lime for end, deep brand reds (with dark smoke) for banish. */
const SMOKE: Record<Decision, string[]> = {
  end: ["#ADF5B4", "#8AC490", "#68936C", "#CEF9D2", "#233124"],
  banish: ["#B91C1C", "#7F1D1D", "#991B1B", "#D23C3C", "#2A0B0B", "#B91C1C"],
  none: ["#767F7C", "#485451", "#A3A9A8"],
};
const FINALE_SMOKE = ["#ADF5B4", "#CEF9D2", "#68936C", "#1A2925", "#8AC490"];
const WORD: Record<Decision, string> = { end: "End the game", banish: "Banish", none: "No vote" };
// Each reveal: the square is spotlit, smoke builds, then the choice shows (about 4s before it's revealed).
const SUSPENSE_MS = 1800;
const PEAK_MS = 2200;
const HOLD_MS = 3600;

/** Confetti for the finale, in Honest colours. Fixed at load so it doesn't reshuffle on every render. */
const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: (i * 37.3) % 100,
  delay: ((i * 0.53) % 4).toFixed(2),
  duration: (3.2 + ((i * 0.71) % 2.6)).toFixed(2),
  color: ["#ADF5B4", "#F2F4F6", "#C6CFFF", "#8AC490", "#DEFBE1"][i % 5],
  wide: i % 3 === 0,
}));

const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

export function EndgameScreen({ id }: { id: string }) {
  const [view, setView] = useState<ScreenView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, Decision>>({});
  const [focus, setFocus] = useState<string | null>(null);
  const [word, setWord] = useState<{ text: string; kind: Decision } | null>(null);
  const [finale, setFinale] = useState(false);
  const [idle, setIdle] = useState(false);

  const smokeRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement>(null);
  const smoke = useRef<SmokeLayer | null>(null);
  const squares = useRef<Record<string, HTMLDivElement | null>>({});
  const queue = useRef<{ id: string; decision: Decision }[]>([]);
  const busy = useRef(false);
  const seen = useRef<{ round: number; ids: Set<string> } | null>(null);
  const finalePlayed = useRef(false);

  // Smoke layers.
  useEffect(() => {
    if (!smokeRef.current || !fogRef.current) return;
    smoke.current = new SmokeLayer(smokeRef.current);
    const fog = new SmokeLayer(fogRef.current);
    fog.fog("#A3A9A8");
    const onResize = () => {
      smoke.current?.resize();
      fog.resize();
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      smoke.current?.stop();
      fog.stop();
    };
  }, []);

  // Hide the cursor when the mouse is still.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 2500);
    };
    wake();
    window.addEventListener("mousemove", wake);
    return () => {
      window.removeEventListener("mousemove", wake);
      clearTimeout(t);
    };
  }, []);

  const playNext = useCallback(() => {
    if (busy.current) return;
    const item = queue.current.shift();
    if (!item) return;
    busy.current = true;
    setFocus(item.id);
    setTimeout(() => {
      const el = squares.current[item.id];
      const r = el?.getBoundingClientRect();
      const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
      const y = r ? r.top + r.height / 2 : window.innerHeight / 2;
      smoke.current?.burst(x, y, SMOKE[item.decision], { duration: 2000, count: item.decision === "none" ? 140 : 340 });
      setTimeout(() => {
        setShown((s) => ({ ...s, [item.id]: item.decision }));
        setWord({ text: WORD[item.decision], kind: item.decision });
      }, PEAK_MS);
      setTimeout(() => {
        setWord(null);
        setFocus(null);
        busy.current = false;
        playNext();
      }, PEAK_MS + HOLD_MS);
    }, SUSPENSE_MS);
  }, []);

  // Take in a new view: queue any newly revealed squares.
  const take = useCallback(
    (v: ScreenView) => {
      setView(v);
      const first = !seen.current;
      if (first || seen.current!.round !== v.round) {
        // First load (or a new round): show what's already revealed without replaying it.
        const now: Record<string, Decision> = {};
        if (first) for (const s of v.squares) if (s.decision) now[s.id] = s.decision;
        setShown(now);
        queue.current = [];
        seen.current = { round: v.round, ids: new Set(Object.keys(now)) };
        if (first && v.stage === "ended") {
          finalePlayed.current = true;
          setFinale(true);
        }
      }
      for (const s of v.squares) {
        if (s.decision && !seen.current!.ids.has(s.id)) {
          seen.current!.ids.add(s.id);
          if (v.stage === "revealing") queue.current.push({ id: s.id, decision: s.decision });
          else setShown((x) => ({ ...x, [s.id]: s.decision! }));
        }
      }
      playNext();
    },
    [playNext],
  );

  // Poll.
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/endgame/${id}`, { cache: "no-store" });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
        if (!stop) {
          take(await res.json());
          setError(null);
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : String(e));
      }
      if (!stop) setTimeout(tick, 1000);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [id, take]);

  // The end: gold smoke once every square has been shown.
  const revealDone = !!view && view.squares.every((s) => !s.decision || shown[s.id]) && !focus;
  useEffect(() => {
    if (view?.stage !== "ended" || !revealDone || finalePlayed.current) return;
    finalePlayed.current = true;
    const t1 = setTimeout(() => {
      smoke.current?.burst(window.innerWidth / 2, window.innerHeight * 0.55, FINALE_SMOKE, {
        duration: 2600,
        count: 420,
        speed: 1.3,
        life: 6500,
      });
    }, 500);
    const t2 = setTimeout(() => setFinale(true), 2100);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [view?.stage, revealDone]);

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "f" || e.key === "F") fullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sq = view?.squares ?? [];
  const cols = sq.length > 6 ? 4 : 3;
  const rows = Math.max(2, Math.ceil(sq.length / cols));
  const slots = cols * rows;
  const allShown = sq.length > 0 && sq.every((s) => shown[s.id]);

  let caption = "";
  let sub = "";
  if (view) {
    const counted = `${view.votedCount} of ${view.total} have decided`;
    switch (view.stage) {
      case "lobby":
        caption = view.round === 1 ? "The final players" : `Round ${view.round}`;
        sub = "Will you end the game… or banish once more?";
        break;
      case "deciding":
        caption = "End the game… or banish once more?";
        sub = view.votedCount < view.total ? counted : "Everyone has decided";
        break;
      case "revealing":
        caption = "End the game… or banish once more?";
        if (allShown && !focus && view.verdict) {
          caption = view.verdict === "end" ? "Unanimous" : "The game goes on";
          sub = view.verdict === "end" ? "Every player has chosen to end the game." : "Someone must be banished.";
        }
        break;
      case "banishing":
        caption = view.attempt > 1 ? "A tie. Vote again." : "Who will be banished?";
        sub = `${view.votedCount} of ${view.total} have voted`;
        break;
      case "banished":
        caption = "The Round Table has spoken";
        break;
      case "ended":
        caption = "The game is over";
        break;
    }
  }

  return (
    <div className={`eg-stage${idle ? " idle" : ""}${focus ? " focusing" : ""}${finale ? " finale" : ""}`}>
      <canvas ref={fogRef} className="eg-fog" aria-hidden="true" />
      <div className="eg-vignette" aria-hidden="true" />

      <header className="eg-head">
        <div className="eg-kicker">
          <img src="/brand/honest-wordmark-lime.svg" alt="honest" className="eg-wordmark" />
          <span className="eg-kicker-sep" aria-hidden="true" />
          <span>The end game{view && view.stage !== "ended" ? ` · Round ${view.round}` : ""}</span>
          {view?.test && <span className="eg-test">Test</span>}
        </div>
        <h1 className="eg-caption" key={`c-${caption}`}>{caption || " "}</h1>
        <div className="eg-sub" key={`s-${sub}`}>{sub || " "}</div>
      </header>

      <main className="eg-grid" style={{ "--cols": cols, "--rows": rows } as React.CSSProperties} key={view?.round}>
        {Array.from({ length: slots }, (_, i) => {
          const s = sq[i];
          if (!s) return <div key={`empty-${i}`} className="eg-square empty" />;
          const d = shown[s.id];
          const voting = view?.stage === "deciding" || view?.stage === "banishing";
          return (
            <div
              key={s.id}
              ref={(el) => {
                squares.current[s.id] = el;
              }}
              className={`eg-square${d ? ` ${d}` : ""}${focus === s.id ? " focus" : ""}${voting && s.voted ? " voted" : ""}`}
              style={{ animationDelay: `${i * 90}ms` }}
            >
              {s.photo ? <img src={s.photo} alt="" className="eg-photo" /> : <div className="eg-initials">{initials(s.name)}</div>}
              <div className="eg-tint" />
              <span className="eg-num">{i + 1}</span>
              {voting && s.voted && <span className="eg-seal" title="Voted">✓</span>}
              {d && <span className="eg-stamp">{d === "end" ? "End" : d === "banish" ? "Banish" : "No vote"}</span>}
              <div className="eg-name">{s.name}</div>
            </div>
          );
        })}
      </main>

      <canvas ref={smokeRef} className="eg-smoke" aria-hidden="true" />
      {word && (
        <div className={`eg-word ${word.kind}`} key={word.text + focus}>
          {word.text}
        </div>
      )}
      {finale && (
        <div className="eg-finale">
          <div className="eg-confetti" aria-hidden="true">
            {CONFETTI.map((c, i) => (
              <i
                key={i}
                className={c.wide ? "wide" : ""}
                style={{ left: `${c.left}%`, background: c.color, animationDelay: `${(5.5 + Number(c.delay)).toFixed(2)}s`, animationDuration: `${c.duration}s` }}
              />
            ))}
          </div>
          <FinaleScene />
          <div className="eg-finale-head">
            <img src="/brand/honest-wordmark-lime.svg" alt="honest" className="eg-wordmark" />
            <div className="eg-finale-title">The game is over</div>
            <div className="eg-finale-kicker">The end game</div>
          </div>
        </div>
      )}

      <footer className="eg-foot">
        {error ? <span className="eg-error">⚠ {error}</span> : <span>Controlled from Slack</span>}
        <button type="button" onClick={fullscreen}>⛶ Full screen (F)</button>
      </footer>
    </div>
  );
}
