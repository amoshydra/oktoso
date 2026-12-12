/** The last manually fetched shell output, and the live output it replaced. */
export interface FetchedShellOutput {
  output: string;
  liveOutput: string | undefined;
}

/**
 * A manual fetch must not freeze the row. Prefer the fetched bytes only while
 * the transcript still carries the same live output; once the live part moves
 * on, the newer live output wins.
 */
export function selectShellOutput(
  liveOutput: string | undefined,
  fetched: FetchedShellOutput | undefined,
): string {
  if (fetched && fetched.liveOutput === liveOutput) return fetched.output;
  return liveOutput ?? "";
}
