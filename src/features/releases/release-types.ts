import type { ReleaseStatus } from "@/lib/release-rules";
import type { TaskStatus } from "@/lib/pull-task";
import type { WorkSeverity } from "@/lib/severity";
import type { AppIssueStatus } from "@/lib/types";

export type ReleaseProject = {
  id: string;
  key: string;
  name: string;
  status: string;
};

export type ReleaseListItem = {
  id: string;
  projectId: string;
  name: string;
  releaseDate: string | null;
  status: ReleaseStatus;
  createdAt: string;
  updatedAt: string;
  itemCount: number;
  taskCount: number;
  readyCount: number;
};

export type ReleaseDefaults = {
  name: string;
  releaseDate: string | null;
};

export type ReleasePlannedOption = {
  id: string;
  name: string;
  releaseDate: string | null;
};

export type ReleaseSprintRef = {
  id: string;
  name: string;
  state: string;
};

export type ReleaseChildTask = {
  id: string;
  code: string;
  kind: string;
  title: string;
  status: TaskStatus;
  completedAt: string | null;
  owner: { id: string; name: string } | null;
  sprint: ReleaseSprintRef | null;
};

export type ReleaseAssignedTask = {
  id: string;
  code: string;
  title: string;
  backlogItemId: string;
  sprintId: string | null;
  projectId: string;
  ownerId: string | null;
  status: TaskStatus;
  completedAt: string | null;
  releaseId: string | null;
  owner: { id: string; name: string } | null;
  backlogItem: {
    id: string;
    kind: "PBI" | "BUG";
    code: string;
    title: string;
    status: AppIssueStatus;
    sprintId: string | null;
    sprintCompletedId: string | null;
    releaseId: string | null;
  };
  sprint: ReleaseSprintRef | null;
};

export type ReleaseAssignedItem = {
  id: string;
  projectId: string;
  kind: "PBI" | "BUG";
  code: string;
  title: string;
  status: AppIssueStatus;
  severity: WorkSeverity | null;
  storyPoints: number | null;
  sprintId: string | null;
  sprintCompletedId: string | null;
  releaseId: string | null;
  sprint: { id: string; name: string; state?: string } | null;
  sprintCompleted: { id: string; name: string } | null;
  release?: { id: string; name: string; status: string } | null;
  taskStatuses: string[];
  readyToShip: boolean;
  doneTaskCount: number;
  totalTaskCount: number;
  tasks: ReleaseChildTask[];
};

export type ReleaseCandidateItem = Omit<ReleaseAssignedItem, "tasks"> & {
  hasDoneTask: boolean;
};

export type ReleaseDetail = Omit<
  ReleaseListItem,
  "itemCount" | "taskCount" | "readyCount"
> & {
  project: ReleaseProject;
};

export type ReleaseDetailPayload = {
  release: ReleaseDetail;
  tasks: ReleaseAssignedTask[];
  items: ReleaseAssignedItem[];
  candidates: {
    tasks: ReleaseAssignedTask[];
    items: ReleaseCandidateItem[];
  };
  plannedReleases: ReleasePlannedOption[];
};
