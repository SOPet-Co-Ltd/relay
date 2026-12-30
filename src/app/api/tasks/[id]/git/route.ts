import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { listTaskGitLinks } from "@/lib/services/github";
import { requireProjectPermission } from "@/lib/services/projects";
import { getTask } from "@/lib/services/tasks";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    const task = await getTask(id);
    await requireProjectPermission(user, task.projectId, "tasks.view");
    const links = await listTaskGitLinks(task.id);
    return NextResponse.json({ links });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[GET /api/tasks/[id]/git]", error);
    return NextResponse.json(
      { error: "Failed to load task Git links" },
      { status: 500 },
    );
  }
}
