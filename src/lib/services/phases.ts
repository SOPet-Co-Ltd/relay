import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { recordActivity } from "@/lib/activity-log";
import {
  formatCalendarDateString,
  parseCalendarDateString,
} from "@/lib/bangkok-calendar";
import { prisma } from "@/lib/db";
import { canEditPbiRequirements, type SessionUser } from "@/lib/permissions";
import {
  computePhaseRollup,
  type PhaseRequirementRef,
  type PhaseRollup,
  type PhaseSprintRef,
} from "@/lib/phase-planning";
import { ServiceError } from "@/lib/services/errors";
import {
  assertProjectAcceptsWrites,
  getProject,
  getProjectAccess,
} from "@/lib/services/projects";
import { getCurrentWorkspace } from "@/lib/workspace";
import type { phaseCreateSchema, phaseUpdateSchema } from "@/lib/validators";

type CreateInput = z.infer<typeof phaseCreateSchema>;
type UpdateInput = z.infer<typeof phaseUpdateSchema>;

const sprintSelect = {
  id: true,
  number: true,
  name: true,
  startDate: true,
  endDate: true,
  state: true,
} as const;

const phaseInclude = {
  sprints: {
    select: sprintSelect,
    orderBy: [{ startDate: "asc" as const }, { number: "asc" as const }],
  },
  functionalRequirements: {
    orderBy: [{ seq: "asc" as const }],
    select: {
      id: true,
      seq: true,
      funcReqId: true,
      pageModule: true,
      title: true,
      workItemType: true,
      backlogItems: {
        orderBy: [{ rank: "asc" as const }, { code: "asc" as const }],
        select: {
          id: true,
          code: true,
          title: true,
          kind: true,
          status: true,
          storyPoints: true,
          effortEstimate: true,
          sprint: { select: sprintSelect },
          sprintCompleted: { select: sprintSelect },
          tasks: {
            orderBy: [{ code: "asc" as const }],
            select: {
              id: true,
              code: true,
              title: true,
              status: true,
              kind: true,
              effort: true,
              developerEffort: true,
              qaEffort: true,
              sprint: { select: sprintSelect },
            },
          },
        },
      },
    },
  },
};

function serializeSprint(
  sprint: {
    id: string;
    number: number;
    name: string;
    startDate: Date;
    endDate: Date;
    state: string;
  } | null,
): PhaseSprintRef | null {
  if (!sprint) return null;
  const startDate = formatCalendarDateString(sprint.startDate);
  const endDate = formatCalendarDateString(sprint.endDate);
  if (!startDate || !endDate) return null;
  return {
    id: sprint.id,
    number: sprint.number,
    name: sprint.name,
    startDate,
    endDate,
    state: sprint.state,
  };
}

function serializePhaseRow(row: {
  id: string;
  projectId: string;
  name: string;
  description: string;
  startDate: Date | null;
  endDate: Date | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  sprints: Array<{
    id: string;
    number: number;
    name: string;
    startDate: Date;
    endDate: Date;
    state: string;
  }>;
  functionalRequirements: Array<{
    id: string;
    seq: number;
    funcReqId: string;
    pageModule: string;
    title: string;
    workItemType: string;
    backlogItems: Array<{
      id: string;
      code: string;
      title: string;
      kind: string;
      status: string;
      storyPoints: number | null;
      effortEstimate: number | null;
      sprint: {
        id: string;
        number: number;
        name: string;
        startDate: Date;
        endDate: Date;
        state: string;
      } | null;
      sprintCompleted: {
        id: string;
        number: number;
        name: string;
        startDate: Date;
        endDate: Date;
        state: string;
      } | null;
      tasks: Array<{
        id: string;
        code: string;
        title: string;
        status: string;
        kind: string;
        effort: number | null;
        developerEffort: number | null;
        qaEffort: number | null;
        sprint: {
          id: string;
          number: number;
          name: string;
          startDate: Date;
          endDate: Date;
          state: string;
        } | null;
      }>;
    }>;
  }>;
}) {
  const startDate = row.startDate
    ? formatCalendarDateString(row.startDate)
    : null;
  const endDate = row.endDate ? formatCalendarDateString(row.endDate) : null;

  const requirements: PhaseRequirementRef[] = row.functionalRequirements.map(
    (fr) => ({
      id: fr.id,
      funcReqId: fr.funcReqId,
      pageModule: fr.pageModule,
      title: fr.title,
      workItemType: fr.workItemType,
      backlogItems: fr.backlogItems.map((pbi) => ({
        id: pbi.id,
        code: pbi.code,
        title: pbi.title,
        kind: pbi.kind,
        status: pbi.status,
        storyPoints: pbi.storyPoints,
        effortEstimate: pbi.effortEstimate,
        sprint: serializeSprint(pbi.sprint),
        sprintCompleted: serializeSprint(pbi.sprintCompleted),
        tasks: pbi.tasks.map((t) => ({
          id: t.id,
          code: t.code,
          title: t.title,
          status: t.status,
          kind: t.kind,
          effort: t.effort,
          developerEffort: t.developerEffort,
          qaEffort: t.qaEffort,
          sprint: serializeSprint(t.sprint),
        })),
      })),
    }),
  );

  const pinnedSprints: PhaseSprintRef[] = row.sprints
    .map(serializeSprint)
    .filter((s): s is PhaseSprintRef => s !== null);

  const rollup: PhaseRollup = computePhaseRollup({
    startDate,
    endDate,
    requirements,
    pinnedSprints,
  });

  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    startDate,
    endDate,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    pinnedSprintIds: row.sprints.map((s) => s.id),
    functionalRequirements: requirements,
    rollup,
  };
}

export type SerializedPhase = ReturnType<typeof serializePhaseRow>;

function revalidatePhasePaths(projectId: string) {
  revalidatePath(`/projects/${projectId}/phases`);
  revalidatePath(`/projects/${projectId}/requirements`);
  revalidatePath(`/projects/${projectId}`);
}

async function assertCanManagePhases(user: SessionUser, projectId: string) {
  const access = await getProjectAccess(user, projectId);
  if (
    canEditPbiRequirements(user.role) ||
    canEditPbiRequirements(access.effectiveRole)
  ) {
    return;
  }
  throw new ServiceError("Only PM and admin can manage phases", 403);
}

async function assertFrsInProject(
  frIds: string[] | undefined,
  projectId: string,
) {
  if (!frIds || frIds.length === 0) return;
  const count = await prisma.functionalRequirement.count({
    where: { id: { in: frIds }, projectId },
  });
  if (count !== frIds.length) {
    throw new ServiceError(
      "Functional requirement not found in this project",
      400,
    );
  }
}

async function assertSprintsInProject(
  sprintIds: string[] | undefined,
  projectId: string,
) {
  if (!sprintIds || sprintIds.length === 0) return;
  const count = await prisma.sprint.count({
    where: { id: { in: sprintIds }, projectId },
  });
  if (count !== sprintIds.length) {
    throw new ServiceError("Sprint not found in this project", 400);
  }
}

function parseOptionalDate(
  value: string | null | undefined,
  label: string,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const parsed = parseCalendarDateString(value);
  if (!parsed) {
    throw new ServiceError(`${label} must be YYYY-MM-DD`, 400);
  }
  return parsed;
}

export async function listProjectPhaseOptions(projectId: string) {
  const rows = await prisma.phase.findMany({
    where: { projectId },
    select: {
      id: true,
      name: true,
      startDate: true,
      endDate: true,
      sortOrder: true,
    },
    orderBy: [{ sortOrder: "asc" }, { startDate: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    startDate: row.startDate ? formatCalendarDateString(row.startDate) : null,
    endDate: row.endDate ? formatCalendarDateString(row.endDate) : null,
  }));
}

export async function listProjectPhases(projectId: string) {
  const project = await getProject(projectId);
  const [phases, allRequirements] = await Promise.all([
    prisma.phase.findMany({
      where: { projectId: project.id },
      include: phaseInclude,
      orderBy: [{ sortOrder: "asc" }, { startDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.functionalRequirement.findMany({
      where: { projectId: project.id },
      select: {
        id: true,
        seq: true,
        funcReqId: true,
        pageModule: true,
        title: true,
        phaseId: true,
      },
      orderBy: [{ seq: "asc" }],
    }),
  ]);

  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      status: project.status,
    },
    phases: phases.map(serializePhaseRow),
    requirements: allRequirements,
  };
}

export async function listProjectPlanningWorkspace(projectId: string) {
  const project = await getProject(projectId);
  const [phases, requirements, pbis, sprints] = await Promise.all([
    prisma.phase.findMany({
      where: { projectId: project.id },
      include: phaseInclude,
      orderBy: [{ sortOrder: "asc" }, { startDate: "asc" }, { createdAt: "asc" }],
    }),
    prisma.functionalRequirement.findMany({
      where: { projectId: project.id },
      include: {
        phase: {
          select: { id: true, name: true, startDate: true, endDate: true },
        },
        requestBy: {
          select: { id: true, name: true, username: true, role: true },
        },
        recordBy: {
          select: { id: true, name: true, username: true, role: true },
        },
        backlogItems: {
          select: {
            id: true,
            code: true,
            title: true,
            kind: true,
            status: true,
            functionalRequirementId: true,
          },
          orderBy: [{ rank: "asc" }, { code: "asc" }],
        },
      },
      orderBy: [{ seq: "asc" }],
    }),
    prisma.backlogItem.findMany({
      where: { projectId: project.id, kind: "PBI" },
      select: {
        id: true,
        code: true,
        title: true,
        kind: true,
        status: true,
        functionalRequirementId: true,
      },
      orderBy: [{ rank: "asc" }, { code: "asc" }],
    }),
    prisma.sprint.findMany({
      where: { projectId: project.id },
      select: sprintSelect,
      orderBy: [{ startDate: "asc" }, { number: "asc" }],
    }),
  ]);

  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      status: project.status,
    },
    phases: phases.map(serializePhaseRow),
    requirements: requirements.map((r) => ({
      ...r,
      phase: r.phase
        ? {
            id: r.phase.id,
            name: r.phase.name,
            startDate: r.phase.startDate
              ? formatCalendarDateString(r.phase.startDate)
              : null,
            endDate: r.phase.endDate
              ? formatCalendarDateString(r.phase.endDate)
              : null,
          }
        : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    pbis,
    sprints: sprints
      .map(serializeSprint)
      .filter((s): s is PhaseSprintRef => s !== null),
  };
}

export async function createPhase(
  user: SessionUser,
  projectId: string,
  input: CreateInput,
) {
  await assertCanManagePhases(user, projectId);
  const project = await getProject(projectId);
  assertProjectAcceptsWrites(project);
  await Promise.all([
    assertFrsInProject(input.functionalRequirementIds, project.id),
    assertSprintsInProject(input.sprintIds, project.id),
  ]);

  const startDate = parseOptionalDate(input.startDate, "Start date") ?? null;
  const endDate = parseOptionalDate(input.endDate, "End date") ?? null;
  if (startDate && endDate && endDate < startDate) {
    throw new ServiceError("End date must be on or after start date", 400);
  }

  const created = await prisma.$transaction(async (tx) => {
    const agg = await tx.phase.aggregate({
      where: { projectId: project.id },
      _max: { sortOrder: true },
    });
    const sortOrder = input.sortOrder ?? (agg._max.sortOrder ?? -1) + 1;
    const row = await tx.phase.create({
      data: {
        projectId: project.id,
        name: input.name,
        description: input.description ?? "",
        startDate,
        endDate,
        sortOrder,
        ...(input.sprintIds && input.sprintIds.length > 0
          ? { sprints: { connect: input.sprintIds.map((id) => ({ id })) } }
          : {}),
      },
      select: { id: true },
    });
    if (
      input.functionalRequirementIds &&
      input.functionalRequirementIds.length > 0
    ) {
      await tx.functionalRequirement.updateMany({
        where: {
          id: { in: input.functionalRequirementIds },
          projectId: project.id,
        },
        data: { phaseId: row.id },
      });
    }
    return tx.phase.findUniqueOrThrow({
      where: { id: row.id },
      include: phaseInclude,
    });
  });

  await recordActivity({
    actorId: user.id,
    action: "phase.create",
    targetType: "project",
    targetId: project.id,
    summary: `Created phase “${created.name}”`,
  });
  revalidatePhasePaths(project.id);
  return serializePhaseRow(created);
}

export async function updatePhase(
  user: SessionUser,
  id: string,
  input: UpdateInput,
) {
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.phase.findFirst({
    where: { id, project: { workspaceId: workspace.id } },
    include: { project: true },
  });
  if (!existing) {
    throw new ServiceError("Phase not found", 404);
  }
  await assertCanManagePhases(user, existing.projectId);
  assertProjectAcceptsWrites(existing.project);
  await Promise.all([
    input.functionalRequirementIds !== undefined
      ? assertFrsInProject(
          input.functionalRequirementIds,
          existing.projectId,
        )
      : Promise.resolve(),
    input.sprintIds !== undefined
      ? assertSprintsInProject(input.sprintIds, existing.projectId)
      : Promise.resolve(),
  ]);

  const nextStart =
    input.startDate !== undefined
      ? parseOptionalDate(input.startDate, "Start date") ?? null
      : existing.startDate;
  const nextEnd =
    input.endDate !== undefined
      ? parseOptionalDate(input.endDate, "End date") ?? null
      : existing.endDate;
  if (nextStart && nextEnd && nextEnd < nextStart) {
    throw new ServiceError("End date must be on or after start date", 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.phase.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.startDate !== undefined ? { startDate: nextStart } : {}),
        ...(input.endDate !== undefined ? { endDate: nextEnd } : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
        ...(input.sprintIds !== undefined
          ? { sprints: { set: input.sprintIds.map((id) => ({ id })) } }
          : {}),
      },
    });

    if (input.functionalRequirementIds !== undefined) {
      const nextIds = input.functionalRequirementIds;
      await tx.functionalRequirement.updateMany({
        where: {
          projectId: existing.projectId,
          phaseId: existing.id,
          ...(nextIds.length > 0 ? { id: { notIn: nextIds } } : {}),
        },
        data: { phaseId: null },
      });
      if (nextIds.length > 0) {
        await tx.functionalRequirement.updateMany({
          where: {
            projectId: existing.projectId,
            id: { in: nextIds },
          },
          data: { phaseId: existing.id },
        });
      }
    }

    return tx.phase.findUniqueOrThrow({
      where: { id: existing.id },
      include: phaseInclude,
    });
  });

  await recordActivity({
    actorId: user.id,
    action: "phase.update",
    targetType: "project",
    targetId: existing.projectId,
    summary: `Updated phase “${updated.name}”`,
  });
  revalidatePhasePaths(existing.projectId);
  return serializePhaseRow(updated);
}

export async function deletePhase(user: SessionUser, id: string) {
  const workspace = await getCurrentWorkspace();
  const existing = await prisma.phase.findFirst({
    where: { id, project: { workspaceId: workspace.id } },
    include: { project: true },
  });
  if (!existing) {
    throw new ServiceError("Phase not found", 404);
  }
  await assertCanManagePhases(user, existing.projectId);
  assertProjectAcceptsWrites(existing.project);

  await prisma.phase.delete({ where: { id: existing.id } });
  await recordActivity({
    actorId: user.id,
    action: "phase.delete",
    targetType: "project",
    targetId: existing.projectId,
    summary: `Deleted phase “${existing.name}”`,
  });
  revalidatePhasePaths(existing.projectId);
}
