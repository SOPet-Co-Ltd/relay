import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { unlinkTaskGitLink } from "@/lib/services/github";

type Ctx = { params: Promise<{ id: string; linkId: string }> };

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id, linkId } = await ctx.params;
    await unlinkTaskGitLink(user, id, linkId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[DELETE /api/tasks/[id]/git/[linkId]]", error);
    return NextResponse.json(
      { error: "Failed to unlink Git item" },
      { status: 500 },
    );
  }
}
