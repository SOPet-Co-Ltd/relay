import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyModulePreset,
  BUILT_IN_ROLE_DEFAULTS,
  deriveVisibleSectionsFromPermissions,
  hasPermission,
  IAM_MODULES,
  IAM_PERMISSIONS,
  READ_ONLY_PERMISSIONS,
  resolveEffectivePermissions,
  togglePermissionWithDependencies,
} from "./iam";
import {
  canEditTaskEffortWithIam,
  canEditWorkLogEffortWithIam,
} from "./permissions";
import {
  canViewProjectSection,
  resolveProjectAccessFromMembership,
} from "./project-access";

describe("IAM catalog and resolution", () => {
  it("contains 49 unique permission keys mapped across 9 modules", () => {
    assert.equal(IAM_MODULES.length, 9);
    assert.equal(IAM_PERMISSIONS.length, 49);
    assert.equal(new Set(IAM_PERMISSIONS).size, IAM_PERMISSIONS.length);

    const moduleKeys = IAM_MODULES.flatMap((m) =>
      m.permissions.map((p) => p.key),
    );
    assert.equal(moduleKeys.length, IAM_PERMISSIONS.length);
    assert.deepEqual(new Set(moduleKeys), new Set(IAM_PERMISSIONS));
  });

  it("grants workspace ADMIN all 49 permissions regardless of membership", () => {
    const perms = resolveEffectivePermissions({
      userRole: "ADMIN",
      membership: null,
    });
    assert.equal(perms.length, IAM_PERMISSIONS.length);
    assert.equal(hasPermission(perms, "backlog.create_bug"), true);
    assert.equal(hasPermission(perms, "tickets.triage"), true);
    assert.equal(hasPermission(perms, "releases.manage"), true);
    assert.equal(hasPermission(perms, "tasks.edit_own_effort"), true);
  });

  it("grants tasks.edit_own_effort to QA, DEVELOPER, and PM presets only", () => {
    assert.equal(
      BUILT_IN_ROLE_DEFAULTS.QA.permissions.includes("tasks.edit_own_effort"),
      true,
    );
    assert.equal(
      BUILT_IN_ROLE_DEFAULTS.DEVELOPER.permissions.includes(
        "tasks.edit_own_effort",
      ),
      true,
    );
    assert.equal(
      BUILT_IN_ROLE_DEFAULTS.PM.permissions.includes("tasks.edit_own_effort"),
      true,
    );
    assert.equal(
      BUILT_IN_ROLE_DEFAULTS.MANAGEMENT.permissions.includes(
        "tasks.edit_own_effort",
      ),
      false,
    );
    assert.equal(READ_ONLY_PERMISSIONS.includes("tasks.edit_own_effort"), false);
  });

  it("enforces tasks.edit_own_effort dependencies and ownership checks", () => {
    const enabled = togglePermissionWithDependencies(
      [],
      "tasks.edit_own_effort",
      true,
    );
    assert.equal(enabled.includes("tasks.view"), true);
    assert.equal(enabled.includes("tasks.edit_own_effort"), true);
    assert.deepEqual(
      togglePermissionWithDependencies(enabled, "tasks.view", false),
      [],
    );

    assert.equal(
      canEditWorkLogEffortWithIam(["tasks.edit_own_effort"], "u1", "u1"),
      true,
    );
    assert.equal(
      canEditTaskEffortWithIam(["tasks.edit_own_effort"], "u1", "u1"),
      true,
    );
    assert.equal(
      canEditWorkLogEffortWithIam(["tasks.edit_own"], "u1", "u1"),
      false,
    );
    assert.equal(
      canEditTaskEffortWithIam(["tasks.edit_own"], "u1", "u1"),
      false,
    );
    assert.equal(
      canEditWorkLogEffortWithIam(["tasks.edit_own_effort"], "u2", "u1"),
      false,
    );
    assert.equal(
      canEditTaskEffortWithIam(["tasks.edit_own_effort"], "u2", "u1"),
      false,
    );
    assert.equal(
      canEditWorkLogEffortWithIam(["tasks.edit_any"], "u2", "u1"),
      true,
    );
    assert.equal(
      canEditTaskEffortWithIam(["tasks.edit_any"], "u2", "u1"),
      true,
    );
  });

  it("inherits live permissions from assigned IamRole when useCustomPermissions is false", () => {
    const perms = resolveEffectivePermissions({
      userRole: "MEMBER",
      membership: {
        role: "DEVELOPER",
        useCustomPermissions: false,
        permissions: ["backlog.create_pbi"], // ignored when not custom
        iamRole: {
          permissions: ["tickets.view", "tickets.acknowledge"],
        },
      },
    });
    assert.deepEqual(perms, ["tickets.view", "tickets.acknowledge"]);
  });

  it("respects explicit empty permissions array when useCustomPermissions is true", () => {
    const perms = resolveEffectivePermissions({
      userRole: "MEMBER",
      membership: {
        role: "PM",
        useCustomPermissions: true,
        permissions: [],
        iamRole: {
          permissions: [...BUILT_IN_ROLE_DEFAULTS.PM.permissions],
        },
      },
    });
    assert.deepEqual(perms, []);
  });

  it("filters legacy unconfigured memberships by visibleSections (backlog covers planning)", () => {
    const perms = resolveEffectivePermissions({
      userRole: "MEMBER",
      membership: {
        role: "PM",
        visibleSections: ["backlog", "board"],
        useCustomPermissions: false,
        iamRole: null,
      },
    });
    assert.equal(hasPermission(perms, "backlog.view"), true);
    assert.equal(hasPermission(perms, "backlog.create_pbi"), true);
    assert.equal(hasPermission(perms, "planning.view"), true);
    assert.equal(hasPermission(perms, "tasks.view"), true);
    assert.equal(hasPermission(perms, "tickets.view"), false);
    assert.equal(hasPermission(perms, "releases.view"), false);
    assert.equal(hasPermission(perms, "sprints.view"), false);
  });

  it("auto-enables module view on action enable and clears dependents on view disable", () => {
    const withBug = togglePermissionWithDependencies(
      [],
      "backlog.create_bug",
      true,
    );
    assert.equal(withBug.includes("backlog.view"), true);
    assert.equal(withBug.includes("backlog.create_bug"), true);
    assert.equal(withBug.includes("backlog.create_pbi"), false);

    const cleared = togglePermissionWithDependencies(
      withBug,
      "backlog.view",
      false,
    );
    assert.deepEqual(cleared, []);
  });

  it("applies module presets cleanly", () => {
    const allBacklog = applyModulePreset([], "backlog", "all");
    assert.equal(allBacklog.includes("backlog.view"), true);
    assert.equal(allBacklog.includes("backlog.create_bug"), true);
    assert.equal(allBacklog.includes("backlog.create_pbi"), true);

    const viewOnly = applyModulePreset(allBacklog, "backlog", "view_only");
    assert.deepEqual(viewOnly, ["backlog.view"]);

    const none = applyModulePreset(viewOnly, "backlog", "none");
    assert.deepEqual(none, []);
  });

  it("derives visibleSections and gates canViewProjectSection from IAM permissions", () => {
    const sections = deriveVisibleSectionsFromPermissions([
      "tickets.view",
      "backlog.view",
      "backlog.create_bug",
      "tasks.view",
    ]);
    assert.deepEqual(sections, ["tickets", "backlog", "board"]);

    const access = resolveProjectAccessFromMembership({
      userRole: "MEMBER",
      projectId: "proj-1",
      membership: {
        role: "DEVELOPER",
        customRoleName: "Bug Filer",
        visibleSections: ["tickets", "backlog", "sprints", "releases"],
        useCustomPermissions: true,
        permissions: ["tickets.view", "backlog.view", "backlog.create_bug"],
        iamRole: null,
      },
    });
    assert.ok(access);
    assert.equal(canViewProjectSection(access, "tickets"), true);
    assert.equal(canViewProjectSection(access, "backlog"), true);
    assert.equal(canViewProjectSection(access, "sprints"), false);
    assert.equal(canViewProjectSection(access, "releases"), false);
    assert.equal(canViewProjectSection(access, "planning"), false);
  });
});
