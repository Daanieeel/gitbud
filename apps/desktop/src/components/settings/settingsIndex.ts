/** Every page and setting of the settings dialog. Rows take their texts from here, so what the
 * search finds can't drift from what is on screen. */

export type SettingsPageId =
  | "general"
  | "sidebar"
  | "diff"
  | "git"
  | "integrations"
  | "accounts"
  | "storage"
  | "advanced";

export const PAGES = {
  general: { title: "General", description: "Appearance, region and how GitBud keeps you posted." },
  sidebar: { title: "Sidebar", description: "How your repositories are listed." },
  diff: { title: "Diff", description: "How changes are compared and displayed." },
  git: { title: "Git", description: "Commit identity, signing and repository defaults." },
  integrations: {
    title: "Integrations",
    description: "Your editor and where pull requests open.",
  },
  accounts: { title: "Accounts", description: "Git identities and the providers you connect." },
  storage: {
    title: "Storage",
    description: "Memory use and the data GitBud keeps on this machine.",
  },
  advanced: {
    title: "Advanced",
    description: "Git binary, file watching, backups and experiments.",
  },
} satisfies Record<SettingsPageId, { title: string; description: string }>;

export const NAV_GROUPS: { label: string; pages: SettingsPageId[] }[] = [
  { label: "App", pages: ["general", "sidebar", "diff"] },
  { label: "Workflow", pages: ["git", "integrations"] },
  { label: "Accounts", pages: ["accounts"] },
  { label: "System", pages: ["storage", "advanced"] },
];

export const PAGE_ORDER: SettingsPageId[] = NAV_GROUPS.flatMap((group) => group.pages);

interface SettingEntry {
  page: SettingsPageId;
  title: string;
  description?: string;
  /** Extra words people might search for. */
  keywords?: string;
}

const entries = {
  theme: { page: "general", title: "Theme", keywords: "appearance dark light system color" },
  timezone: { page: "general", title: "Time zone", keywords: "region" },
  "date-format": { page: "general", title: "Date format", keywords: "region" },
  "time-format": { page: "general", title: "Time format", keywords: "clock 12 24 hour" },
  notifications: {
    page: "general",
    title: "Desktop notifications",
    description: "Get notified about activity while GitBud is in the background.",
  },
  updates: { page: "general", title: "Updates", keywords: "version upgrade release" },
  "ahead-behind": {
    page: "sidebar",
    title: "Show ahead/behind badges",
    description: "Count unpushed and unpulled commits next to each repository.",
  },
  "sidebar-sort": { page: "sidebar", title: "Sort repos by", keywords: "order group manual" },
  "diff-view": { page: "diff", title: "View", keywords: "diff unified split side by side" },
  "ignore-whitespace": { page: "diff", title: "Ignore whitespace", keywords: "diff" },
  "diff-algorithm": { page: "diff", title: "Diff algorithm", keywords: "myers patience minimal" },
  "diff-font-size": { page: "diff", title: "Font size", keywords: "diff text zoom" },
  "git-name": { page: "git", title: "Name", keywords: "commit identity author user.name" },
  "git-email": { page: "git", title: "Email", keywords: "commit identity author user.email" },
  "git-scope": {
    page: "git",
    title: "Apply to",
    description: "Where the name and email above are saved.",
    keywords: "commit identity global repo",
  },
  signing: {
    page: "git",
    title: "Commit signing",
    description: "Sign commits with an SSH or GPG key so providers mark them verified.",
    keywords: "gpg ssh verified key",
  },
  "default-branch": { page: "git", title: "Default branch name", keywords: "main master init" },
  "pull-strategy": { page: "git", title: "Pull strategy", keywords: "merge rebase fast-forward" },
  "clone-dir": { page: "git", title: "Default clone directory", keywords: "folder path" },
  "auto-stage": {
    page: "git",
    title: "Auto-stage new changes",
    description: "Stage files as soon as they change.",
  },
  editor: {
    page: "integrations",
    title: "Favorite editor",
    description: "Used by every 'Open in editor' action.",
    keywords: "cli code vscode cursor zed jetbrains sublime",
  },
  "open-pr": {
    page: "integrations",
    title: "Open PR after creation",
    keywords: "pull request browser in-app",
  },
  profiles: {
    page: "accounts",
    title: "Profiles",
    description:
      "A profile is a provider account or a plain SSH key, with its own commit name and email. Switch between them in the sidebar, or set the default here.",
    keywords: "account identity ssh github gitlab bitbucket sign in default",
  },
  "github-host": {
    page: "accounts",
    title: "Host",
    description: "For GitHub Enterprise Server, enter your domain, such as github.example.com.",
    keywords: "github enterprise ghes",
  },
  "github-client-id": {
    page: "accounts",
    title: "OAuth client ID",
    keywords: "github app sign in",
  },
  "memory-usage": {
    page: "storage",
    title: "Memory usage",
    description:
      "Lower uses less memory but refetches more; higher makes switching repos snappier.",
    keywords: "cache ram",
  },
  "local-data": {
    page: "storage",
    title: "Local data",
    description:
      "Mirror of pull requests, files, comments, checks and avatars, kept on disk for instant paint and offline viewing.",
    keywords: "cache folder disk",
  },
  "repo-cache": { page: "storage", title: "Cached repo data", keywords: "clear delete" },
  "avatar-cache": { page: "storage", title: "Cached user avatars", keywords: "clear delete" },
  "git-binary": { page: "advanced", title: "Git binary path", keywords: "executable" },
  "fs-watch": {
    page: "advanced",
    title: "Filesystem watch",
    description: "Refresh automatically when files change on disk.",
  },
  backup: {
    page: "advanced",
    title: "Settings backup",
    description: "Save your settings to a file, or load them from one.",
    keywords: "export import json",
  },
  "provider-gating": {
    page: "advanced",
    title: "Disable provider gating",
    description:
      "Highly experimental. Treats every repository as a GitHub repository in the Pull Requests and Issues tabs, even on other hosts (GitLab, Bitbucket, Codeberg/Forgejo, ...). Those requests will typically fail there.",
    keywords: "experimental",
  },
} satisfies Record<string, SettingEntry>;

export type SettingId = keyof typeof entries;

export function settingEntry(id: SettingId): SettingEntry {
  return entries[id];
}

/** The settings matching every word of `query`, in their own texts or their page's name. */
export function searchSettings(query: string): Set<SettingId> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  // SAFETY: `Object.keys` of `entries`, whose keys are exactly `SettingId`.
  const ids = Object.keys(entries) as SettingId[];
  return new Set(
    ids.filter((id) => {
      const { page, title, description = "", keywords = "" } = settingEntry(id);
      const text = `${PAGES[page].title} ${title} ${description} ${keywords}`.toLowerCase();
      return words.every((word) => text.includes(word));
    }),
  );
}
