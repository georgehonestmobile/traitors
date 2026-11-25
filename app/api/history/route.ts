import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { getCurrentGame } from "@/lib/game";
import { setCorrection } from "@/lib/history";
import { getStore } from "@/lib/store";

/**
 * Correct a vote in the who-voted-for-whom table (the round's result is unchanged).
 * Body: { roundId, voterId, targetId }: targetId a player id, null for "no vote", or omitted with
 * `clear: true` to show the recorded vote again.
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const game = await getCurrentGame();
  const round = await getStore().getRound(String(body.roundId ?? ""));
  if (!round || round.gameId !== game.id) return NextResponse.json({ error: "That round isn't in this game." }, { status: 400 });
  const voterId = String(body.voterId ?? "");
  if (!voterId) return NextResponse.json({ error: "Choose who voted." }, { status: 400 });
  const targetId = body.clear ? undefined : body.targetId ? String(body.targetId) : null;
  await setCorrection(game.id, round.id, voterId, targetId);
  return NextResponse.json({ ok: true });
}
