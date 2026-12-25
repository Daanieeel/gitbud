import type { MergeSources } from "@/lib/merge3";

export type ChangeKind =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "type_change"
  | "conflicted"
  | "untracked";

export interface FileEntry {
  path: string;
  old_path: string | null;
  status: ChangeKind;
  /** True when staged with no further unstaged changes on top of that. */
  staged: boolean;
  /** True when this path has changes in both the index and the working tree. */
  partially_staged: boolean;
}

export interface RepoStatus {
  files: FileEntry[];
}

export interface BranchInfo {
  name: string;
  is_head: boolean;
  is_remote: boolean;
}

import type { FileDiff } from "@gitbud/ui/diff-types";
export type {
  LineKind,
  DiffLine,
  DiffHunk,
  FileDiff,
  ImageDiff,
  ReviewComment,
} from "@gitbud/ui/diff-types";

export interface CommitEntry {
  oid: string;
  short_oid: string;
  summary: string;
  author_name: string;
  author_email: string;
  timestamp: number;
  parent_ids: string[];
  unpushed: boolean;
  lane: number;
  parent_lanes: number[];
  active_lanes: number[];
}

export interface CommitAuthor {
  name: string;
  email: string;
}

export interface CommitDetail {
  oid: string;
  short_oid: string;
  summary: string;
  description: string;
  authors: CommitAuthor[];
  timestamp: number;
  insertions: number;
  deletions: number;
}

export interface CommitSearchResult {
  oid: string;
  short_oid: string;
  summary: string;
  author_name: string;
  timestamp: number;
}

export interface TagInfo {
  name: string;
  oid: string;
  message: string | null;
}

export interface BlameCommit {
  author_name: string;
  author_email: string;
  summary: string;
  timestamp: number;
}

export interface BlameLine {
  line_no: number;
  orig_line_no: number;
  oid: string;
  text: string;
  previous: { oid: string; path: string } | null;
}

export interface Blame {
  binary: boolean;
  commits: Record<string, BlameCommit>;
  lines: BlameLine[];
}

export interface GitignoreFile {
  exists: boolean;
  text: string;
  encoding: TextEncoding;
}

export interface RuleMatches {
  line: number;
  count: number;
  paths: string[];
  tracked: string[];
}

export interface GitignoreAnalysis {
  rules: RuleMatches[];
  truncated: boolean;
}

export interface IgnoreCheck {
  ignored: boolean;
  source: string | null;
  line: number | null;
  pattern: string | null;
  tracked: boolean;
}

export interface RebaseTodoItem {
  oid: string;
  action: "pick" | "squash" | "fixup" | "drop";
}

export interface RebaseResult {
  success: boolean;
  conflicted_oid: string | null;
  conflicted_summary: string | null;
}

export interface SubmoduleInfo {
  name: string;
  path: string;
  url: string | null;
  head_oid: string | null;
  initialized: boolean;
}

export interface RepoEntry {
  path: string;
  name: string;
  group: string;
  last_fetched: number | null;
  sections: string[];
  identity_id: string | null;
  origin_url: string | null;
}

export type TextEncoding = "utf8" | "utf8-bom" | "utf16-le" | "utf16-be" | "latin1";

export interface ConflictDocument extends MergeSources {
  base_exists: boolean;
  ours_exists: boolean;
  theirs_exists: boolean;
  binary: boolean;
  encoding: TextEncoding;
  working: string | null;
  working_hash: string | null;
  working_modified: boolean;
}

export type ConflictSideChoice = "ours" | "theirs" | "delete";

export interface LfsFileInfo {
  path: string;
  is_lfs: boolean;
  oid: string | null;
  size: number | null;
}

export interface SigningStatus {
  enabled: boolean;
  format: string | null;
  signing_key: string | null;
}

export interface ReflogEntry {
  index: number;
  oid: string;
  message: string;
}

export interface WorktreeInfo {
  name: string;
  path: string;
  branch: string | null;
  is_locked: boolean;
  is_main: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  repo_paths: string[];
}

export interface AheadBehind {
  ahead: number;
  behind: number;
  /** False means the branch has never been pushed — no upstream on `origin` yet. */
  published: boolean;
  /** Whether HEAD's commit already exists on some remote-tracking branch, published or not. */
  head_on_remote: boolean;
}

export interface GitOutputLine {
  stream: "stdout" | "stderr";
  line: string;
}

export interface StashEntry {
  index: number;
  message: string;
}

export interface CherryPickResult {
  conflicted: boolean;
  new_oid: string | null;
}

// --- Settings ---

export type ThemeMode = "light" | "dark" | "system";
export type PullStrategy = "merge" | "rebase" | "ff-only";
export type DiffViewMode = "unified" | "split";
export type DiffAlgorithm = "myers" | "minimal" | "patience";
export type SidebarSort = "name" | "recent" | "group" | "manual";
export type OpenPrAfterCreation = "in-app" | "provider";
export type CacheLevel = "none" | "minimal" | "balanced" | "relaxed";
/** "european"/"american" are explicit, translation-free numeric conventions (dd.MM.yyyy vs
 * MM/dd/yyyy, or 24-hour vs 12-hour) — the displayed words stay in English regardless of which
 * time zone is selected. "timezone" instead derives the convention (and the actual language —
 * e.g. German month names for a German zone) from the selected time zone's own country, via
 * `localeForTimezone`. Independent per axis: date and time formatting don't have to agree. */
export type DateFormatMode = "european" | "american" | "timezone";
export type TimeFormatMode = "european" | "american" | "timezone";

export interface Settings {
  theme: ThemeMode;
  /** An IANA time zone name (e.g. "America/New_York"), or the sentinel `"system"` meaning
   * "whatever the OS/browser resolves as local" — the latter is the default so a fresh install
   * needs no explicit machine-specific value written to disk. */
  timezone: string;
  date_format: DateFormatMode;
  time_format: TimeFormatMode;
  default_clone_dir: string | null;
  git_name: string | null;
  git_email: string | null;
  default_branch_name: string;
  pull_strategy: PullStrategy;
  diff_view: DiffViewMode;
  ignore_whitespace: boolean;
  diff_font_size: number;
  diff_algorithm: DiffAlgorithm;
  show_ahead_behind: boolean;
  sidebar_sort: SidebarSort;
  auto_stage_new_changes: boolean;
  git_binary_path: string | null;
  fs_watch_enabled: boolean;
  default_identity_id: string | null;
  desktop_notifications: boolean;
  favorite_editor: string | null;
  custom_editor_command: string | null;
  open_pr_after_creation: OpenPrAfterCreation;
  cache_level: CacheLevel;
  /** Highly experimental: when true, the Pull Requests and Issues tabs skip the "is this a
   * GitHub repo?" provider check and always attempt the GitHub-shaped API call, even against
   * non-GitHub remotes (GitLab, Bitbucket, Codeberg/Forgejo, ...), where it will reliably fail. */
  disable_provider_gating: boolean;
}

// --- GitHub ---

export interface GitHubAccount {
  login: string;
  name: string | null;
  avatar_url: string;
  email: string;
}

export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type PollResult =
  | { status: "pending"; interval: number | null }
  | { status: "success"; account: GitHubAccount }
  | { status: "denied" }
  | { status: "expired" };

// --- SSH identities ---

export interface SshIdentity {
  id: string;
  label: string;
  host: string;
  key_path: string;
  /** Commit-attributable name/email applied alongside the key when this identity is active.
   * Empty for identities saved before these fields existed — the app leaves `user.name`/
   * `user.email` untouched in that case rather than writing blanks. */
  name: string;
  email: string;
}

export interface PullRequest {
  number: number;
  title: string;
  body: string | null;
  state: string;
  draft: boolean;
  html_url: string;
  author_login: string;
  author_avatar_url: string;
  head_ref: string;
  head_sha: string;
  base_ref: string;
  base_sha: string;
  merged: boolean;
  mergeable: boolean | null;
  labels: string[];
  // Only ever populated from `githubGetPullRequest` (a single-PR fetch) — GitHub's list-PRs
  // endpoint never returns these, so a list-sourced `PullRequest` always has them empty/null.
  // See `usePullRequestMeta`, which exists specifically to keep these fresh for the open PR.
  mergeable_state: string | null;
  requested_reviewers: AssignableUser[];
  requested_teams: Team[];
  assignees: AssignableUser[];
  milestone: Milestone | null;
  locked: boolean;
  active_lock_reason: string | null;
  created_at: string;
}

export interface Label {
  name: string;
  color: string;
}

export interface Milestone {
  number: number;
  title: string;
  open_issues?: number;
  closed_issues?: number;
}

export interface Project {
  id: string;
  title: string;
}

export interface AssignableUser {
  login: string;
  avatar_url: string;
}

export interface Team {
  slug: string;
  name: string;
}

export interface PullRequestFile {
  filename: string;
  status: string;
  diff: FileDiff;
}

export interface RepoMergeSettings {
  allow_merge_commit: boolean;
  allow_squash_merge: boolean;
  allow_rebase_merge: boolean;
  delete_branch_on_merge: boolean;
}

export interface PrFingerprint {
  number: number;
  updated_at: string;
  head_sha: string;
  base_sha: string;
  draft: boolean;
  mergeable: string;
  review_decision: string | null;
  ci_state: string | null;
  ci_count: number;
  comment_count: number;
  review_count: number;
  thread_count: number;
}

export interface PrFingerprints {
  prs: PrFingerprint[];
  complete: boolean;
}

export interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface CiStep {
  number: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface CheckAnnotation {
  path: string;
  start_line: number;
  end_line: number;
  level: string | null;
  title: string | null;
  message: string | null;
}

export interface CheckDetail {
  name: string;
  status: string;
  conclusion: string | null;
  url: string;
  started_at: string | null;
  completed_at: string | null;
  /** Set when the check is a CI job with steps and a log. */
  job: { id: string; run_id: string; steps: CiStep[] } | null;
  /** Set for checks that only report a result. */
  report: {
    provider_name: string | null;
    title: string | null;
    summary: string | null;
    text: string | null;
    external_url: string | null;
    annotations: CheckAnnotation[];
    annotations_total: number;
  } | null;
}

export interface JobLog {
  text: string;
  /** Bytes dropped from the start because of the size cap. */
  omitted_bytes: number;
}

export interface ReleaseAsset {
  id: string;
  name: string;
  size: number;
  download_count: number | null;
  url: string;
}

export interface Release {
  id: string;
  name: string;
  tag: string;
  body: string | null;
  author_login: string | null;
  author_avatar_url: string | null;
  created_at: string;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
  latest: boolean;
  url: string;
  target: string;
  assets: ReleaseAsset[];
}

export interface ReleasePage {
  releases: Release[];
  has_more: boolean;
}

export interface ReleaseCommit {
  sha: string;
  summary: string;
}

export interface CommitVerification {
  verified: boolean;
  reason: string;
}

export interface GitHubRepoOwner {
  login: string;
  avatar_url: string;
}

export interface GitHubRepo {
  full_name: string;
  clone_url: string;
  description: string | null;
  private: boolean;
  fork: boolean;
  updated_at: string;
  owner: GitHubRepoOwner;
}

export interface PullRequestCommit {
  sha: string;
  summary: string;
  body: string;
  author_login: string | null;
  author_avatar_url: string | null;
  author_name: string | null;
  author_email: string | null;
  authored_at: string | null;
  html_url: string;
}

export interface IssueComment {
  id: number;
  body: string;
  user_login: string;
  user_avatar_url: string;
  created_at: string;
  updated_at: string;
  html_url: string;
}

export interface Review {
  id: number;
  user_login: string;
  user_avatar_url: string;
  state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "PENDING" | "DISMISSED" | string;
  body: string;
  submitted_at: string | null;
  html_url: string;
}

export interface ReviewThread {
  id: string;
  is_resolved: boolean;
  comment_database_ids: number[];
}

export interface CompareResult {
  ahead_by: number;
  behind_by: number;
  status: string;
}

export interface IssueSummary {
  number: number;
  title: string;
  state: string;
}

/** An issue this PR will close on merge, as GitHub itself computes it (`closingIssuesReferences`)
 * — includes issues linked purely via a branch-to-issue connection with no closing keyword
 * anywhere in the PR body, which `IssueSummary`-based body-text parsing alone can't detect. */
export interface ClosingIssueRef {
  number: number;
  title: string;
  state: string;
  repo_owner: string;
  repo_name: string;
}

/** A full GitHub issue, for the Issues tab — `IssueSummary` above stays lean, for the PR
 * sidebar's "link an issue" picker only. */
export interface Issue {
  number: number;
  title: string;
  body: string | null;
  state: string;
  state_reason: string | null;
  html_url: string;
  author_login: string;
  author_avatar_url: string;
  labels: string[];
  assignees: AssignableUser[];
  milestone: Milestone | null;
  locked: boolean;
  active_lock_reason: string | null;
  comments: number;
  created_at: string;
}

/** A lightweight issue reference for relationship chips — same three fields as `IssueSummary`,
 * just sourced from `github_get_issue_relationships`'s GraphQL response. */
export interface IssueRef {
  number: number;
  title: string;
  state: string;
}

export interface LinkedBranch {
  id: string;
  name: string;
}

export interface IssueRelationships {
  parent: IssueRef | null;
  blocked_by: IssueRef[];
  blocking: IssueRef[];
  linked_branches: LinkedBranch[];
}

export interface BranchProtectionRequirements {
  required_contexts: string[];
  required_approving_review_count: number | null;
}

export interface IssueTimelineEvent {
  id: number | null;
  event: string;
  created_at: string | null;
  actor_login: string | null;
  actor_avatar_url: string | null;
  label_name: string | null;
  label_color: string | null;
  assignee_login: string | null;
  assignee_avatar_url: string | null;
  requested_reviewer_login: string | null;
  requested_reviewer_avatar_url: string | null;
  source_issue_number: number | null;
  source_issue_title: string | null;
  source_issue_state: string | null;
  source_issue_html_url: string | null;
  source_issue_repo_full_name: string | null;
  /** Only set for a `cross-referenced` event — whether the mentioning item is a pull request
   * (vs. a plain issue), so grouped mentions can say "N pull requests" vs "N issues". */
  source_issue_is_pull_request: boolean | null;
}

export type InstallableTool = "gpg" | "git-lfs";

export interface InstallPlan {
  /** Package manager display name, `null` when this machine has none. */
  manager: string | null;
  /** Whether GitBud can run the install itself. */
  automatic: boolean;
  manual_command: string | null;
  error: string | null;
}

export interface InstallOutcome {
  installed: boolean;
  manual_command: string | null;
  message: string | null;
}

export type EditorCliState = "installed" | "missing" | "app-missing" | "unsupported";

export interface EditorCliStatus {
  state: EditorCliState;
  command: string;
  editor_name: string;
}
