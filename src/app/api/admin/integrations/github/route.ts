import { NextResponse } from "next/server";
import { canManageGitIntegrations } from "@/lib/permissions";
import { requireSession } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  getGitHubConnectionSummary,
  upsertGitHubConnection,
} from "@/lib/services/github";
import { githubConnectionUpsertSchema } from "@/lib/validators";

export async function GET() {
  try {
    const user = await requireSession();
    if (!canManageGitIntegrations(user.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const connection = await getGitHubConnectionSummary();
    return NextResponse.json({ connection });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[GET /api/admin/integrations/github]", error);
    return NextResponse.json(
      { error: "Failed to load GitHub connection" },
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
    const parsed = githubConnectionUpsertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }
    const result = await upsertGitHubConnection(user, parsed.data);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[POST /api/admin/integrations/github]", error);
    return NextResponse.json(
      { error: "Failed to save GitHub connection" },
      { status: 500 },
    );
  }
}
