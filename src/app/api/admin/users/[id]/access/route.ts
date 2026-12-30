import { NextResponse } from "next/server";
import { z } from "zod";
import { IAM_PERMISSIONS } from "@/lib/iam";
import { requireRole } from "@/lib/session";
import { ServiceError } from "@/lib/services/errors";
import {
  getUserProjectAccessForAdmin,
  setUserProjectAccess,
} from "@/lib/services/projects";

type Ctx = { params: Promise<{ id: string }> };

const membershipSchema = z.object({
  projectId: z.string().min(1),
  iamRoleId: z.string().min(1),
  customRoleName: z.string().trim().max(40).optional().default(""),
  useCustomPermissions: z.boolean().default(false),
  permissions: z.array(z.enum(IAM_PERMISSIONS)).default([]),
});

const putAccessSchema = z.object({
  memberships: z.array(membershipSchema).max(200),
});

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const admin = await requireRole(["ADMIN"]);
    const { id } = await ctx.params;
    const data = await getUserProjectAccessForAdmin(admin, id);
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[GET /api/admin/users/[id]/access]", error);
    return NextResponse.json(
      { error: "Failed to load user access" },
      { status: 500 },
    );
  }
}

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const admin = await requireRole(["ADMIN"]);
    const { id } = await ctx.params;
    const body = await req.json().catch(() => null);
    if (body === null) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsed = putAccessSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const data = await setUserProjectAccess(admin, id, parsed.data.memberships);
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[PUT /api/admin/users/[id]/access]", error);
    return NextResponse.json(
      { error: "Failed to update user access" },
      { status: 500 },
    );
  }
}
