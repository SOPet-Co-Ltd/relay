import { NextResponse } from "next/server";
import { requireSession } from "@/lib/session";
import { testCaseCreateSchema } from "@/lib/validators";
import {
  listProjectIdsWithPermission,
  requireProjectPermission,
  userHasPermissionInAnyProject,
} from "@/lib/services/projects";
import { createTestCase, listTestCases } from "@/lib/services/test-cases";
import { ServiceError } from "@/lib/services/errors";

export async function GET(req: Request) {
  try {
    const user = await requireSession();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status") ?? undefined;
    const suite = searchParams.get("suite") ?? undefined;
    const priority = searchParams.get("priority") ?? undefined;
    const platform = searchParams.get("platform") ?? undefined;
    const q = searchParams.get("q") ?? undefined;
    const taskId = searchParams.get("taskId") ?? undefined;
    const backlogItemId = searchParams.get("backlogItemId") ?? undefined;
    const projectId = searchParams.get("projectId") ?? undefined;
    let allowedProjectIds: string[] | null = null;
    if (projectId) {
      await requireProjectPermission(user, projectId, "test_cases.view");
    } else {
      if (!(await userHasPermissionInAnyProject(user, "test_cases.view"))) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      allowedProjectIds = await listProjectIdsWithPermission(
        user,
        "test_cases.view",
      );
    }
    const page = Math.max(
      1,
      Number.parseInt(searchParams.get("page") ?? "1", 10) || 1,
    );

    const result = await listTestCases({
      status,
      suite,
      priority,
      platform,
      q,
      page,
      taskId,
      backlogItemId,
      projectId,
      allowedProjectIds,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: "Failed to list test cases" },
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
    const parsed = testCaseCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const testCase = await createTestCase(user, parsed.data);
    return NextResponse.json({ testCase }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        {
          error: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: "Failed to create test case" },
      { status: 500 },
    );
  }
}
