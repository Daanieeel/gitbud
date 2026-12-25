import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query";

// Which queries are being refetched by a timer rather than by something the user did. A query
// function reads this to tell Rust the request is a background one (see `quota.rs`).
const marked = new Set<string>();

/** Call first thing in a query function: true if this fetch is a background poll. Holds for the
 * whole refetch, so every page of an infinite query counts as background. */
export function isBackgroundFetch(queryKey: QueryKey): boolean {
  return marked.has(hashKey(queryKey));
}

/** Refetches a mounted query as a background poll. A fetch already in flight is left alone,
 * unless `replace` says it started before a change that must be picked up. */
export async function refetchInBackground(
  queryClient: QueryClient,
  queryKey: QueryKey,
  replace = false,
): Promise<void> {
  const hash = hashKey(queryKey);
  marked.add(hash);
  try {
    await queryClient.refetchQueries(
      { queryKey, exact: true, type: "active" },
      { cancelRefetch: replace },
    );
  } finally {
    marked.delete(hash);
  }
}
