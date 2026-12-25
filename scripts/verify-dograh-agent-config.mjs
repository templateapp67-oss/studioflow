import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = readFileSync("scripts/configure-dograh-agent.mjs", "utf8");
const ci = readFileSync(".github/workflows/ci.yml", "utf8");

// Dograh configuration publishes an external workflow: require a manual,
// explicit boolean opt-in and never run this write from pull_request CI.
assert.match(ci, /workflow_dispatch:\n\s+inputs:\n\s+configure_dograh:[\s\S]*?type: boolean\n\s+default: false/,
  "Dograh publishing must be disabled by default and require a manual boolean input");
assert.match(ci, /name: Manually configure and publish the existing Dograh voice workflow\n\s+if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.configure_dograh == true \}\}/,
  "The external Dograh write must run only after explicit manual opt-in");
assert.doesNotMatch(ci, /github\.event_name == 'pull_request'[\s\S]{0,250}configure-dograh-agent\.mjs/,
  "Pull-request checks must never publish the external Dograh workflow");
const loader = readFileSync("public/dograh-widget-loader.js", "utf8");
const guide = readFileSync("docs/integrations/DOGRAH-NEXORA-SALONOS-VOICE-AGENT.md", "utf8");

function has(source, fragment, message) {
  assert.ok(source.includes(fragment), message);
}

// Keys must be sourced from Actions Secrets only, and never printed.
has(config, "process.env.DOGRAH_API_TOKEN", "Dograh admin token must come from the environment.");
has(config, "process.env.GOOGLE_AI_STUDIO_API_KEY", "Google AI Studio key must come from the environment.");
assert.ok(
  !/console\.log\([^\n]*(DOGRAH_API_TOKEN|GOOGLE_AI_STUDIO_API_KEY|googleApiKey|dograhApiToken)/i.test(config),
  "The configuration script must not log secret values.",
);

// Pin the configuration to the existing receptionist and the exact public host.
has(config, "const WORKFLOW_ID = 16972;", "Only existing Dograh workflow 16972 may be changed.");
has(config, 'const EMBED_HOST = "nexorasalon.online";', "The allowed host must remain exact.");
has(config, 'const PROVIDER_NAME = "NEXORA Google AI Studio";', "Use the named Google provider connection.");
has(config, 'model: "gemini-3.8-live"', "The configured voice model must be Gemini 3.8 Live.");
has(config, 'model: "gemini-3.5-flash"', "The Realtime configuration must retain a separate Gemini Flash LLM.");
has(config, 'voice: "Kore"', "The selected realtime voice must be in Dograh's supported list.");
has(config, 'language: "hi"', "The realtime language default must be Hindi.");
has(config, '"/model-connections/resolve"', "Dograh must validate the named model configuration before publish.");
has(config, '/workflow/${WORKFLOW_ID}/publish', "The existing workflow must publish only after its draft is saved and validated.");

// Salon-specific facts remain absent until the owner supplies an approved source.
has(config, "no owner-approved salon service catalogue", "Missing salon facts must remain explicit.");
has(config, "Do not invent, estimate, infer, or quote", "The agent must not invent salon facts.");
has(config, 'retrieval_mode: "full_document"', "The verified-information boundary must not depend on an unconfigured embeddings provider.");
has(config, "document_uuids", "The knowledge document must be attached to the receptionist flow.");

// The agent may discuss preferences, but cannot claim persistence, notification, or booking.
has(config, "The preferences are not stored or sent to the salon.", "The knowledge boundary must deny unconfigured enquiry storage.");
has(config, "No appointment or slot is reserved.", "The agent must not claim a reservation.");
has(config, "No staff member is notified.", "The agent must not claim notification.");
has(config, "Maine request save ya salon ko send nahi ki hai", "The spoken appointment response must disclose no save/send.");
has(config, "async function preflightDograhState()", "Workflow and embed-token checks must run before configuration writes.");
has(config, "const preflight = await preflightDograhState();", "Configuration must stop before writes when the existing target does not match.");
assert.ok(!config.includes("Their name is optional"), "The no-persistence agent must not ask for optional identity details.");
assert.ok(!config.includes("service_role"), "No service-role credential belongs in this website voice agent.");
assert.ok(!config.includes("/api/booking"), "No unapproved booking endpoint may be wired by this release.");

// Visitor context must not forward query strings, fragments, or private identifiers.
has(loader, "window.location.origin + window.location.pathname", "Only the public page origin/path may be sent.");
assert.ok(!loader.includes("window.location.href"), "The full visitor URL must never be sent.");
has(guide, "no verified salon information", "The PR documentation must disclose the missing approved salon information.");
has(guide, "No verified booking API", "The PR documentation must disclose the absent booking integration.");

console.log("PASS: Dograh agent configuration is secret-safe, pinned to workflow 16972, avoids invented salon facts, and makes no unsupported booking or notification claims.");
