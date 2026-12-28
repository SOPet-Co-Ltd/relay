import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { createTaskBranch } from "@/lib/services/github";
import { taskGitBranchCreateSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = taskGitBranchCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }
    const result = await createTaskBranch(user, id, parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[POST /api/tasks/[id]/git/branch]", error);
    return NextResponse.json(
      { error: "Failed to create branch" },
      { status: 500 },
    );
  }
}
