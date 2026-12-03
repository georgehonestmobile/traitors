"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { meetingAction } from "./meetingApi";

/**
 * Meeting banishments: enter an office voter's paper vote as they reveal it.
 * `kind` "tiebreak": their paper vote in a tiebreak re-vote (the tied players only).
 * `kind` "advance": before votes are requested, mark them as not coming and enter their advance vote.
 */
export function PaperVoteSelect({
  roundId,
  voterId,
  targetId,
  players,
  kind = "paper",
}: {
  kind?: "paper" | "tiebreak" | "advance";
  roundId: string;
  voterId: string;
  /** Entered so far: a player id, null for blank, undefined if not yet. */
  targetId?: string | null;
  players: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const value = targetId === undefined ? "" : targetId === null ? "blank" : targetId;

  async function change(v: string) {
    setBusy(true);
    try {
      const chosen = v === "blank" ? null : v;
      if (kind === "tiebreak") {
        const res = await fetch(`/api/rounds/${roundId}/reveal`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "revote-paper", voterId, targetId: chosen }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Something went wrong.");
      } else if (kind === "advance") {
        const name = players.find((p) => p.id === voterId)?.name ?? "them";
        if (chosen && targetId === undefined && !window.confirm(`Mark ${name} as not coming, with an advance vote for ${players.find((p) => p.id === chosen)?.name}?`)) return;
        await meetingAction(roundId, { action: "advance", voterId, targetId: chosen });
      } else {
        await meetingAction(roundId, { action: "paper", voterId, targetId: chosen });
      }
      router.refresh();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <select
      className={`paper-select${value ? " set" : ""}`}
      value={value}
      disabled={busy}
      onChange={(e) => change(e.target.value)}
      aria-label={kind === "tiebreak" ? "Their tiebreak paper vote" : kind === "advance" ? "Enter an advance vote for them" : "Their paper vote"}
      title={kind === "advance" ? "Can't vote in Slack? Mark them as not coming and enter their advance vote" : undefined}
    >
      {!value && <option value="" disabled>{kind === "tiebreak" ? "⚖️ Tiebreak vote…" : kind === "advance" ? "Waiting… (enter for them)" : "📝 Paper vote…"}</option>}
      {players.map((p) => (
        <option key={p.id} value={p.id}>{p.id === voterId ? `${p.name} (self)` : p.name}</option>
      ))}
      <option value="blank">{kind === "advance" ? (value ? "Clear this vote" : "Not coming, no vote") : "Blank / no vote"}</option>
    </select>
  );
}
