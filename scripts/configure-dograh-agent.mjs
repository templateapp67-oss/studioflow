import { readFile } from "node:fs/promises";

// Dograh changes are real external mutations. Require an explicit operation.
// --configure refreshes the complete website knowledge and saves a workflow draft,
// while preserving the existing Dograh provider and realtime voice model.
// --publish publishes that saved draft.
// --enable-widget changes the public website embedding configuration.
if (process.env.CI || process.env.GITHUB_ACTIONS) {
  throw new Error("Dograh administration is disabled in CI; run locally with a trusted operator key.");
}
const allowedArguments = new Set(["--preflight", "--configure", "--publish", "--enable-widget", "--apply"]);
const suppliedArguments = process.argv.slice(2);
if (suppliedArguments.some((argument) => !allowedArguments.has(argument))) {
  throw new Error("Unsupported argument. Choose one operation and use --apply only for an approved mutation.");
}
const requestedOperations = ["--preflight", "--configure", "--publish", "--enable-widget"]
  .filter((flag) => suppliedArguments.includes(flag));
if (requestedOperations.length !== 1) {
  throw new Error("Choose exactly one operation: --preflight, --configure, --publish, or --enable-widget.");
}
const OPERATION = requestedOperations[0];
const applyRequested = suppliedArguments.includes("--apply");
if (OPERATION === "--preflight" && applyRequested) {
  throw new Error("--preflight is read-only and must not include --apply.");
}
if (OPERATION !== "--preflight" && !applyRequested) {
  throw new Error("Dograh mutations require an explicit --apply opt-in after owner approval.");
}

const API_BASE = `${(process.env.DOGRAH_API_URL || "https://api.dograh.com").replace(/\/$/, "")}/api/v1`;
const WORKFLOW_ID = 16972;
const EMBED_HOST = "nexorasalon.online";
const KNOWLEDGE_FILENAME = "Nexora-Salon-verified-information.md";
const KNOWLEDGE_MARKER = "This document is a verified-information boundary, not a substitute for owner-approved salon facts.";

const dograhApiToken = process.env.DOGRAH_API_TOKEN?.trim();

if (!dograhApiToken) throw new Error("DOGRAH_API_TOKEN is missing from the trusted local environment.");
if (!/^dgr_/.test(dograhApiToken)) {
  throw new Error("DOGRAH_API_TOKEN does not have the expected Dograh API-key prefix. Value was not logged.");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, { method = "GET", body, label = path } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        "X-API-Key": dograhApiToken,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error(`Could not reach Dograh API for ${label}. Network details and secrets are omitted.`);
  }

  if (!response.ok) {
    // Never print provider/API response bodies: validation errors can echo input.
    throw new Error(`Dograh API returned HTTP ${response.status} for ${label}; response body omitted to protect credentials.`);
  }
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    throw new Error(`Dograh API returned invalid JSON for ${label}.`);
  }
}

function must(condition, message) {
  if (!condition) throw new Error(message);
}

function responseArray(value, key, label) {
  const result = Array.isArray(value) ? value : value?.[key];
  must(Array.isArray(result), `Unexpected ${label} response shape.`);
  return result;
}

async function preflightDograhState() {
  const loader = await readFile("public/dograh-widget-loader.js", "utf8");
  const tokenMatch = loader.match(/[?&]token=([^&'"\s]+)/);
  must(tokenMatch?.[1], "Could not find the current Dograh embed token in the public loader.");
  const expectedToken = tokenMatch[1];

  const existingEmbed = await api(`/workflow/${WORKFLOW_ID}/embed-token`, {
    label: "preflight current Dograh website embed",
  });
  must(existingEmbed?.token === expectedToken,
    "The Dograh embed token does not match the PR loader; refusing to rotate or recreate it automatically.");
  // An inactive embed is allowed through preflight so --enable-widget can activate
  // the existing token. No token rotation is performed by this script.

  const workflow = await api(`/workflow/fetch/${WORKFLOW_ID}`, {
    label: "preflight existing Nexora Salon workflow",
  });
  must(workflow.id === WORKFLOW_ID, "Dograh returned a different workflow ID.");
  must(String(workflow.name || "").toLowerCase().includes("nexora salon"),
    "Workflow 16972 is not named for Nexora Salon; no configuration writes were made.");
  must(workflow.workflow_definition && Array.isArray(workflow.workflow_definition.nodes),
    "Dograh workflow definition was missing nodes; no configuration writes were made.");

  const nodes = workflow.workflow_definition.nodes;
  pickNode(nodes, "globalNode", (data) => /receptionist rules/i.test(data.name || ""), "Receptionist Rules");
  pickNode(nodes, "startCall", (data) => /greeting/i.test(data.name || ""), "Greeting");
  pickNode(nodes, "agentNode", (data) => /appointment enquiry/i.test(data.name || ""), "Appointment Enquiry");
  pickNode(nodes, "endCall", (data) => /closing/i.test(data.name || ""), "Closing");

  return { expectedToken };
}

function pickNode(nodes, type, predicate, label) {
  const matches = nodes.filter((node) => node.type === type && predicate(node.data || {}));
  must(matches.length === 1, `Expected exactly one ${label} node; found ${matches.length}. No workflow graph changes were published.`);
  return matches[0];
}

async function saveWorkflowDraft(documentUuid) {
  const current = await api(`/workflow/fetch/${WORKFLOW_ID}`, {
    label: "fetch existing Nexora Salon workflow",
  });
  must(current.id === WORKFLOW_ID, "Dograh returned a different workflow ID.");
  must(
    String(current.name || "").toLowerCase().includes("nexora salon"),
    "Workflow 16972 is not named for Nexora Salon; refusing to change an unrelated workflow.",
  );
  must(current.workflow_definition && Array.isArray(current.workflow_definition.nodes),
    "Dograh workflow definition was missing nodes.");

  const definition = structuredClone(current.workflow_definition);
  const nodes = definition.nodes;
  const globalNode = pickNode(nodes, "globalNode", (data) => /receptionist rules/i.test(data.name || ""), "Receptionist Rules");
  const startNode = pickNode(nodes, "startCall", (data) => /greeting/i.test(data.name || ""), "Greeting");
  const appointmentNode = pickNode(nodes, "agentNode", (data) => /appointment enquiry/i.test(data.name || ""), "Appointment Enquiry");
  const endNode = pickNode(nodes, "endCall", (data) => /closing/i.test(data.name || ""), "Closing");

  globalNode.data.prompt = GLOBAL_RULES;
  startNode.data.greeting_type = "text";
  startNode.data.greeting = "Namaste! Welcome to Nexora Salon. Main aapki kaise help kar sakti hoon? Aap Hindi, Hinglish ya English mein baat kar sakte hain.";
  startNode.data.prompt = START_PROMPT;
  appointmentNode.data.prompt = APPOINTMENT_PROMPT;
  endNode.data.prompt = CLOSING_PROMPT;

  for (const node of [startNode, appointmentNode]) {
    const linked = Array.isArray(node.data.document_uuids) ? node.data.document_uuids : [];
    node.data.document_uuids = [...new Set([...linked, documentUuid])];
  }

  // Keep the existing provider, model and voice configuration byte-for-byte unchanged.
  const workflowConfigurations = current.workflow_configurations || {};

  await api(`/workflow/${WORKFLOW_ID}`, {
    method: "PUT",
    label: "save Nexora Salon workflow draft",
    body: {
      name: current.name,
      workflow_definition: definition,
      workflow_configurations: workflowConfigurations,
    },
  });

  return { documentUuid };
}

async function publishSavedWorkflow() {
  const current = await api(`/workflow/fetch/${WORKFLOW_ID}`, {
    label: "verify saved Nexora Salon workflow draft before publishing",
  });
  must(current.id === WORKFLOW_ID, "Dograh returned a different workflow ID.");
  must(String(current.name || "").toLowerCase().includes("nexora salon"),
    "Workflow 16972 is not named for Nexora Salon; refusing to publish.");
  const nodes = current.workflow_definition?.nodes;
  must(Array.isArray(nodes), "Workflow draft has no node list.");
  const requiredPrompts = [
    [pickNode(nodes, "globalNode", (data) => /receptionist rules/i.test(data.name || ""), "Receptionist Rules"), GLOBAL_RULES],
    [pickNode(nodes, "startCall", (data) => /greeting/i.test(data.name || ""), "Greeting"), START_PROMPT],
    [pickNode(nodes, "agentNode", (data) => /appointment enquiry/i.test(data.name || ""), "Appointment Enquiry"), APPOINTMENT_PROMPT],
    [pickNode(nodes, "endCall", (data) => /closing/i.test(data.name || ""), "Closing"), CLOSING_PROMPT],
  ];
  must(requiredPrompts.every(([node, prompt]) => node.data.prompt === prompt), "Saved workflow does not match the informational-only assistant policy. Reconfigure and review before publishing.");
  const linkedNodes = nodes.filter((node) =>
    ["startCall", "agentNode"].includes(node.type) &&
    Array.isArray(node.data?.document_uuids) &&
    node.data.document_uuids.length > 0
  );
  must(linkedNodes.length >= 2, "Verified-information knowledge document is not attached to the expected workflow nodes.");
  const published = await api(`/workflow/${WORKFLOW_ID}/publish`, {
    method: "POST",
    label: "publish Nexora Salon Gemini workflow",
    body: {
      version_name: "NEXORA complete website knowledge",
      change_description: "Refresh the complete public Nexora website knowledge, require retrieval for every factual website answer, and apply the informational-only booking boundary while preserving the existing voice model.",
    },
  });
  must(published?.status === "published", "Dograh did not confirm that the updated workflow version is published.");
  return published;
}

async function enableAndVerifyWidget(expectedToken) {
  const saved = await api(`/workflow/${WORKFLOW_ID}/embed-token`, {
    method: "POST",
    label: "enable and save Nexora Salon floating voice widget",
    body: {
      allowed_domains: [EMBED_HOST],
      settings: {
        widgetType: "voice",
        embedMode: "floating",
        position: "bottom-right",
        buttonText: "Talk to Nexora",
        buttonColor: "#10b981",
        callToActionText: "Hindi, Hinglish ya English mein baat karein",
        size: "medium",
        autoStart: false,
      },
      usage_limit: null,
      expires_in_days: null,
    },
  });

  must(saved?.is_active === true, "Dograh did not confirm Enable Embedding is ON.");
  must(saved.token === expectedToken, "Dograh changed the active embed token unexpectedly. The website loader was not modified.");
  must(
    Array.isArray(saved.allowed_domains) &&
      saved.allowed_domains.length === 1 &&
      saved.allowed_domains[0] === EMBED_HOST,
    "Dograh did not save the exact production allowed-domain list.",
  );
  must(saved.settings?.widgetType === "voice", "Dograh did not save Voice Agent mode.");
  must(saved.settings?.embedMode === "floating", "Dograh did not save Floating Widget mode.");
  must(saved.settings?.buttonText === "Talk to Nexora", "Dograh did not save the configured widget label.");

  // Confirm persistence with a fresh authenticated read, not only the POST response.
  const persisted = await api(`/workflow/${WORKFLOW_ID}/embed-token`, {
    label: "fresh authenticated read of saved Nexora Salon embedding configuration",
  });
  must(persisted?.is_active === true, "Fresh Dograh API read did not confirm embedding remains enabled.");
  must(persisted.token === expectedToken, "Fresh Dograh API read returned a different embed token.");
  must(
    Array.isArray(persisted.allowed_domains) &&
      persisted.allowed_domains.length === 1 &&
      persisted.allowed_domains[0] === EMBED_HOST,
    "Fresh Dograh API read did not confirm the exact saved production domain.",
  );
  must(persisted.settings?.widgetType === "voice", "Fresh Dograh API read did not confirm Voice Agent mode.");
  must(persisted.settings?.embedMode === "floating", "Fresh Dograh API read did not confirm Floating Widget mode.");
  must(persisted.settings?.buttonText === "Talk to Nexora", "Fresh Dograh API read did not confirm the saved widget label.");

  const liveConfig = await fetch(`${API_BASE}/public/embed/config/${expectedToken}`, {
    headers: { Origin: `https://${EMBED_HOST}` },
  });
  if (!liveConfig.ok) {
    throw new Error(`Dograh public embed verification returned HTTP ${liveConfig.status}; response body omitted.`);
  }
  const publicConfig = await liveConfig.json();
  must(publicConfig.workflow_id === WORKFLOW_ID, "The public widget token does not resolve to workflow 16972.");
  must(publicConfig.settings?.widgetType === "voice", "The public widget endpoint did not return voice mode.");
  must(publicConfig.settings?.embedMode === "floating", "The public widget endpoint did not return floating mode.");
  return { enabled: true, workflowId: publicConfig.workflow_id, domain: EMBED_HOST };
}

async function main() {
  console.log(`Dograh operation ${OPERATION} started for workflow 16972. Credentials are not printed.`);
  const preflight = await preflightDograhState();
  console.log("PASS: existing workflow identity, graph and embed token verified.");

  if (OPERATION === "--preflight") {
    console.log("PASS: existing workflow and embed token verified. No Dograh writes were made.");
    return;
  }

  if (OPERATION === "--configure") {
    const knowledge = await ensureKnowledgeDocument();
    await saveWorkflowDraft(knowledge.document_uuid);
    console.log(`PASS: complete public-website knowledge document processed (status=${knowledge.processing_status}).`);
    console.log("PASS: website retrieval prompts and knowledge attachment saved to the workflow draft.");
    console.log("PASS: existing Dograh provider, realtime model and voice settings were preserved.");
    console.log("NOTICE: the workflow draft has NOT been published and website embedding was NOT changed.");
    return;
  }

  if (OPERATION === "--publish") {
    const published = await publishSavedWorkflow();
    console.log(`PASS: workflow 16972 published (version ${published.version_number}).`);
    console.log("NOTICE: website embedding was not changed.");
    return;
  }

  if (OPERATION === "--enable-widget") {
    const widget = await enableAndVerifyWidget(preflight.expectedToken);
    console.log(`PASS: website embed active for ${widget.domain}, Voice Agent, Floating Widget; public config resolves to workflow ${widget.workflowId}.`);
    return;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Dograh configuration failed; details omitted.");
  process.exitCode = 1;
});
