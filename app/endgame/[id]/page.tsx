import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { EndgameScreen } from "@/components/EndgameScreen";

export const metadata: Metadata = { title: "The End Game" };

/** The end-game screen, for a monitor. Controlled from Slack. */
export default async function EndgamePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  return <EndgameScreen id={(await params).id} />;
}
