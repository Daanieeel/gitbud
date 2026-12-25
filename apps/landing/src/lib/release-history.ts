/** The branches merged for 1.0.0, straight from `git log`. Hashes link to the pull request, which
 * keeps them reachable whichever way it was merged. */

interface ReleaseCommit {
  sha: string;
  message: string;
}

interface ReleaseBranch {
  title: string;
  text: string;
  commits: ReleaseCommit[];
}

export const RELEASE_PR_URL = "https://github.com/Daanieeel/gitbud/pull/110";

export const RELEASE_BRANCHES: ReleaseBranch[] = [
  {
    title: "Git on your machine",
    text: "A full window merge editor, the blame view and a tab for ignore rules.",
    commits: [
      { sha: "c34dfde5", message: "Tests for the core logic, and fixes for the bugs they found" },
      { sha: "0ddab697", message: "Full window merge conflict editor" },
      { sha: "3a6bc547", message: "Blame with age colors, search and a way back in time" },
      { sha: "2606492d", message: "Manage, test and inspect ignore rules" },
      { sha: "7031950c", message: "Clean up the merge code" },
    ],
  },
  {
    title: "Checks and releases",
    text: "Job steps, searchable logs, re-runs and a tab for releases.",
    commits: [
      { sha: "48047a9b", message: "Detailed CI steps and logs in the app" },
      { sha: "81492830", message: "Releases tab" },
      { sha: "a3e8cb5e", message: "Parse log colors properly" },
      { sha: "1180f011", message: "Make saving files and checking out tags explicit" },
    ],
  },
  {
    title: "Pull requests and sidebar",
    text: "Conflicts explained, missing checks spotted, lost repositories recovered.",
    commits: [
      { sha: "2367dbd3", message: "Show conflicts where they block checks and merging" },
      { sha: "c87241d9", message: "Keep long merge descriptions inside the window" },
      { sha: "703131c8", message: "Group a repository by its new remote" },
      { sha: "e1b9d8b0", message: "Warn when expected checks are missing before a merge" },
      { sha: "d33fe87e", message: "Recover repositories whose folder went missing" },
    ],
  },
  {
    title: "Settings and installs",
    text: "Grouped pages with one search, and helper tools installed in a click.",
    commits: [
      { sha: "431d7492", message: "Install tools with your platform’s package manager" },
      { sha: "15e90ad9", message: "Install editor command line tools" },
      { sha: "046a2e93", message: "Settings redesign with grouped pages and search" },
      { sha: "89277590", message: "Tidy cache loading and editor versions" },
    ],
  },
  {
    title: "A politer GitHub client",
    text: "Live updates with far fewer requests, and a reserve kept for your own clicks.",
    commits: [
      { sha: "7e26e089", message: "Read the keychain once instead of on every request" },
      { sha: "ed1f26c7", message: "Share one connection for all requests" },
      { sha: "b4e90e03", message: "Ask GitHub only for what changed" },
      { sha: "317983d8", message: "One clear way to sign in again" },
      { sha: "49b292c7", message: "Count every check, old and new style" },
      { sha: "c9e1e5b2", message: "Track the rate limit and keep a reserve" },
      { sha: "c08d6133", message: "Slow down when nothing is happening" },
      { sha: "3ffad81a", message: "One question per repository instead of one per pull request" },
      { sha: "d7e63b0f", message: "Tighten the tests around it" },
    ],
  },
];
