import { NextResponse } from "next/server";
import { z } from "zod";
import { IAM_PERMISSIONS } from "@/lib/iam";
import { PROJECT_ROLE_VALUES } from "@/lib/project-access";
import { requireRole } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  deleteIamRole,
  resetBuiltInIamRole,
  updateIamRole,
} from "@/lib/services/iam-roles";

type Ctx = { params: Promise<{ id: string }> };

const updateRoleSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(240).optional(),
  baseRole: z.enum(PROJECT_ROLE_VALUES).optional(),
  permissions: z.array(z.enum(IAM_PERMISSIONS)).optional(),
  resetToDefault: z.boolean().optional(),
});

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const admin = await requireRole(["ADMIN"]);
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = updateRoleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }
    if (parsed.data.resetToDefault) {
      const role = await resetBuiltInIamRole(admin, id);
      return NextResponse.json({ role });
    }
    const role = await updateIamRole(admin, id, {
      name: parsed.data.name,
      description: parsed.data.description,
      baseRole: parsed.data.baseRole,
      permissions: parsed.data.permissions,
    });
    return NextResponse.json({ role });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[PATCH /api/admin/roles/[id]]", error);
    return NextResponse.json(
      { error: "Failed to update IAM role" },
      { status: 500 },
    );
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const admin = await requireRole(["ADMIN"]);
    const { id } = await ctx.params;
    const result = await deleteIamRole(admin, id);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[DELETE /api/admin/roles/[id]]", error);
    return NextResponse.json(
      { error: "Failed to delete IAM role" },
      { status: 500 },
    );
  }
}
