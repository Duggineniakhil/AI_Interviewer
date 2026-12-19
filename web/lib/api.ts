export type SessionStatus = "invited" | "in_progress" | "interrupted" | "completed" | "abandoned";
export type Candidate = { id: string; name: string; email: string; status: SessionStatus; elapsed_active_ms: number; departures:number; suspicion:boolean };
export type Role = { id: string; title: string; duration_min: number; status: "open" | "closed"; share_path: string; flagged?:number };
export type Topic = { id: string; name: string; weight: number; must_have: boolean; anchors: string[]; questions: string[] };
export type RoleDetail = Role & { job_description: string; rubric: Topic[]; candidates: Candidate[] };
export type Turn = { id: string; seq:number; speaker: string; text: string; kind: string; started_ms: number; captured_at_ms: number | null; interrupted: boolean };
export const terminal = (status: SessionStatus) => status === "completed" || status === "abandoned";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T>(path: string, options: {token?: string; body?: unknown; method?: string; keepalive?: boolean } = {}): Promise<T> {
  const { token, body, method = body === undefined ? "GET" : "POST", keepalive } = options;
  const response = await fetch("/api/" + path, {
    method, keepalive, cache: "no-store",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body !== undefined ? {"Content-Type": "application/json"} : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message = Array.isArray(detail) ? detail.map(x => x.msg).join(". ") : detail;
    throw new ApiError(typeof message === "string" ? message : "Could not reach Viva. Please try again.", response.status);
  }
  return data as T;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

export function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
