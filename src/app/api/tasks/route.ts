import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  listProjectIdsWithPermission,
  requireProjectPermission,
} from "@/lib/services/projects";
import { listTasks } from "@/lib/services/tasks";

export async function GET(req: Request) {
  try {
    const user = await requireSession();
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get("project") ?? undefined;
    const kindParam = searchParams.get("kind");
    const kind =
      kindParam === "PBI" || kindParam === "BUG" ? kindParam : undefined;
    let allowedProjectIds: string[] | null = null;
    if (projectId) {
      await requireProjectPermission(user, projectId, "tasks.view");
    } else {
      allowedProjectIds = await listProjectIdsWithPermission(
        user,
        "tasks.view",
      );
      if (allowedProjectIds !== null && allowedProjectIds.length === 0) {
        return NextResponse.json({ tasks: [] });
      }
    }
    const result = await listTasks({
      projectId,
      sprintId: searchParams.get("sprint") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      kind,
      ownerId: searchParams.get("owner") ?? undefined,
      allowedProjectIds,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to list tasks" },
      { status: 500 },
    );
  }
}
