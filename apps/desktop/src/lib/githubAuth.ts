/** Why an account has to sign in again: its keychain entry is gone, or GitHub rejected its token
 * (revoked or expired). */
export type BrokenReason = "missing" | "revoked";

/** Matches the two "please sign in again" errors of the Rust side (see `token_cache.rs` and
 * `get_token` in `auth.rs`). */
export function isBrokenTokenError(error: string): boolean {
  return /missing from the system keychain|GitHub rejected its token/.test(error);
}

export function brokenReasonOf(error: string): BrokenReason {
  return error.includes("GitHub rejected its token") ? "revoked" : "missing";
}

export const BROKEN_SIGN_IN_TEXT = {
  missing: "is missing from the system keychain",
  revoked: "was rejected by GitHub (revoked or expired)",
} satisfies Record<BrokenReason, string>;
