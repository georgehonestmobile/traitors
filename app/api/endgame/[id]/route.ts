import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { screenView } from "@/lib/endgame";

export const dynamic = "force-dynamic";

/** What the screen shows (polled). Only what has been revealed. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const view = await screenView((await params).id);
  if (!view) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json(view, { headers: { "Cache-Control": "no-store" } });
}
