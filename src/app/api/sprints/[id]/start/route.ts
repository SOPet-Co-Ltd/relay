import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  getActiveSprintSummaryForSprintId,
  startSprint,
} from "@/lib/services/sprints";
import { sprintStartSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  let sprintId = "";
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    sprintId = id;
    const body = await req.json().catch(() => ({}));
    const parsed = sprintStartSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const sprint = await startSprint(user, id, parsed.data);
    return NextResponse.json({ sprint });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      if (error.status === 409 && sprintId) {
        const activeSprint = await getActiveSprintSummaryForSprintId(
          sprintId,
        ).catch(() => null);
        return NextResponse.json(
          { error: error.message, activeSprint },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: "Failed to start sprint" },
      { status: 500 },
    );
  }
}
