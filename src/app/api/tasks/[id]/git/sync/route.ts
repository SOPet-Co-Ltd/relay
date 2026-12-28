import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { syncTaskGitLinks } from "@/lib/services/github";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    const result = await syncTaskGitLinks(user, id);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[POST /api/tasks/[id]/git/sync]", error);
    return NextResponse.json(
      { error: "Failed to sync Git status" },
      { status: 500 },
    );
  }
}
