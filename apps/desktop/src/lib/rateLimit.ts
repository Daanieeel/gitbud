/** A background poll the Rust side did not send (pause or reserved quota, see `quota.rs`). Not an
 * error to show: the data on screen stays. */
export function isSkippedRequest(error: string): boolean {
  return error.includes("Skipped background GitHub request");
}

export function isRateLimitError(error: string): boolean {
  return error.includes("GitHub rate limit reached") || isSkippedRequest(error);
}

/** The default query retry: once, but never into a rate limit. */
export function retryUnlessRateLimited(failureCount: number, error: Error): boolean {
  return failureCount < 1 && !isRateLimitError(String(error));
}
