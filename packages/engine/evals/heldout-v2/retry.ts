/** Eval-only retry: exhausted requests throw, never masquerade as clean text. */
export async function retryUpstream<T>(
  request: () => Promise<T>,
  stats: { failures: number; retries: number },
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request();
    } catch {
      stats.failures++;
      if (attempt === 2)
        throw new Error("Upstream request failed after 3 attempts");
      stats.retries++;
    }
  }
}
