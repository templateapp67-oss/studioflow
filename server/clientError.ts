import { safeLogger } from "./safeLogger.js";

/**
 * Structured client error reporting handler (shared by Express in server.ts
 * and the Vercel function api/client-error.ts). Accepts only a stable kind +
 * path — never messages/stacks/PII — logs via safeLogger so log-drain alerts
 * can key on `client_error_report`, and always answers 204.
 */
const KINDS = ["app_render", "section_render", "unhandled_rejection", "window_error"];

export async function clientErrorHandler(req: any, res: any): Promise<void> {
  const body = (req?.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
  const kind = typeof body.kind === "string" && KINDS.includes(body.kind) ? body.kind : "window_error";
  const path = typeof body.path === "string" ? body.path.slice(0, 200) : "";
  safeLogger.error("client_error_report", { kind, path });
  res.status(204).end();
}
