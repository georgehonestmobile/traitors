import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { cancelEndgame, EndgameError, next, startEndgame } from "@/lib/endgame";
import { listPlayers } from "@/lib/slack";

/**
 * The end game (admin only).
 * Body: { action }
 *   start { playerIds, controllerId, test? }   start it: the controller gets the controls in a Slack DM.
 *                                       A test sends every ballot to the controller and changes nothing in the game.
 *   next { id, force?, ending? }        the controller's "Next", from the admin page as a backup
 *                                       (ending: "happy" or "sad", when the game is about to end)
 *   cancel { id }                       stop it
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "start") {
      const ids: string[] = Array.isArray(body.playerIds) ? body.playerIds.map(String) : [];
      const directory = await listPlayers();
      const players = ids
        .map((id) => directory.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => !!p)
        .map((p) => ({ id: p.id, name: p.name, ...(p.photo || p.avatar ? { photo: p.photo || p.avatar } : {}) }));
      const h = req.headers;
      const host = h.get("x-forwarded-host") ?? h.get("host");
      const baseUrl = host ? `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}` : new URL(req.url).origin;
      const eg = await startEndgame({ players, controllerId: String(body.controllerId ?? ""), baseUrl, test: body.test === true });
      return NextResponse.json({ ok: true, id: eg.id });
    }
    if (body.action === "next") {
      const ending = body.ending === "happy" || body.ending === "sad" ? body.ending : undefined;
      const eg = await next(String(body.id ?? ""), { force: body.force === true, ending });
      return NextResponse.json({ ok: true, stage: eg.stage, step: eg.step });
    }
    if (body.action === "cancel") {
      await cancelEndgame(String(body.id ?? ""));
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    const status = e instanceof EndgameError ? 400 : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status });
  }
}
