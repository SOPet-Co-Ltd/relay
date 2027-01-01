import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  createPersonalEffort,
  listPersonalEfforts,
} from "@/lib/services/personal-efforts";
import { personalEffortCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  try {
    const user = await requireSession();
    const url = new URL(req.url);
    const pageRaw = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
    const result = await listPersonalEfforts(user, {
      from: url.searchParams.get("from")?.trim() || undefined,
      to: url.searchParams.get("to")?.trim() || undefined,
      projectId: url.searchParams.get("projectId")?.trim() || undefined,
      actorId: url.searchParams.get("actorId")?.trim() || undefined,
      category: url.searchParams.get("category")?.trim() || undefined,
      role: url.searchParams.get("role")?.trim() || undefined,
      page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to load personal effort logs" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireSession();
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = personalEffortCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const created = await createPersonalEffort(user, parsed.data);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to log personal effort" },
      { status: 500 },
    );
  }
}
