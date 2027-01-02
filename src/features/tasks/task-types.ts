import type { WorkSeverity } from "@/lib/severity";
import type { SprintState } from "@/lib/sprint-rules";
import type { TaskStatus } from "@/lib/pull-task";
import type { AppIssueScope } from "@/lib/types";
import type {
  TicketAffectedAudience,
  TicketAffectedEmotion,
  TicketAffectedReach,
} from "@/lib/ticket-intake";

export type BoardProject = {
  id: string;
  key: string;
  name: string;
  status: string;
};

export type BoardSprintRef = {
  id: string;
  name: string;
  state: SprintState;
  startDate: string | null;
  endDate: string | null;
};

export type TaskReleaseRef = {
  id: string;
  name: string;
  releaseDate: string | null;
  status: string;
};

export type BoardUnpulledItem = {
  id: string;
  projectId: string;
  kind: "PBI" | "BUG";
  code: string;
  title: string;
  rank: number;
  severity: WorkSeverity | null;
  storyPoints: number | null;
  sprintId: string | null;
};

export type TaskRelatedRef = {
  id: string;
  code: string;
  kind: "DEV" | "QA" | "PM";
  status: TaskStatus;
  title: string;
  ownerId: string | null;
  owner: { id: string; name: string; username: string; role: string } | null;
};

export type TaskGitLinkView = {
  id: string;
  taskId: string;
  repositoryId: string;
  branchName: string;
  baseBranch: string;
  branchUrl: string | null;
  branchDeleted: boolean;
  prNumber: number | null;
  prTitle: string | null;
  prUrl: string | null;
  prState: "NONE" | "DRAFT" | "OPEN" | "MERGED" | "CLOSED";
  reviewState: "NONE" | "PENDING" | "APPROVED" | "CHANGES_REQUESTED";
  ciState: "NONE" | "PENDING" | "SUCCESS" | "FAILURE";
  ciSummary: string;
  headSha: string | null;
  mergedAt: string | null;
  mergedBy: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  repository: {
    id: string;
    owner: string;
    name: string;
    fullName: string;
    defaultBranch: string;
  };
};

export type QaCheckItemView = {
  id: string;
  devTaskId: string;
  status: "PENDING" | "EVALUATING" | "PASSED" | "FAILED";
  note: string;
  reviewedAt: string | null;
  reviewedById: string | null;
  reviewedBy?: { id: string; name: string; username: string; role: string } | null;
  devTask: TaskRelatedRef;
};

export type BoardTask = {
  id: string;
  code: string;
  kind: "DEV" | "QA" | "PM";
  title: string;
  backlogItemId: string;
  sprintId: string | null;
  projectId: string;
  ownerId: string | null;
  sourceTaskId?: string | null;
  sourceTask?: TaskRelatedRef | null;
  followUpTasks?: TaskRelatedRef[];
  qaCheckItems?: QaCheckItemView[];
  qaCheckTargets?: Array<{ qaTask: TaskRelatedRef }>;
  description: string;
  relatedLinks: string[];
  status: TaskStatus;
  startDate: string | null;
  endDate: string | null;
  completedAt: string | null;
  owner: { id: string; name: string; username: string; role: string } | null;
  backlogItem: {
    id: string;
    kind: "PBI" | "BUG";
    code: string;
    title: string;
    severity: WorkSeverity | null;
    storyPoints: number | null;
  };
  gitLinks?: TaskGitLinkView[];
};

export type BoardPayload = {
  project: BoardProject;
  sprint: BoardSprintRef | null;
  sprints: BoardSprintRef[];
  tasks: BoardTask[];
  unpulled: BoardUnpulledItem[];
  owners?: Array<{ id: string; name: string }>;
};

export type TaskLinkedTestCase = {
  id: string;
  code: string;
  title: string;
  suite: string;
  feature?: string | null;
  page?: string | null;
  steps?: string;
  expectedResult?: string;
  actualResult?: string;
  status: string;
  taskId: string | null;
  backlogItemId: string | null;
  issueId: string | null;
};

export type TaskBacklogContext = BoardTask["backlogItem"] & {
  description?: string;
  userStory?: string;
  functionalRequirements?: string;
  acceptanceCriteria?: string;
  effortEstimate?: number | null;
  reproductionSteps?: string;
  expectedResult?: string;
  actualResult?: string;
  findings?: string;
  mediaUrls?: string[];
  scope?: AppIssueScope | null;
  severity?: import("@/lib/severity").WorkSeverity | null;
  createdById?: string;
  createdBy?: { id: string; name: string; username: string; role: string };
  releaseId?: string | null;
  release?: TaskReleaseRef | null;
};

export type TaskSourceTicket = {
  id: string;
  title: string;
  description: string;
  analysisNotes: string;
  requestById: string;
  recordById: string;
  affectedAudience: TicketAffectedAudience;
  affectedAudienceOther: string;
  affectedReach: TicketAffectedReach;
  affectedEmotion: TicketAffectedEmotion;
  screenshotUrls: string[];
  wireframeUrls: string[];
  videoUrls: string[];
  issueNotes: string;
  requestBy: { id: string; name: string; username: string; role: string };
  recordBy: { id: string; name: string; username: string; role: string };
};

export type TaskWorkLogRow = {
  id: string;
  taskId: string;
  role: string;
  action:
    | "DEV_HANDOFF"
    | "DEV_COMPLETE"
    | "QA_PASS"
    | "QA_FAIL"
    | "QA_RESEND_TO_DEV"
    | "LOG_EFFORT";
  effortMinutes: number;
  note: string;
  round: number;
  createdAt: string;
  actor: { id: string; name: string; username: string; role: string };
};

export type TaskDetail = BoardTask & {
  startDate: string | null;
  endDate: string | null;
  completedAt: string | null;
  createdAt: string;
  effortMinutes: number | null;
  developerEffort?: number | null;
  qaEffort?: number | null;
  developerEffortHours: number | null;
  qaEffortHours: number | null;
  description: string;
  title: string;
  relatedLinks: string[];
  sprint: BoardSprintRef | null;
  project: BoardProject;
  release: TaskReleaseRef | null;
  testCases: TaskLinkedTestCase[];
  backlogItem: TaskBacklogContext;
  sourceTicket: TaskSourceTicket | null;
  latestQaFailNote: string | null;
  workLogs?: TaskWorkLogRow[];
  workLogSummary?: {
    rounds: number;
    devMinutes: number;
    qaMinutes: number;
    pmMinutes: number;
    totalMinutes: number;
  };
};
