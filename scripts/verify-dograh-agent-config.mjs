import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const configureWorkflowPath = ".github/workflows/dograh-configure-agent.yml";
assert.equal(
  existsSync(configureWorkflowPath),
  false,
  "External Dograh publishing must stay outside repository CI; configure the private workflow in the Dograh dashboard.",
);

const configPath = "scripts/configure-dograh-agent.mjs";
const config = readFileSync(configPath, "utf8");
const keyHelperPath = "scripts/Invoke-DograhKnowledgeUpdate.ps1";
assert.equal(existsSync(keyHelperPath), true, "A Windows DPAPI key helper must persist the Dograh key between runs.");
const keyHelper = readFileSync(keyHelperPath, "utf8");

// External Dograh publishing is deliberately separate from all repository CI.
// Offline verifiers remain runnable by regular CI without credentials.
for (const workflow of readdirSync(".github/workflows")) {
  if (!/\.ya?ml$/.test(workflow)) continue;
  const source = readFileSync(`.github/workflows/${workflow}`, "utf8");
  assert.doesNotMatch(
    source,
    /configure_dograh|configure-dograh-agent\.mjs|secrets\.DOGRAH_API_TOKEN|secrets\.GOOGLE_AI_STUDIO_API_KEY/i,
    `${workflow} must not configure or publish the external Dograh workflow`,
  );
}

function expectRefusal(args, env, message) {
  const result = spawnSync(process.execPath, [configPath, ...args], {
    env,
    encoding: "utf8",
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, message);
}
expectRefusal(["--publish"], { CI: "true" }, /Dograh administration is disabled in CI/);
expectRefusal(["--publish"], { GITHUB_ACTIONS: "true" }, /Dograh administration is disabled in CI/);
expectRefusal([], {}, /Choose exactly one operation: --preflight, --configure, --publish, or --enable-widget/);
expectRefusal(["--configure"], {}, /Dograh mutations require an explicit --apply opt-in/);
expectRefusal(["--configure", "--apply"], {}, /DOGRAH_API_TOKEN is missing/);
expectRefusal(["--publish", "--apply"], {}, /DOGRAH_API_TOKEN is missing/);
expectRefusal(["--preflight", "--apply"], {}, /--preflight is read-only/);
const loader = readFileSync("public/dograh-widget-loader.js", "utf8");
const guide = readFileSync("docs/integrations/DOGRAH-NEXORA-SALONOS-VOICE-AGENT.md", "utf8");

function has(source, fragment, message) {
  assert.ok(source.includes(fragment), message);
}

// Keys must come from a trusted local environment and never be printed.
has(config, "process.env.DOGRAH_API_TOKEN", "Dograh admin token must come from the environment.");
assert.doesNotMatch(
  config,
  /GOOGLE_AI_STUDIO_API_KEY|ensureGoogleProviderConnection|ensureRealtimeModelConfiguration|model_configuration_override/,
  "A knowledge-only update must not need a Google key or replace the existing provider/model configuration.",
);
assert.ok(
  !/console\.log\([^\n]*(DOGRAH_API_TOKEN|GOOGLE_AI_STUDIO_API_KEY|googleApiKey|dograhApiToken)/i.test(config),
  "The configuration script must not log secret values.",
);

// The key helper stores a user-entered API key encrypted with Windows DPAPI
// outside the repository, then reuses it for future operations.
for (const required of [
  "Nexora\\Dograh\\dograh-api-key.dpapi",
  "ConvertFrom-SecureString -SecureString $SecureKey",
  "ConvertTo-SecureString -String $protected",
  "SetAccessRuleProtection($true, $false)",
  "Save-DograhKeyOnce -SecureKey $secure",
  "DOGRAH_API_TOKEN",
  "--preflight",
  "--configure --apply",
  "--publish --apply",
  "-DraftOnly",
  "-PublishOnly",
  "Remove-Item Env:DOGRAH_API_TOKEN",
]) {
  has(keyHelper, required, `DPAPI helper is missing safe key persistence behavior: ${required}`);
}
assert.doesNotMatch(
  keyHelper,
  /dgr_[A-Za-z0-9_-]{20,}/,
  "No actual Dograh key may be committed in the PowerShell helper.",
);
assert.doesNotMatch(
  keyHelper,
  /Write-Host[^\\r\\n]*DOGRAH_API_TOKEN|Write-Output[^\\r\\n]*DOGRAH_API_TOKEN/i,
  "The PowerShell helper must never display the API key.",
);

// Pin the configuration to the existing receptionist and the exact public host.
has(config, "const WORKFLOW_ID = 16972;", "Only existing Dograh workflow 16972 may be changed.");
has(config, 'const EMBED_HOST = "nexorasalon.online";', "The allowed host must remain exact.");
has(config, "const workflowConfigurations = current.workflow_configurations || {};", "Knowledge updates must preserve the current workflow provider/model/voice settings.");
has(config, 'await readFile(PUBLIC_PAGE_FAQ_DOCUMENT_PATH, "utf8")', "Dograh document construction must load the complete page-by-page FAQ source file.");
has(config, 'BASE_VERIFIED_INFORMATION_DOCUMENT.trimEnd() + "\\n\\n" + PUBLIC_PAGE_FAQ_DOCUMENT.trim()', "Dograh upload must append all page FAQs to the base website knowledge document.");
has(config, "existing Dograh provider, realtime model and voice settings were preserved", "Configuration output must confirm that model settings were left unchanged.");
has(config, '/workflow/${WORKFLOW_ID}/publish', "The existing workflow must publish only after its draft is saved and validated.");

// Salon-specific facts remain absent until the owner supplies an approved source.
has(config, "no owner-approved salon service catalogue", "Missing salon facts must remain explicit.");
has(config, "Do not invent, estimate, infer, or quote", "The agent must not invent salon facts.");
has(config, 'retrieval_mode: "full_document"', "The verified-information boundary must not depend on an unconfigured embeddings provider.");
has(config, "document_uuids", "The knowledge document must be attached to the receptionist flow.");
has(config, "verify refreshed verified-information knowledge document", "After replacing knowledge content, fetch fresh processing status instead of reusing stale document metadata.");
has(config, "## 5. Subscription plans and prices", "SalonOS plan prices must be available to knowledge retrieval.");
has(config, "complete public website knowledge base", "The Dograh knowledge document must cover the complete public website.");
has(config, "Before answering any factual question about NEXORA", "All Nexora website topics must require knowledge retrieval.");
has(config, "website assistant for NEXORA SalonOS", "The agent persona must be the SalonOS website/product assistant, not an individual salon receptionist.");
has(config, "Explain how NEXORA's booking feature works when asked about the product.", "Product booking questions must be answered from website knowledge rather than treated as requests to book a customer.");
has(config, "Do not route generic package wording to Lite/Grow/Standard/Premium prices.", "A salon treatment package must not be mistaken for a SalonOS subscription.");
has(config, "include Free Forever (₹0) alongside the paid options where relevant.", "Generic software-plan guidance must include the free tier.");
has(config, "assume nothing from the word “package” alone.", "Generic package questions must be disambiguated before quoting software prices.");
has(config, "## 1. Company and product identity", "Company/product information must be in the knowledge document.");
has(config, "## 2. What NEXORA SalonOS does", "Product capabilities must be in the knowledge document.");
has(config, "## 3. Website templates — all 16", "All 16 website templates must be in the knowledge document.");
has(config, "## 6. Plan entitlements — approved product matrix", "The approved plan feature matrix must be in the knowledge document.");
has(config, "## 8. Payments, booking deposits, and commission", "Payments and commission information must be in the knowledge document.");
has(config, "## 9. Growth Partner programme", "Growth Partner information must be in the knowledge document.");
has(config, "NEXORA Top Salon Jaipur Awards", "Homepage awards and competition information must be in the knowledge document.");
has(config, "## 10. Customer app and customer journey", "Customer app information must be in the knowledge document.");
has(config, "## 11. Help, contact, and public social channels", "Verified contact and support details must be in the knowledge document.");
has(config, "https://nexorasalon.online/pricing", "The pricing page must be a documented source.");
has(config, "https://nexorasalonos.tawk.help/", "The Help Centre URL must be in the knowledge document.");
has(config, "+91 7852877721", "The verified WhatsApp support contact must be in the knowledge document.");
has(config, "Mr. Vijay Kumar Tiwari", "The verified Founder/CEO identity must be in the knowledge document and voice prompts.");
has(config, "+91 78528 77721", "The official calling and WhatsApp contact must be formatted in the voice prompts.");
has(config, "every assistant turn", "The name-plus-ji rule must persist throughout the call.");
const greeting = JSON.parse(config.match(/const KHUSHI_GREETING = ("[^"\n]*");/)[1]);
assert.match(greeting, /^NEXORA SalonOS mein aapka swagat hai!/);
assert.match(greeting, /apna naam batayenge/);
for (const rule of ["preferred name","city or town","Namaste [preferred name] ji","Both answers are optional","not booking details"]) has(config,rule,"Personalized greeting must remain safe and optional.");
for (const role of ["Customer", "Growth Partner", "Job Post/Search", "Investor", "Guide me", "current builder step"]) assert.ok(config.includes(role), role);
assert.doesNotMatch(greeting, /Mujhe aapse baat karke khushi hui/i);
has(config, "Aapki madad karke bahut accha laga. Mujhe aapse baat karke khushi hui! Namaste!", "Closing must use the approved farewell.");
has(config, "startNode.data.greeting = KHUSHI_GREETING", "Configure the spoken first greeting.");
has(config, "Saved Khushi greeting differs", "Publish verifies the saved greeting.");
has(config, "never invent job listings", "Unverified role details must not be invented.");
has(config, "Months 1–6: 10%", "Growth Partner share schedule must be documented.");
has(config, "Months 7–12: 5%", "Growth Partner share schedule must be documented.");
has(config, "After month 12: 2%", "Growth Partner share schedule must be documented.");
has(config, "Do not limit retrieval to the words", "Retrieval must not be limited to plan/pricing intent.");
has(config, "kya features hain?", "Hindi/Hinglish non-pricing questions must be supported.");
has(config, "Exact Lite staff seat entitlement is contradictory", "Known source conflicts must be handled safely.");

has(config, "₹7,990 per year", "Lite annual price must be present in the plan knowledge document.");
has(config, "₹14,990 per year", "Grow annual price must be present in the plan knowledge document.");
has(config, "₹24,990 per year", "Standard annual price must be present in the plan knowledge document.");
has(config, "₹49,990 per year", "Premium annual price must be present in the plan knowledge document.");
has(config, "₹832.29 per month", "Lite monthly price must be present in the plan knowledge document.");
has(config, "mujhe ek plan lena hai", "Hindi/Hinglish plan intent must trigger knowledge retrieval.");
has(config, "retrieve the relevant section(s) of the complete public-website knowledge base", "The workflow prompt must retrieve all relevant website sections before answering.");

// The agent must redirect booking requests without collecting preferences.
has(config, "Voice conversation alone cannot book or store appointments", "Voice alone must not claim a booking; the verified checkout performs the actual transaction.");
has(config, "Do not ask for appointment service, date, time, name, or phone number", "Appointment intent must not collect booking details.");
has(config, "25% online advance through Razorpay", "The voice assistant must guide into the real advance checkout.");
has(loader, "nexora-ai-book-appointment", "The launcher must offer a real booking CTA.");
has(config, "Do not confirm unverified prices or hours", "Unverified prices/hours must never be confirmed.");
has(config, "officially published contact channels", "Booking intent must use official salon contacts.");
has(config, "Saved workflow does not match the voice-assisted checkout and tenant information policy", "Publish must reject stale prompts.");
assert.doesNotMatch(config, /informational only unless|Which service are they interested in\?|What date do they prefer\?|What time do they prefer\?/i, "No conditional booking exception or appointment questionnaire.");
has(config, "The preferences are not stored or sent to the salon as an appointment or enquiry record.", "The knowledge boundary must deny unconfigured enquiry storage.");
has(config, "No appointment or slot is reserved.", "The agent must not claim a reservation.");
has(config, "No staff member is notified or will confirm/call back.", "The agent must not claim staff follow-up.");
has(config, "I have recorded your enquiry", "The prompt must prohibit recorded-enquiry claims.");
has(config, "Do not claim that the voice conversation itself has stored a booking or taken payment.", "The spoken appointment response must disclose the handoff boundary.");
has(config, "async function preflightDograhState()", "Workflow and embed-token checks must run before configuration writes.");
has(config, "const preflight = await preflightDograhState();", "Configuration must stop before writes when the existing target does not match.");
assert.ok(!config.includes("Their name is optional"), "The no-persistence agent must not ask for optional identity details.");
assert.ok(!config.includes("service_role"), "No service-role credential belongs in this website voice agent.");
assert.ok(!config.includes("/api/booking"), "No unapproved booking endpoint may be wired by this release.");

// Every workflow node must consume the current public salon context and keep it non-authoritative.
for (const key of ['booking_checkout_scope', 'salon_display_name', 'salon_details', 'salon_services_1', 'salon_services_2', 'salon_services_3', 'salon_branches', 'salon_team', 'salon_list_partial']) {
  has(config, '{{initial_context.' + key + ' | ', 'Missing Dograh current-salon context: ' + key);
}
for (const name of ['GLOBAL_RULES', 'START_PROMPT', 'APPOINTMENT_PROMPT', 'CLOSING_PROMPT']) {
  assert.ok(config.includes(name + ' + "\\n\\n" + TENANT_CONTEXT_RULES'), 'Tenant policy must be applied at every voice node');
}
has(config, 'may be stale or visitor-modified', 'Never treat browser context as authoritative.');
has(config, 'never substitute NEXORA support, another salon', 'Tenant questions must not be answered with another salon or platform support.');
// Visitor context must not forward query strings, fragments, or private identifiers.
has(loader, "window.location.origin + window.location.pathname", "Only the public page origin/path may be sent.");
has(loader, "nexora-plan-assistant-button", "A dedicated website plan assistant button must be rendered.");
has(loader, "api.start()", "The custom plan button must start the voice agent from a user gesture.");
has(loader, "api.end()", "The custom plan button must end an active voice session.");
has(loader, "publicMarketingPaths", "The custom assistant button must be enabled across public marketing routes.");
has(loader, "प्लान जानें — AI से बात करें", "The custom website button must have a Hindi plan-help label.");
assert.ok(!loader.includes("window.location.href"), "The full visitor URL must never be sent.");
has(guide, "no verified salon information", "The PR documentation must disclose the missing approved salon information.");
has(guide, "UNVERIFIED — DO NOT PRESENT AS FACT", "The guide must separate unverified facts from safe fallbacks.");
has(guide, "No verified booking API", "The PR documentation must disclose the absent booking integration.");


// No finite FAQ list may constrain visitor wording. Verify the open-ended
// intent/follow-up policy and the larger internal regression corpus.
for (const required of [
  "Visitors may ask any question in their own words",
  "examples in the knowledge document are illustrative",
  "arbitrary natural-language questions",
  "synonyms, slang, incomplete phrases",
  "Use the full conversation context for follow-ups",
  "Do not ask the visitor to repeat themselves",
  "answer every part supported by the knowledge base",
  "Never tell visitors they must ask a listed question",
  "never a question menu",
  "If the visitor's meaning is ambiguous",
  "politely explain the assistant's scope",
  "Never require exact FAQ wording",
  "Never tell the visitor to use only predefined questions",
  "Free Forever (₹0)",
  "Do not route generic package wording",
  "assume nothing from the word “package” alone",
]) {
  has(config, required, `Open-ended query handling is missing: ${required}`);
}
// All website FAQ sources are preserved page-by-page: static source arrays plus
// the current published public.faqs snapshot. Enforce the per-page counts so a
// page FAQ cannot silently disappear from the Dograh knowledge source.
const pageFaqPath = "docs/integrations/DOGRAH-NEXORA-PUBLIC-PAGE-FAQ.md";
assert.equal(existsSync(pageFaqPath), true, "The complete page-by-page FAQ source must be present.");
const pageFaq = readFileSync(pageFaqPath, "utf8");
for (const required of [
  "## 1. Home — /",
  "## 2. SalonOS product landing page — /salon-os",
  "## 3. Pricing — /pricing",
  "## 4. About Rogentara / NEXORA — /about",
  "## 5. Salon onboarding — /salon-onboarding",
  "## 6. Why NEXORA — /why-nexora",
  "## 7. Growth Partner Rewards — /growth-partner-rewards",
  "## 8. Public pages with no dedicated FAQ accordion",
  "## 9. Exact source mapping and refresh rules",
  "## 10. Completeness limits",
  "public.faqs snapshot (15)",
  "Source review date:** 2026-12-28",
]) {
  has(pageFaq, required, `Page-by-page FAQ source is missing: ${required}`);
}
const expectedPageFaqCounts = [
  ["## 1. Home — /", "## 2. SalonOS product landing page — /salon-os", 14],
  ["## 2. SalonOS product landing page — /salon-os", "## 3. Pricing — /pricing", 32],
  ["## 3. Pricing — /pricing", "## 4. About Rogentara / NEXORA — /about", 17],
  ["## 4. About Rogentara / NEXORA — /about", "## 5. Salon onboarding — /salon-onboarding", 5],
  ["## 5. Salon onboarding — /salon-onboarding", "## 6. Why NEXORA — /why-nexora", 5],
  ["## 6. Why NEXORA — /why-nexora", "## 7. Growth Partner Rewards — /growth-partner-rewards", 6],
  ["## 7. Growth Partner Rewards — /growth-partner-rewards", "## 8. Public pages with no dedicated FAQ accordion", 5],
];
for (const [startHeading, endHeading, expectedCount] of expectedPageFaqCounts) {
  const start = pageFaq.indexOf(startHeading);
  const end = pageFaq.indexOf(endHeading, start + startHeading.length);
  assert.ok(start >= 0 && end > start, `Page FAQ section boundaries are missing: ${startHeading}`);
  const section = pageFaq.slice(start, end);
  const actualCount = (section.match(/^\*\*Q:/gm) || []).length;
  assert.equal(actualCount, expectedCount, `${startHeading} must contain exactly ${expectedCount} source Q&As; got ${actualCount}.`);
}
const totalPageFaqQuestions = (pageFaq.match(/^\*\*Q:/gm) || []).length;
assert.equal(totalPageFaqQuestions, 84, `The complete FAQ source inventory must contain 84 entries; got ${totalPageFaqQuestions}.`);

const openEndedQaPath = "docs/integrations/DOGRAH-NEXORA-WEBSITE-ASSISTANT-QA.md";
assert.equal(existsSync(openEndedQaPath), true, "The internal open-ended assistant QA corpus must be present.");
const openEndedQa = readFileSync(openEndedQaPath, "utf8");
for (const required of [
  "not a user question menu",
  "Company, product and use-case discovery",
  "Website builder, templates and publishing",
  "Product workflows and operations",
  "Payments, commission and settlement",
  "WhatsApp, email and third-party integrations",
  "Contextual follow-ups",
  "Ambiguous intent and clarification",
  "Out-of-scope, unknown facts and adversarial prompts",
  "fresh, previously unseen paraphrases",
  "visitor is never required to use these exact test phrases",
  "zero cost",
  "Kaunsa package best hai?",
  "SalonOS software subscription",
]) {
  has(openEndedQa, required, `Open-ended QA corpus is missing required coverage: ${required}`);
}

const evidenceTemplatePath = "docs/integrations/DOGRAH-PR384-TEST-EVIDENCE-TEMPLATE.md";
assert.equal(existsSync(evidenceTemplatePath), true, "Desktop/Android evidence template must be present.");
const evidenceTemplate = readFileSync(evidenceTemplatePath, "utf8");
for (const required of [
  "Desktop Chrome — real microphone/WebRTC",
  "Android Chrome — real microphone/WebRTC",
  "Hindi conversation",
  "English conversation",
  "Hinglish/code-switching",
  "Allowed-domain enforcement",
  "Enable Embedding",
  "Release decision: NOT APPROVED",
]) {
  has(evidenceTemplate, required, `Evidence template is missing required coverage: ${required}`);
}
console.log("PASS: Dograh configuration is secret-safe and workflow-pinned; desktop/Android language, WebRTC, privacy, persistence and release-evidence coverage is present.");

const singleUi = readFileSync('public/nexora-voice-ui.js','utf8');
has(singleUi, "booking_checkout_scope:'platform_information'", 'Public marketing assistant uses information-only scope.');
has(config, 'do not instruct the visitor to click a booking CTA on this page', 'Marketing scope must not advertise a missing booking CTA.');
