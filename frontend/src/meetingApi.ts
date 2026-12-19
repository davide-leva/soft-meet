export async function request<T = void>(
  path: string,
  method = "GET",
  body?: object,
  keepalive = false,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    keepalive,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Richiesta non riuscita");
  return result;
}
export function api(action: string, id: string, params: object = {}) {
  return request<{
    pending: { requestId: string; name: string }[];
    moderatorKey?: string;
    muted?: number;
    ticket: string;
    meetingId: string;
    status: string;
    url: string;
    token: string;
  }>("/meeting", "POST", { action, id, ...params }, action === "cancel");
}
