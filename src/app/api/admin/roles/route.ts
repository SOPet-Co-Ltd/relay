import { NextResponse } from "next/server";
import { z } from "zod";
import { IAM_PERMISSIONS } from "@/lib/iam";
import { PROJECT_ROLE_VALUES } from "@/lib/project-access";
import { requireRole } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  createIamRole,
  listWorkspaceIamRolesFresh,
} from "@/lib/services/iam-roles";

const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240).optional().default(""),
  baseRole: z.enum(PROJECT_ROLE_VALUES),
  permissions: z.array(z.enum(IAM_PERMISSIONS)).default([]),
});

export async function GET() {
  try {
    await requireRole(["ADMIN"]);
    const roles = await listWorkspaceIamRolesFresh();
    return NextResponse.json({ roles });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[GET /api/admin/roles]", error);
    return NextResponse.json(
      { error: "Failed to load IAM roles" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireRole(["ADMIN"]);
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = createRoleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const role = await createIamRole(admin, parsed.data);
    return NextResponse.json({ role }, { status: 201 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[POST /api/admin/roles]", error);
    return NextResponse.json(
      { error: "Failed to create IAM role" },
      { status: 500 },
    );
  }
}
