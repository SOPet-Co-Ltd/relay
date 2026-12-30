import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { messageSchema } from "@/lib/validators";
import {
  listThreadMessages,
  postThreadMessage,
  resolveTaskThread,
} from "@/lib/services/chat";
import { ServiceError } from "@/lib/services/errors";
import { requireProjectPermission } from "@/lib/services/projects";
import { getTask } from "@/lib/services/tasks";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    const task = await getTask(id);
    await requireProjectPermission(user, task.projectId, "tasks.view");
    const thread = await resolveTaskThread(task.id);
    const { searchParams } = new URL(req.url);
    const result = await listThreadMessages(thread, {
      before: searchParams.get("before"),
      limit: Number.parseInt(searchParams.get("limit") ?? "50", 10) || 50,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to load messages" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireSession();
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = messageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const thread = await resolveTaskThread(id);
    const message = await postThreadMessage(user, thread, parsed.data.body);
    return NextResponse.json({ message }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to send message" },
      { status: 500 },
    );
  }
}
