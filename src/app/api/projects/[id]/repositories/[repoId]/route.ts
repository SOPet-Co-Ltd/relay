import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  detachProjectRepository,
  updateProjectRepository,
} from "@/lib/services/github";
import { projectRepositoryUpdateSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string; repoId: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id, repoId } = await ctx.params;
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = projectRepositoryUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }
    const repository = await updateProjectRepository(
      user,
      id,
      repoId,
      parsed.data,
    );
    return NextResponse.json({ repository });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[PATCH /api/projects/[id]/repositories/[repoId]]", error);
    return NextResponse.json(
      { error: "Failed to update repository" },
      { status: 500 },
    );
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id, repoId } = await ctx.params;
    await detachProjectRepository(user, id, repoId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[DELETE /api/projects/[id]/repositories/[repoId]]", error);
    return NextResponse.json(
      { error: "Failed to detach repository" },
      { status: 500 },
    );
  }
}
