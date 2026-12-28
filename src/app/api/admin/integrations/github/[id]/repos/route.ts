import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { listGitHubConnectionRepos } from "@/lib/services/github";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    const repositories = await listGitHubConnectionRepos(user, id);
    return NextResponse.json({ repositories });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[GET /api/admin/integrations/github/[id]/repos]", error);
    return NextResponse.json(
      { error: "Failed to load GitHub repositories" },
      { status: 500 },
    );
  }
}
