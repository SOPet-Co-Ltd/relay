import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { listProjectIdsWithPermission } from "@/lib/services/projects";
import { searchWorkspaceBacklogItems } from "@/lib/services/backlog";

export async function GET(req: Request) {
  try {
    const user = await requireSession();
    const { searchParams } = new URL(req.url);
    const page = Math.max(
      1,
      Number.parseInt(searchParams.get("page") ?? "1", 10) || 1,
    );
    const allowedProjectIds = await listProjectIdsWithPermission(
      user,
      "backlog.view",
    );
    if (allowedProjectIds !== null && allowedProjectIds.length === 0) {
      return NextResponse.json({
        items: [],
        page,
        pageSize: 50,
        total: 0,
        totalPages: 1,
      });
    }
    const result = await searchWorkspaceBacklogItems({
      q: searchParams.get("q") ?? undefined,
      page,
      allowedProjectIds,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to search backlog items" },
      { status: 500 },
    );
  }
}
