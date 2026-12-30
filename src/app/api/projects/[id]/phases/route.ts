import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { canViewProjectSection } from "@/lib/project-access";
import { ServiceError } from "@/lib/services/errors";
import { getProjectAccess } from "@/lib/services/projects";
import { createPhase, listProjectPhases } from "@/lib/services/phases";
import { phaseCreateSchema } from "@/lib/validators";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireSession();
    const { id } = await context.params;
    const access = await getProjectAccess(user, id);
    if (!access || !canViewProjectSection(access, "planning")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const result = await listProjectPhases(id);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[GET /api/projects/[id]/phases]", error);
    return NextResponse.json(
      { error: "Failed to load phases" },
      { status: 500 },
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireSession();
    const { id } = await context.params;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = phaseCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const phase = await createPhase(user, id, parsed.data);
    return NextResponse.json({ phase }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[POST /api/projects/[id]/phases]", error);
    return NextResponse.json(
      { error: "Failed to create phase" },
      { status: 500 },
    );
  }
}
