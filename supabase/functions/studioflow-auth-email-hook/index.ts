import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { safeLogger } from "../_shared/safeLogger.ts";

const HOOK_SECRET = Deno.env.get("SEND_EMAIL_HOOK_SECRET")?.trim() || "";
const RESEND_KEY = Deno.env.get("RESEND_API_KEY")?.trim() || "";
const FROM = Deno.env.get("RESEND_FROM_EMAIL")?.trim() || "";
const REPLY_TO = Deno.env.get("RESEND_REPLY_TO")?.trim() || "";
const SITE_URL = Deno.env.get("APP_BASE_URL")?.trim() || "https://nexorasalon.online";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")?.trim() || "";

const missingSettings = Object.entries({
  SEND_EMAIL_HOOK_SECRET: HOOK_SECRET,
  RESEND_API_KEY: RESEND_KEY,
  RESEND_FROM_EMAIL: FROM,
  SUPABASE_URL,
}).filter(([, value]) => !value).map(([name]) => name);

let verifier: Webhook | undefined;

const resendErrorNames = new Set([
  "validation_error", "missing_api_key", "restricted_api_key", "invalid_permission",
  "suspended_api_key", "daily_quota_exceeded", "monthly_quota_exceeded",
  "email_above_quota", "rate_limit_exceeded", "invalid_idempotent_request",
]);

function emailUnavailable() {
  // Auth reads the hook error envelope on HTTP 200 and rejects permanent failures.
  return Response.json({ error: { http_code: 503, message: "We couldn’t send your email right now. Please try again shortly." } });
}

function emailRetryable() {
  // Supabase Auth retries HTTP 429/503 responses with a non-empty Retry-After header.
  // Keep this response generic; Auth owns the bounded retry schedule and the
  // stable Resend idempotency key keeps an accepted email from being duplicated.
  return Response.json(
    { error: "Temporary email delivery failure. Please try again shortly." },
    { status: 503, headers: { "retry-after": "true", "cache-control": "no-store" } },
  );
}

class AuthEmailPayloadError extends Error {}

function esc(value: unknown, max = 500): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim().slice(0, max).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]!);
}

type AuthMail = { to: string; subject: string; html: string; text: string; suffix: string };

function buildMail(
  action: string,
  emailData: any,
  user: any,
  options: { to?: string; token?: string; tokenHash?: string; suffix?: string } = {},
): AuthMail {
  const to = String(options.to || user?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new AuthEmailPayloadError("invalid_recipient");
  }

  const token = String(options.token ?? emailData?.token ?? "");
  const tokenHash = String(options.tokenHash ?? emailData?.token_hash ?? "");
  const redirectTo = typeof emailData?.redirect_to === "string" ? emailData.redirect_to : SITE_URL;
  let subject = "NEXORA account security notification";
  let title = "Account security notification";
  let intro = "A security-related action was requested for your NEXORA account.";
  let primary = "";
  let text = `${subject}. If you did not request this action, contact NEXORA support.`;

  if (["signup", "magiclink", "reauthentication", "email"].includes(action)) {
    if (!/^\d{6}$/.test(token)) {
      // Only log shape metadata after signature verification. Never log a
      // token, hash, recipient, raw body or arbitrary action string.
      const rawCode = options.token ?? emailData?.token;
      safeLogger.error("Auth email hook: invalid verification code shape", {
        action,
        codeKind: rawCode == null ? "missing" : typeof rawCode,
        codeLength: typeof rawCode === "string" ? Math.min(rawCode.length, 128) : null,
        digitsOnly: typeof rawCode === "string" && /^[0-9]+$/.test(rawCode),
        hasVerificationHash: typeof tokenHash === "string" && tokenHash.length > 0,
      });
      throw new AuthEmailPayloadError("expected_six_digit_code");
    }
    title = action === "signup" ? "Verify your email address"
      : action === "magiclink" ? "Your NEXORA sign-in code"
      : action === "reauthentication" ? "Confirm this sensitive action"
      : "Your NEXORA email verification code";
    subject = action === "signup" ? "Verify your NEXORA email"
      : action === "magiclink" ? "Your NEXORA sign-in code"
      : action === "reauthentication" ? "Your NEXORA security code"
      : "Your NEXORA verification code";
    intro = action === "signup" ? "Return to the Verify your email address screen in NEXORA SalonOS and enter this code."
      : "Enter this one-time verification code in NEXORA SalonOS.";
    primary = `<div style="margin:24px 0;padding:22px;background:#f4f2ff;border-radius:12px;text-align:center;font-size:32px;font-weight:700;letter-spacing:8px;color:#5042ad;font-family:monospace;">${esc(token, 6)}</div>`;
    text = `Your NEXORA verification code is ${token}. ${intro} Use the most recent code and never share it.`;
  } else if (action === "recovery" || action === "invite") {
    if (!tokenHash) throw new AuthEmailPayloadError("missing_verification_hash");
    const verifyUrl = new URL(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/verify`);
    verifyUrl.searchParams.set("token", tokenHash);
    verifyUrl.searchParams.set("type", action);
    verifyUrl.searchParams.set("redirect_to", redirectTo);
    title = action === "recovery" ? "Reset your NEXORA password" : "Accept your NEXORA invitation";
    subject = action === "recovery" ? "Reset your NEXORA password" : "Your NEXORA invitation";
    intro = action === "recovery"
      ? "We received a request to reset your account password."
      : "You have been invited to join NEXORA SalonOS.";
    const label = action === "recovery" ? "Reset password" : "Accept invitation";
    primary = `<p style="margin:26px 0;"><a href="${esc(verifyUrl.toString(), 1800)}" style="display:inline-block;background:#6154c8;color:#fff;text-decoration:none;padding:14px 22px;border-radius:8px;font-weight:700;">${label}</a></p>`;
    text = `${subject}. Open this secure link to continue: ${verifyUrl.toString()}`;
  } else if (action === "email_change") {
    if (!tokenHash) throw new AuthEmailPayloadError("missing_verification_hash");
    const verifyUrl = new URL(`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/verify`);
    verifyUrl.searchParams.set("token", tokenHash);
    verifyUrl.searchParams.set("type", "email_change");
    verifyUrl.searchParams.set("redirect_to", redirectTo);
    title = "Confirm your email change";
    subject = "Confirm your NEXORA email change";
    intro = "A request was made to change the email address associated with your account.";
    primary = `<p style="margin:26px 0;"><a href="${esc(verifyUrl.toString(), 1800)}" style="display:inline-block;background:#6154c8;color:#fff;text-decoration:none;padding:14px 22px;border-radius:8px;font-weight:700;">Confirm email change</a></p>`;
    text = `Confirm your NEXORA email change: ${verifyUrl.toString()}`;
  } else {
    const notices: Record<string, { subject: string; title: string; body: string }> = {
      password_changed_notification: {
        subject: "Your NEXORA password was changed",
        title: "Password changed",
        body: "The password for your NEXORA account was changed. If you did not make this change, reset your password and contact support immediately.",
      },
      email_changed_notification: {
        subject: "Your NEXORA email address was changed",
        title: "Email address changed",
        body: `The email associated with your account was changed. Previous address: ${esc(emailData?.old_email || "not provided", 254)}. If you did not make this change, contact support immediately.`,
      },
      phone_changed_notification: {
        subject: "Your NEXORA phone number was changed",
        title: "Phone number changed",
        body: "The phone number associated with your NEXORA account was changed. If you did not make this change, contact support immediately.",
      },
      identity_linked_notification: {
        subject: "A sign-in method was linked to your NEXORA account",
        title: "Sign-in method linked",
        body: `A ${esc(emailData?.provider || "new")} sign-in method was linked to your account. If you did not make this change, contact support.`,
      },
      identity_unlinked_notification: {
        subject: "A sign-in method was removed from your NEXORA account",
        title: "Sign-in method removed",
        body: `A ${esc(emailData?.provider || "sign-in")} method was removed from your account. If you did not make this change, contact support.`,
      },
      mfa_factor_enrolled_notification: {
        subject: "A new security factor was added to NEXORA",
        title: "Security factor added",
        body: `A ${esc(emailData?.factor_type || "multi-factor")} verification method was added to your account. If you did not make this change, contact support immediately.`,
      },
      mfa_factor_unenrolled_notification: {
        subject: "A security factor was removed from NEXORA",
        title: "Security factor removed",
        body: `A ${esc(emailData?.factor_type || "multi-factor")} verification method was removed from your account. If you did not make this change, contact support immediately.`,
      },
    };
    const notice = notices[action];
    if (!notice) throw new AuthEmailPayloadError("unsupported_email_action");
    subject = notice.subject;
    title = notice.title;
    intro = notice.body;
    text = notice.body.replace(/<[^>]+>/g, "");
  }

  const html = `<!DOCTYPE html><html lang="en-IN" dir="ltr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head><body style="margin:0;background:#f4f5f9;color:#252535;font-family:Arial,Helvetica,sans-serif;"><div lang="en-IN" dir="ltr" style="padding:24px 12px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#fff;border:1px solid #e8e8ef;border-radius:14px;"><tr><td style="padding:26px;"><p style="color:#6154c8;font-weight:700;font-size:19px;">NEXORA SALONOS</p><h1 style="font-size:24px;">${esc(title)}</h1><p>Namaste ${esc(user?.user_metadata?.full_name || "there")},</p><p>${intro}</p>${primary}<p style="font-size:13px;color:#777;">${["signup","magiclink","reauthentication","email"].includes(action) ? "Use the most recent code and never share it, including with salon staff or NEXORA support." : "If you did not request this action, you can safely ignore this email and secure your account."}</p><p style="font-size:12px;color:#888;">Account email: ${esc(to,254)}</p></td></tr><tr><td style="padding:16px 26px;background:#fafaff;color:#777;font-size:12px;">NEXORA SalonOS · Account security notification</td></tr></table></td></tr></table></div></body></html>`;
  return { to, subject, html, text, suffix: options.suffix || "primary" };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (missingSettings.length) {
    safeLogger.error("Auth email hook: missing settings", { settings: missingSettings });
    return emailUnavailable();
  }

  try {
    // Use the Supabase Auth Send Email Hook secret for signature verification.
    verifier ??= new Webhook(HOOK_SECRET.replace(/^v1,whsec_/, ""));
  } catch {
    safeLogger.error("Auth email hook: invalid signing secret format");
    return emailUnavailable();
  }

  // Supabase gives HTTP hooks five seconds. Use one deadline for the
  // entire send, including both recipients for a secure email change.
  const deliveryDeadline = AbortSignal.timeout(1200);
  const raw = await req.text();
  if (!raw || raw.length > 128 * 1024) return new Response("Invalid hook payload", { status: 400 });

  let hook: any;
  try {
    const signatureHeaders: Record<string, string> = {};
    req.headers.forEach((value, name) => { signatureHeaders[name] = value; });
    hook = verifier.verify(raw, signatureHeaders);
  } catch {
    return new Response("Invalid Auth Hook signature", { status: 401 });
  }

  let sending = false;
  try {
    const emailData = hook?.email_data || {};
    const action = String(emailData.email_action_type || "");
    const user = hook?.user || {};
    const emails: AuthMail[] = [];

    if (action === "email_change") {
      // Supabase intentionally reverses the *_new token-hash suffixes for
      // backward compatibility. Keep each token paired with its documented
      // recipient when Secure Email Change is enabled.
      if (emailData.token_hash_new) {
        if (!emailData.token || !emailData.token_new || !emailData.token_hash || !user.email || !user.new_email) {
          throw new AuthEmailPayloadError("incomplete_secure_email_change");
        }
        emails.push(buildMail(action, emailData, user, {
          to: user.email, tokenHash: emailData.token_hash_new, suffix: "current",
        }));
        emails.push(buildMail(action, emailData, user, {
          to: user.new_email, tokenHash: emailData.token_hash, suffix: "new",
        }));
      } else if (user.new_email && emailData.token_hash && (emailData.token || emailData.token_new)) {
        emails.push(buildMail(action, emailData, user, {
          to: user.new_email, tokenHash: emailData.token_hash, suffix: "new",
        }));
      }
    } else {
      emails.push(buildMail(action, emailData, user));
    }

    if (!emails.length) throw new AuthEmailPayloadError("no_eligible_recipient");
    const hookId = req.headers.get("webhook-id") || "";

    sending = true;
    for (const mail of emails) {
      const headers: Record<string,string> = {
        Authorization: `Bearer ${RESEND_KEY}`,
        "Content-Type": "application/json",
      };
      if (hookId && /^[A-Za-z0-9._:-]{1,180}$/.test(hookId)) {
        headers["Idempotency-Key"] = `nexora-auth/${hookId}/${mail.suffix}`;
      }
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers,
        body: JSON.stringify({
          from: FROM,
          to: [mail.to],
          reply_to: REPLY_TO ? [REPLY_TO] : undefined,
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
          tags: [{ name: "application", value: "nexora-salonos" }, { name: "email_kind", value: "auth" }],
        }),
        signal: deliveryDeadline,
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        const providerCode = typeof error?.name === "string" && resendErrorNames.has(error.name) ? error.name : "unknown";
        safeLogger.error("Auth email hook: Resend rejected delivery", { status: response.status, providerCode });
        const retryable = response.status === 408 || response.status === 425
          || response.status === 429 || response.status >= 500;
        return retryable ? emailRetryable() : emailUnavailable();
      }
    }
    return Response.json({});
  } catch (error) {
    if (error instanceof AuthEmailPayloadError) {
      safeLogger.error("Auth email hook: signed email payload could not be processed", { reason: error.message });
    } else {
      safeLogger.error(sending
        ? (deliveryDeadline.aborted ? "Auth email hook: Resend request timed out" : "Auth email hook: Resend request failed")
        : "Auth email hook: internal processing error");
    }
    const transientFailure = sending
      && (deliveryDeadline.aborted || error instanceof TypeError || (error && typeof error === "object" && error.name === "TypeError"));
    return transientFailure ? emailRetryable() : emailUnavailable();
  }
});
