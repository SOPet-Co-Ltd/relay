import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import { deletePhase, updatePhase } from "@/lib/services/phases";
import { phaseUpdateSchema } from "@/lib/validators";

export async function PATCH(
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
    const parsed = phaseUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const phase = await updatePhase(user, id, parsed.data);
    return NextResponse.json({ phase });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[PATCH /api/phases/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update phase" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireSession();
    const { id } = await context.params;
    await deletePhase(user, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[DELETE /api/phases/[id]]", error);
    return NextResponse.json(
      { error: "Failed to delete phase" },
      { status: 500 },
    );
  }
}
