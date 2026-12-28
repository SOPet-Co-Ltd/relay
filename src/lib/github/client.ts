import crypto from "node:crypto";
import type {
  GitAuthMode,
  GitCiState,
  GitPrState,
  GitReviewState,
} from "@/generated/prisma/enums";
import { decryptSecret } from "./crypto";

export type GitHubConnectionCredentials = {
  id: string;
  authMode: GitAuthMode;
  appId: string | null;
  installationId: string | null;
  privateKeyEnc: string | null;
  accessTokenEnc: string | null;
};

export type GitHubRepoSummary = {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  url: string;
};

export type PullRequestSnapshot = {
  prNumber: number;
  prTitle: string;
  prUrl: string;
  branchName: string;
  baseBranch: string;
  headSha: string | null;
  prState: GitPrState;
  reviewState: GitReviewState;
  ciState: GitCiState;
  ciSummary: string;
  mergedAt: Date | null;
  mergedBy: string | null;
};

const GITHUB_API_BASE = "https://api.github.com";

type CachedToken = { token: string; expiresAtMs: number };
const installationTokenCache = new Map<string, CachedToken>();

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function createGitHubAppJwt(
  appId: string,
  privateKeyPem: string,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      iat: nowSec - 60,
      exp: nowSec + 540,
      iss: appId.trim(),
    }),
  );
  const signingInput = `${header}.${payload}`;
  const normalizedKey = privateKeyPem.replaceAll("\\n", "\n");
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(signingInput)
    .sign(normalizedKey);
  return `${signingInput}.${base64Url(signature)}`;
}

async function githubFetch<T>(
  path: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: `Bearer ${token}`,
      "User-Agent": "Relay-PMS",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string;
    } | null;
    const message =
      body?.message ?? `GitHub API error (${res.status} ${res.statusText})`;
    const error = new Error(message) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export async function getAuthToken(
  connection: GitHubConnectionCredentials,
): Promise<string> {
  if (connection.authMode === "PAT") {
    if (!connection.accessTokenEnc) {
      throw new Error("GitHub Personal Access Token is not configured");
    }
    return decryptSecret(connection.accessTokenEnc);
  }

  if (
    !connection.appId ||
    !connection.installationId ||
    !connection.privateKeyEnc
  ) {
    throw new Error(
      "GitHub App requires App ID, Installation ID, and Private Key",
    );
  }

  const cached = installationTokenCache.get(connection.id);
  if (cached && cached.expiresAtMs > Date.now() + 60_000) {
    return cached.token;
  }

  const privateKey = decryptSecret(connection.privateKeyEnc);
  const jwt = createGitHubAppJwt(connection.appId, privateKey);
  const tokenResponse = await githubFetch<{
    token: string;
    expires_at: string;
  }>(`/app/installations/${connection.installationId}/access_tokens`, jwt, {
    method: "POST",
  });

  installationTokenCache.set(connection.id, {
    token: tokenResponse.token,
    expiresAtMs: new Date(tokenResponse.expires_at).getTime(),
  });
  return tokenResponse.token;
}

export function clearInstallationTokenCache(connectionId: string): void {
  installationTokenCache.delete(connectionId);
}

export async function verifyGitHubConnection(
  connection: GitHubConnectionCredentials,
): Promise<{ accountLogin: string; accessibleRepoCount: number }> {
  const token = await getAuthToken(connection);

  if (connection.authMode === "GITHUB_APP") {
    const privateKey = decryptSecret(connection.privateKeyEnc!);
    const jwt = createGitHubAppJwt(connection.appId!, privateKey);
    const installation = await githubFetch<{
      account?: { login?: string };
    }>(`/app/installations/${connection.installationId}`, jwt);
    const repos = await githubFetch<{ total_count?: number }>(
      "/installation/repositories?per_page=1",
      token,
    );
    return {
      accountLogin: installation.account?.login ?? "",
      accessibleRepoCount: repos.total_count ?? 0,
    };
  }

  const user = await githubFetch<{ login?: string }>("/user", token);
  const repos = await listAccessibleRepositories(connection);
  return {
    accountLogin: user.login ?? "",
    accessibleRepoCount: repos.length,
  };
}

export async function listAccessibleRepositories(
  connection: GitHubConnectionCredentials,
): Promise<GitHubRepoSummary[]> {
  const token = await getAuthToken(connection);

  type RawRepo = {
    name: string;
    full_name: string;
    default_branch: string;
    private: boolean;
    html_url: string;
    owner: { login: string };
  };

  let rawRepos: RawRepo[];
  if (connection.authMode === "GITHUB_APP") {
    const data = await githubFetch<{ repositories: RawRepo[] }>(
      "/installation/repositories?per_page=100",
      token,
    );
    rawRepos = data.repositories ?? [];
  } else {
    rawRepos = await githubFetch<RawRepo[]>(
      "/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100",
      token,
    );
  }

  return rawRepos.map((repo) => ({
    owner: repo.owner.login,
    name: repo.name,
    fullName: repo.full_name,
    defaultBranch: repo.default_branch || "main",
    private: Boolean(repo.private),
    url: repo.html_url,
  }));
}

export async function createGitHubBranch(
  connection: GitHubConnectionCredentials,
  input: {
    owner: string;
    repo: string;
    branchName: string;
    baseBranch: string;
  },
): Promise<{ branchName: string; branchUrl: string; sha: string }> {
  const token = await getAuthToken(connection);
  const encodedBase = input.baseBranch
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  const baseRef = await githubFetch<{ object: { sha: string } }>(
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/git/ref/heads/${encodedBase}`,
    token,
  );

  const created = await githubFetch<{ ref: string; object: { sha: string } }>(
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/git/refs`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        ref: `refs/heads/${input.branchName}`,
        sha: baseRef.object.sha,
      }),
    },
  );

  return {
    branchName: input.branchName,
    branchUrl: `https://github.com/${input.owner}/${input.repo}/tree/${input.branchName}`,
    sha: created.object.sha,
  };
}

export async function createGitHubPullRequest(
  connection: GitHubConnectionCredentials,
  input: {
    owner: string;
    repo: string;
    title: string;
    body: string;
    head: string;
    base: string;
    draft?: boolean;
  },
): Promise<PullRequestSnapshot> {
  const token = await getAuthToken(connection);
  const pr = await githubFetch<{
    number: number;
    title: string;
    html_url: string;
    state: "open" | "closed";
    draft: boolean;
    merged_at: string | null;
    merged_by?: { login?: string } | null;
    head: { ref: string; sha: string };
    base: { ref: string };
  }>(
    `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        title: input.title,
        body: input.body,
        head: input.head,
        base: input.base,
        draft: Boolean(input.draft),
      }),
    },
  );

  return getPullRequestSnapshot(connection, {
    owner: input.owner,
    repo: input.repo,
    prNumber: pr.number,
  }).catch(() => ({
    prNumber: pr.number,
    prTitle: pr.title,
    prUrl: pr.html_url,
    branchName: pr.head.ref,
    baseBranch: pr.base.ref,
    headSha: pr.head.sha,
    prState: pr.merged_at
      ? "MERGED"
      : pr.state === "closed"
        ? "CLOSED"
        : pr.draft
          ? "DRAFT"
          : "OPEN",
    reviewState: "NONE",
    ciState: "NONE",
    ciSummary: "",
    mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
    mergedBy: pr.merged_by?.login ?? null,
  }));
}

export function deriveReviewState(
  reviews: Array<{ user?: { login?: string } | null; state: string }>,
): GitReviewState {
  if (reviews.length === 0) return "NONE";
  const latestByUser = new Map<string, string>();
  for (const review of reviews) {
    const login = review.user?.login;
    if (!login) continue;
    const upper = review.state.toUpperCase();
    if (
      upper === "APPROVED" ||
      upper === "CHANGES_REQUESTED" ||
      upper === "DISMISSED"
    ) {
      latestByUser.set(login, upper);
    }
  }
  const states = [...latestByUser.values()];
  if (states.includes("CHANGES_REQUESTED")) return "CHANGES_REQUESTED";
  if (states.includes("APPROVED")) return "APPROVED";
  return "PENDING";
}

export function deriveCiState(input: {
  checkRuns: Array<{ status: string; conclusion: string | null }>;
  commitStatusState?: string | null;
  commitStatusCount?: number;
}): { ciState: GitCiState; ciSummary: string } {
  const { checkRuns, commitStatusState, commitStatusCount = 0 } = input;
  const totalChecks = checkRuns.length;

  if (totalChecks === 0 && commitStatusCount === 0) {
    return { ciState: "NONE", ciSummary: "" };
  }

  let failed = 0;
  let passed = 0;
  let pending = 0;

  for (const run of checkRuns) {
    if (run.status !== "completed") {
      pending += 1;
      continue;
    }
    if (
      run.conclusion === "failure" ||
      run.conclusion === "timed_out" ||
      run.conclusion === "cancelled" ||
      run.conclusion === "action_required"
    ) {
      failed += 1;
    } else if (
      run.conclusion === "success" ||
      run.conclusion === "neutral" ||
      run.conclusion === "skipped"
    ) {
      passed += 1;
    }
  }

  const normalizedStatus = commitStatusState?.toLowerCase();
  if (normalizedStatus === "failure" || normalizedStatus === "error") {
    failed += 1;
  } else if (normalizedStatus === "pending" && commitStatusCount > 0) {
    pending += 1;
  } else if (normalizedStatus === "success" && commitStatusCount > 0) {
    passed += 1;
  }

  const total = failed + passed + pending;
  if (failed > 0) {
    return { ciState: "FAILURE", ciSummary: `${failed}/${total} failing` };
  }
  if (pending > 0) {
    return { ciState: "PENDING", ciSummary: `${passed}/${total} passed` };
  }
  if (passed > 0) {
    return { ciState: "SUCCESS", ciSummary: `${passed}/${total} passed` };
  }
  return { ciState: "NONE", ciSummary: "" };
}

export async function getPullRequestSnapshot(
  connection: GitHubConnectionCredentials,
  input: { owner: string; repo: string; prNumber: number },
): Promise<PullRequestSnapshot> {
  const token = await getAuthToken(connection);
  const owner = encodeURIComponent(input.owner);
  const repo = encodeURIComponent(input.repo);

  const pr = await githubFetch<{
    number: number;
    title: string;
    html_url: string;
    state: "open" | "closed";
    draft: boolean;
    merged_at: string | null;
    merged_by?: { login?: string } | null;
    head: { ref: string; sha: string };
    base: { ref: string };
  }>(`/repos/${owner}/${repo}/pulls/${input.prNumber}`, token);

  const prState: GitPrState = pr.merged_at
    ? "MERGED"
    : pr.state === "closed"
      ? "CLOSED"
      : pr.draft
        ? "DRAFT"
        : "OPEN";

  const [reviews, checkRunsData, statusData] = await Promise.all([
    githubFetch<Array<{ user?: { login?: string } | null; state: string }>>(
      `/repos/${owner}/${repo}/pulls/${input.prNumber}/reviews?per_page=100`,
      token,
    ).catch(() => []),
    githubFetch<{
      check_runs?: Array<{ status: string; conclusion: string | null }>;
    }>(`/repos/${owner}/${repo}/commits/${pr.head.sha}/check-runs`, token).catch(
      () => ({ check_runs: [] }),
    ),
    githubFetch<{ state?: string; total_count?: number }>(
      `/repos/${owner}/${repo}/commits/${pr.head.sha}/status`,
      token,
    ).catch(() => ({ state: undefined, total_count: 0 })),
  ]);

  const reviewState = deriveReviewState(reviews);
  const { ciState, ciSummary } = deriveCiState({
    checkRuns: checkRunsData.check_runs ?? [],
    commitStatusState: statusData.state,
    commitStatusCount: statusData.total_count ?? 0,
  });

  return {
    prNumber: pr.number,
    prTitle: pr.title,
    prUrl: pr.html_url,
    branchName: pr.head.ref,
    baseBranch: pr.base.ref,
    headSha: pr.head.sha,
    prState,
    reviewState,
    ciState,
    ciSummary,
    mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
    mergedBy: pr.merged_by?.login ?? null,
  };
}

export async function findPullRequestForBranch(
  connection: GitHubConnectionCredentials,
  input: { owner: string; repo: string; headBranch: string },
): Promise<PullRequestSnapshot | null> {
  const token = await getAuthToken(connection);
  const owner = encodeURIComponent(input.owner);
  const repo = encodeURIComponent(input.repo);
  const head = encodeURIComponent(`${input.owner}:${input.headBranch}`);
  const prs = await githubFetch<Array<{ number: number }>>(
    `/repos/${owner}/${repo}/pulls?head=${head}&state=all&per_page=5`,
    token,
  );
  if (prs.length === 0) return null;
  return getPullRequestSnapshot(connection, {
    owner: input.owner,
    repo: input.repo,
    prNumber: prs[0].number,
  });
}
