const WINDOW_MS = 60_000;
const REQUESTS_PER_WINDOW = 6;

const requestTimes = new Map<string, number[]>();

/** Best-effort per-process limit; use a shared gateway limiter for global quotas. */
export function isOllamaRateLimited(clientKey: string, now = Date.now()): boolean {
  const recent = (requestTimes.get(clientKey) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= REQUESTS_PER_WINDOW) {
    requestTimes.set(clientKey, recent);
    return true;
  }
  recent.push(now);
  requestTimes.set(clientKey, recent);
  if (requestTimes.size > 2_000) {
    for (const [key, times] of requestTimes) {
      if (times.every((time) => now - time >= WINDOW_MS)) requestTimes.delete(key);
    }
  }
  return false;
}

export const OLLAMA_MAX_BODY_BYTES = 64 * 1024;

export function isAnalysisPayload(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record["incidentAnalysis"] !== null && typeof record["incidentAnalysis"] === "object" &&
    !Array.isArray(record["incidentAnalysis"]) && Array.isArray(record["telemetryWindow"]);
}
