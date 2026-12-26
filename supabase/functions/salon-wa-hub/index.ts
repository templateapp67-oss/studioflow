import {
  resolveOwnerBookingAlerts,
  suppressedReason,
} from "../_shared/bookingNotificationPreference.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
const env = (key: string) => Deno.env.get(key) || "";
const url = env("SUPABASE_URL"),
  key = env("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
import {
  browserCorsHeaders,
  isAllowedBrowserOrigin,
} from "../_shared/browserCors.ts";
const headers = {
  "Access-Control-Allow-Headers":
    "authorization,apikey,content-type,x-client-info",
  "Content-Type": "application/json",
};
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { headers, status });
const get = (r: any) => {
  if (r.error) throw Error("Database operation failed");
  return r.data;
};
const one = async (
  table: string,
  owner: string,
  filter: Record<string, string> = {},
) =>
  get(
    await db
      .from(table)
      .select("*")
      .match({ owner_id: owner, ...filter })
      .maybeSingle(),
  );
const provider = (owner: string) =>
  JSON.parse(env("WA_HUB_TENANTS") || "{}")[owner] || {};
class ProviderRejectedError extends Error {
  constructor() {
    super("Provider rejected the message request.");
    this.name = "ProviderRejectedError";
  }
}
async function post(endpoint: string, data: unknown, auth = "") {
  const r = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: auth } : {}),
    },
    body: JSON.stringify(data),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    // A 4xx response confirms that the provider rejected the send. A 5xx,
    // timeout or transport error may have happened after acceptance.
    if (r.status >= 400 && r.status < 500)
      throw new ProviderRejectedError();
    throw Error("Provider outcome could not be confirmed.");
  }
  if (body.error || body.success === false)
    throw new ProviderRejectedError();
  return body;
}
async function signed(raw: string, signature: string, secret: string) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    k,
    Uint8Array.from(signature.match(/../g)!, (x) => parseInt(x, 16)),
    enc.encode(raw),
  );
}
async function cloud(owner: string, to: string, payload: object, connection?: any) {
  const c = provider(owner);
  if (!c.token || !/^\d+$/.test(c.numberId))
    throw Error("Cloud not configured");
  const connected = connection || await one("salon_whatsapp_connections", owner, {
    phone_number_id: c.numberId,
    connection_status: "connected",
  });
  if (!connected?.webhook_subscribed) throw Error("Number not connected");
  return post(
    "https://graph.facebook.com/" +
      (env("META_GRAPH_API_VERSION") || "v27.0") +
      "/" +
      c.numberId +
      "/messages",
    { messaging_product: "whatsapp", to, ...payload },
    "Bearer " + c.token,
  );
}
const preferenceStore: Parameters<typeof resolveOwnerBookingAlerts>[0] = {
  auth: { admin: { getUserById: async (id) => db.auth.admin.getUserById(id) } },
  from: (table) => ({
    select: (columns) => ({
      eq: (name, value) => ({
        maybeSingle: async () => {
          const result = await db
            .from(table)
            .select(columns)
            .eq(name, value)
            .maybeSingle<Record<string, unknown>>();
          return { data: result.data, error: result.error };
        },
      }),
    }),
  }),
};
async function access(owner: string, feature: string) {
  return get(await db.rpc("wa_access", { o: owner, f: feature })) === true;
}
async function reserve(owner: string, id: string, feature: string) {
  return get(await db.rpc("wa_reserve", { o: owner, k: id, f: feature }));
}
function billingAuth() {
  const id = env("WA_BILLING_RAZORPAY_KEY_ID"),
    secret = env("WA_BILLING_RAZORPAY_KEY_SECRET");
  if (
    !id.startsWith("rzp_live_") ||
    !secret ||
    !env("WA_BILLING_WEBHOOK_SECRET")
  )
    throw Error("Live billing is not configured");
  return "Basic " + btoa(id + ":" + secret);
}
async function billingWebhook(raw: string, req: Request) {
  if (
    !(await signed(
      raw,
      req.headers.get("x-razorpay-signature") || "",
      env("WA_BILLING_WEBHOOK_SECRET"),
    ))
  )
    return response({}, 401);
  const b = JSON.parse(raw),
    event = req.headers.get("x-razorpay-event-id");
  const link = b.payload?.payment_link?.entity;
  if (b.event === "payment_link.expired" || b.event === "payment_link.cancelled") {
    const terminal = b.event === "payment_link.expired" ? "expired" : "cancelled";
    if (!event || !link?.id || !link?.reference_id || link.currency !== "INR")
      return response({}, 409);
    const row = get(
      await db.from("wa_topups").select("*").eq("id", link.reference_id).maybeSingle(),
    );
    if (!row || row.reference !== link.id || row.amount !== link.amount)
      return response({}, 409);
    // Verify the current provider state as well as the signed event. This
    // prevents a delayed lifecycle event from retiring a link that was paid.
    const auth = billingAuth();
    const lookup = await fetch(
      "https://api.razorpay.com/v1/payment_links/" + encodeURIComponent(link.id),
      { headers: { Authorization: auth }, redirect: "error", signal: AbortSignal.timeout(12000) },
    );
    const verifiedLink = await lookup.json().catch(() => ({}));
    if (!lookup.ok || verifiedLink.id !== row.reference ||
        verifiedLink.reference_id !== row.id || verifiedLink.currency !== "INR" ||
        verifiedLink.amount !== row.amount || verifiedLink.status !== terminal)
      return response({}, 409);
    // Only a still-pending request can move to a terminal state. A paid row
    // is never downgraded by a delayed cancel/expiry webhook.
    get(
      await db.from("wa_topups").update({ status: terminal, event_id: event })
        .eq("id", row.id).eq("owner_id", row.owner_id).eq("status", "pending"),
    );
    return response({ ok: true });
  }
  if (b.event !== "payment_link.paid") return response({ ignored: true });
  const pay = b.payload?.payment?.entity;
  if (
    !event ||
    !link ||
    !pay ||
    link.status !== "paid" ||
    pay.status !== "captured" ||
    link.currency !== "INR" ||
    pay.currency !== "INR" ||
    link.amount !== pay.amount ||
    link.amount_paid !== pay.amount ||
    !pay.id ||
    !link.id ||
    !link.reference_id
  )
    return response({}, 409);
  const row = get(
    await db
      .from("wa_topups")
      .select("*")
      .eq("id", link.reference_id)
      .maybeSingle(),
  );
  if (!row || row.reference !== link.id || row.amount !== pay.amount)
    return response({}, 409);
  // Independently verify BOTH the payment and its membership in this exact link.
  // A same-amount captured payment from another link must never fund this wallet.
  const auth = billingAuth();
  const lookup = await fetch(
    "https://api.razorpay.com/v1/payment_links/" + encodeURIComponent(link.id),
    { headers: { Authorization: auth }, redirect: "error", signal: AbortSignal.timeout(12000) },
  );
  const verifiedLink = await lookup.json();
  if (!lookup.ok || verifiedLink.id !== row.reference ||
      verifiedLink.reference_id !== row.id || verifiedLink.currency !== "INR" ||
      verifiedLink.status !== "paid" || verifiedLink.amount !== row.amount ||
      verifiedLink.amount_paid !== row.amount ||
      !Array.isArray(verifiedLink.payments) ||
      !verifiedLink.payments.some((p: any) => p.payment_id === pay.id &&
        p.status === "captured" && p.amount === row.amount))
    return response({}, 409);
  const r = await fetch(
    "https://api.razorpay.com/v1/payments/" + encodeURIComponent(pay.id),
    { headers: { Authorization: auth }, redirect: "error", signal: AbortSignal.timeout(12000) },
  );
  const actual = await r.json();
  if (
    !r.ok ||
    actual.id !== pay.id ||
    actual.currency !== "INR" ||
    actual.status !== "captured" ||
    actual.captured !== true ||
    actual.amount !== row.amount ||
    actual.amount_refunded !== 0
  )
    return response({}, 409);
  get(
    await db.rpc("wa_credit", {
      i: row.id,
      ref: link.id,
      pay: pay.id,
      evt: event,
      paise: row.amount,
    }),
  );
  return response({ ok: true });
}
async function billingAction(b: any, owner: string, user: any) {
  const admin = env("WA_BILLING_ADMIN_IDS")
    .split(",")
    .map((s) => s.trim())
    .includes(user.id);
  if (b.action === "billing_admin_rates") {
    if (!admin) return response({}, 403);
    if (
      !["marketing", "utility", "ai"].includes(b.kind) ||
      !Number.isFinite(b.base) ||
      b.base <= 0 ||
      b.base > 100000 ||
      !Number.isInteger(b.markup) ||
      b.markup < 0 ||
      b.markup > 100000
    )
      return response({}, 400);
    get(
      await db
        .from("wa_rates")
        .update({
          base_paise: b.base,
          markup_bps: b.markup,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("kind", b.kind),
    );
    return response({ ok: true });
  }
  if (user.id !== owner) return response({}, 403);
  if (b.action === "billing_snapshot") {
    const data = get(await db.rpc("wa_billing", { o: owner }));
    return response({ ...data, admin, auto_available: false });
  }
  if (!(await access(owner, "link")))
    return response({ action: "upgrade" }, 409);
  get(
    await db
      .from("whatsapp_wallets")
      .upsert(
        { owner_id: owner },
        { onConflict: "owner_id", ignoreDuplicates: true },
      ),
  );
  if (b.action === "billing_preferences") {
    if (
      !Number.isSafeInteger(b.threshold) ||
      b.threshold < 0 ||
      b.threshold > 10000000 ||
      !Number.isSafeInteger(b.amount) ||
      b.amount < 0 ||
      b.amount > 10000000
    )
      return response({}, 400);
    if (b.auto)
      return response(
        {
          error: "Auto-top-up needs a verified Razorpay recurring mandate",
          action: "mandate_required",
        },
        409,
      );
    get(
      await db
        .from("whatsapp_wallets")
        .update({ threshold: b.threshold, amount: b.amount, auto_topup: false })
        .eq("owner_id", owner),
    );
    return response({ ok: true });
  }
  if (b.action === "billing_topup") {
    const auth = billingAuth();
    if (
      !Number.isSafeInteger(b.amount) ||
      b.amount < 100 ||
      b.amount > 10000000 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.request)
    )
      return response({}, 400);
    const old = get(
      await db.from("wa_topups").select("*").eq("id", b.request).eq("owner_id", owner).maybeSingle(),
    );
    if (old) {
      if (old.amount === b.amount && old.status === "pending" &&
          /^https:\/\/rzp\.io\//.test(old.checkout_url || ""))
        return response({ url: old.checkout_url });
      return response({ error: "Existing top-up request. Check payment history." }, 409);
    }
    const row = get(
      await db
        .from("wa_topups")
        .insert({ id: b.request, owner_id: owner, amount: b.amount })
        .select()
        .single(),
    );
    const link = await post(
      "https://api.razorpay.com/v1/payment_links",
      {
        amount: row.amount,
        currency: "INR",
        reference_id: row.id,
        description: "NEXORA WhatsApp credit",
        accept_partial: false,
        notify: { sms: false, email: false },
      },
      auth,
    );
    if (
      !link.id ||
      link.reference_id !== row.id ||
      link.amount !== row.amount ||
      !/^https:\/\/rzp\.io\//.test(link.short_url)
    )
      throw Error("Link mismatch");
    get(
      await db
        .from("wa_topups")
        .update({ reference: link.id, checkout_url: link.short_url, status: "pending" })
        .eq("id", row.id),
    );
    return response({ url: link.short_url });
  }
  return response({}, 400);
}
async function dispatch(j: any) {
  const owner = j.owner_id;
  const [s, c, t] = await Promise.all([
    one("wa_settings", owner),
    one("wa_contacts", owner, { phone: j.phone }),
    one("wa_templates", owner, { code: j.template }),
  ]);
  if (
    !s?.flags[j.module] ||
    !c?.consent_at ||
    c.stopped ||
    !c.consent_source ||
    Date.parse(c.consent_at) > Date.now() ||
    !t?.approved ||
    t.provider !== s.provider ||
    (!["campaign"].includes(j.event) &&
      (!s.rules[j.event] || t.purpose !== j.event)) ||
    Date.now() - Date.parse(j.run_at) > 3600000
  )
    return {
      state: "blocked",
      detail: "Check consent, template, timing and settings",
    };
  if (j.event === "summary") {
    const preference = await resolveOwnerBookingAlerts(preferenceStore, owner);
    if (!preference.enabled || s.rules.staffPhone !== j.phone)
      return { state: "blocked", detail: suppressedReason("booking") };
  }
  if (j.booking) {
    const b = get(
      await db
        .from("studioflow_bookings")
        .select("status,payload")
        .eq("owner_id", owner)
        .eq("id", j.booking)
        .maybeSingle(),
    );
    if (
      !b ||
      b.status !==
        (["confirmed", "reminder"].includes(j.event)
          ? "confirmed"
          : "completed") ||
      "91" + String(b.payload.clientPhone).replace(/\D/g, "").slice(-10) !==
        j.phone
    )
      return { state: "cancelled" };
  }
  const conversation = await one("salon_whatsapp_conversations", owner, {
    customer_wa_id: j.phone,
  });
  if (conversation?.flow_state?.optOut) return { state: "blocked" };
  let cloudConnection: any;
  if (s.provider === "aisensy") {
    if (!provider(owner).aisensy)
      return { state: "blocked", detail: "Missing API campaign key" };
  } else {
    const c = provider(owner);
    if (!c.token || !/^\d+$/.test(c.numberId))
      return { state: "blocked", detail: "Cloud sender is not configured" };
    cloudConnection = await one("salon_whatsapp_connections", owner, {
      phone_number_id: c.numberId,
      connection_status: "connected",
    });
    if (!cloudConnection?.webhook_subscribed)
      return { state: "blocked", detail: "Cloud sender is not connected" };
  }
  const quota = await reserve(owner, "job:" + j.id, j.event);
  if (!quota?.ok) return { state: "blocked", detail: JSON.stringify(quota) };
  let result;
  if (s.provider === "aisensy") {
    const apiKey = provider(owner).aisensy;
    if (!apiKey)
      return { state: "blocked", detail: "Missing API campaign key" };
    result = await post("https://backend.aisensy.com/campaign/t1/api/v2", {
      apiKey,
      campaignName: t.provider_name,
      destination: j.phone,
      userName: c.name,
      templateParams: j.args,
      source: "NEXORA",
    });
  } else {
    result = await cloud(owner, j.phone, {
      type: "template",
      template: {
        name: t.provider_name,
        language: { code: t.locale },
        components: j.args.length
          ? [
              {
                type: "body",
                parameters: j.args.map((text: string) => ({
                  type: "text",
                  text,
                })),
              },
            ]
          : [],
      },
    }, cloudConnection);
  }
  const externalId = result.messages?.[0]?.id ||
      result.submitted_message_id || result.messageId;
  if (typeof externalId !== "string" || !externalId)
    return { state: "check", detail: "Provider response missing message ID; reconcile before retrying" };
  return { state: "accepted", external_id: externalId };
}
async function run() {
  const jobs = get(await db.rpc("wa_claim"));
  for (let i = 0; i < jobs.length; i += 5)
    await Promise.all(
      jobs.slice(i, i + 5).map(async (j: any) => {
        const outcome = await dispatch(j).catch((error) => ({
          // A provider 4xx is a confirmed rejection: the SQL job trigger
          // releases any overage debit exactly once. Uncertain outcomes stay
          // reserved for reconciliation to avoid a duplicate free send.
          state: error instanceof ProviderRejectedError ? "failed" : "check",
          detail: error instanceof ProviderRejectedError
            ? "Provider rejected the request; usage was released."
            : "Check provider history before retrying",
        }));
        get(
          await db
            .from("wa_jobs")
            .update(outcome)
            .eq("id", j.id)
            .eq("state", "sending"),
        );
      }),
    );
  return response({ processed: jobs.length });
}
async function receipt(raw: string, req: Request) {
  if (
    !(await signed(
      raw,
      req.headers.get("x-razorpay-signature") || "",
      env("WA_ORDER_WEBHOOK_SECRET"),
    ))
  )
    return response({}, 401);
  const { event, payload } = JSON.parse(raw);
  const link = payload?.payment_link?.entity,
    payment = payload?.payment?.entity;
  if (
    ![
      "payment_link.paid",
      "payment.failed",
      "payment_link.expired",
      "payment_link.cancelled",
    ].includes(event)
  )
    return response({ ignored: true });
  const ref = link?.reference_id || payment?.notes?.wa_order;
  if (!ref) return response({ ignored: true });
  const row = get(
    await db.from("wa_orders").select("*").eq("id", ref).maybeSingle(),
  );
  if (
    !row ||
    !row.link_id ||
    (link &&
      (link.id !== row.link_id ||
        link.currency !== "INR" ||
        link.amount !== row.amount_paise))
  )
    return response({ ignored: true });
  const paid = event === "payment_link.paid";
  if (
    paid &&
    (!link ||
      link.status !== "paid" ||
      link.amount_paid !== row.amount_paise ||
      payment?.status !== "captured" ||
      !payment.id ||
      payment.amount !== row.amount_paise ||
      payment.currency !== "INR")
  )
    return response({}, 409);
  if (
    event === "payment.failed" &&
    (payment?.status !== "failed" ||
      payment.currency !== "INR" ||
      payment.amount !== row.amount_paise)
  )
    return response({}, 409);
  get(
    await db
      .from("wa_orders")
      .update({
        state: paid ? "paid" : "failed",
        payment_id: paid ? payment.id : null,
      })
      .eq("id", row.id)
      .neq("state", "paid"),
  );
  return response({ ok: true });
}
async function reply(owner: string, phone: string, message: string) {
  return post(
    url + "/functions/v1/nexora-whatsapp-webhook",
    { action: "ownerReply", ownerId: owner, customerWaId: phone, message },
    "Bearer " + key,
  );
}
async function handler(req: Request) {
  if (req.method === "OPTIONS") return response({});
  if (req.method !== "POST") return response({}, 405);
  try {
    const raw = await req.text();
    if (raw.length > 65536) return response({}, 413);
    const route = new URL(req.url).pathname.split("/").pop();
    if (route === "billing-webhook") return await billingWebhook(raw, req);
    if (route === "orders") return await receipt(raw, req);
    if (route === "worker") {
      const secret = env("WA_HUB_WORKER");
      if (
        secret.length < 32 ||
        req.headers.get("authorization") !== "Bearer " + secret
      )
        return response({}, 401);
      return await run();
    }
    const b = JSON.parse(raw),
      owner = b.owner;
    // Normalised delivery receipts from a trusted AiSensy adapter only, never raw unsigned callbacks.
    if (route === "aisensy") {
      if (
        !(await signed(
          raw,
          req.headers.get("x-hub-signature") || "",
          provider(owner).callback,
        )) ||
        !Number.isFinite(b.timestamp) ||
        Math.abs(Date.now() - b.timestamp) > 300000
      )
        return response({}, 401);
      if (!b.id || !["delivered", "read", "failed"].includes(b.status))
        return response({}, 400);
      // Record early receipts even before the worker attaches the provider ID.
      get(await db.rpc("wa_receipt", { o: owner, k: null, external: b.id, stage: b.status }));
      get(
        await db
          .from("wa_jobs")
          .update({ state: b.status })
          .eq("owner_id", owner)
          .eq("external_id", b.id)
          .in(
            "state",
            b.status === "read" ? ["accepted", "delivered"] : ["accepted"],
          ),
      );
      return response({ ok: true });
    }
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
    if (!token) return response({}, 401);
    const user = (await db.auth.getUser(token)).data.user;
    if (!user || user.is_anonymous || typeof owner !== "string")
      return response({}, 403);
    if (typeof b.action === "string" && b.action.startsWith("billing_"))
      return await billingAction(b, owner, user);
    const s = await one("wa_settings", owner);
    if (!s) return response({}, 403);
    const phone = String(b.phone || "");
    if (
      b.action === "reply" &&
      s.flags.inbox &&
      (await access(owner, "inbox"))
    ) {
      if (
        user.id !== owner &&
        !get(
          await db.rpc("wa_staff_access", {
            o: owner,
            a: user.id,
            p: phone,
            writing: true,
          }),
        )
      )
        return response({}, 403);
      if (
        !/^\d{8,15}$/.test(phone) ||
        !b.message?.trim() ||
        !(await one("wa_threads", owner, { phone }))
      )
        return response({}, 400);
      get(
        await db
          .from("wa_threads")
          .update({ human: true })
          .match({ owner_id: owner, phone }),
      );
      await reply(owner, phone, b.message.trim().slice(0, 3000));
      return response({ ok: true });
    }
    if (user.id !== owner) return response({}, 403);
    if (b.action === "ad" && s.flags.ads && (await access(owner, "ads"))) {
      const { adToken, account, page, imageHash } = provider(owner);
      if (
        !adToken ||
        !/^\d+$/.test(account) ||
        !/^\d+$/.test(page) ||
        !imageHash
      )
        return response({ error: "Connect a Meta ad account first" }, 409);
      const ad = await one("wa_ads", owner, { id: b.id });
      if (
        !ad ||
        ad.meta_id ||
        !Number.isFinite(b.lat) ||
        !Number.isFinite(b.lng) ||
        Math.abs(b.lat) > 90 ||
        Math.abs(b.lng) > 180 ||
        !(ad.radius_km > 0) ||
        !(ad.daily_inr > 0)
      )
        return response({}, 400);
      const claim = get(
        await db
          .from("wa_ads")
          .update({ meta_id: "preparing" })
          .match({ owner_id: owner, id: b.id })
          .is("meta_id", null)
          .select()
          .maybeSingle(),
      );
      if (!claim) return response({}, 409);
      const meta = async (path: string, fields: object) => {
        const result = await post(
          "https://graph.facebook.com/" +
            (env("META_GRAPH_API_VERSION") || "v27.0") +
            "/act_" +
            account +
            "/" +
            path,
          fields,
          "Bearer " + adToken,
        );
        if (!result.id) throw Error("No Meta reference");
        return result.id;
      };
      const name = "Salon • " + ad.locality + " • " + ad.id.slice(0, 8);
      const campaign_id = await meta("campaigns", {
        name,
        objective: "OUTCOME_ENGAGEMENT",
        special_ad_categories: [],
        is_adset_budget_sharing_enabled: false,
        status: "PAUSED",
      });
      const adset_id = await meta("adsets", {
        name,
        campaign_id,
        status: "PAUSED",
        daily_budget: ad.daily_inr * 100,
        billing_event: "IMPRESSIONS",
        optimization_goal: "CONVERSATIONS",
        bid_strategy: "LOWEST_COST_WITHOUT_CAP",
        destination_type: "WHATSAPP",
        promoted_object: { page_id: page },
        targeting: {
          geo_locations: {
            custom_locations: [
              {
                latitude: b.lat,
                longitude: b.lng,
                radius: ad.radius_km,
                distance_unit: "kilometer",
              },
            ],
          },
        },
      });
      const creative_id = await meta("adcreatives", {
        name,
        object_story_spec: {
          page_id: page,
          link_data: {
            image_hash: imageHash,
            message: ad.copy,
            link: "https://api.whatsapp.com/send",
            call_to_action: {
              type: "WHATSAPP_MESSAGE",
              value: { app_destination: "WHATSAPP" },
            },
          },
        },
      });
      const meta_id = await meta("ads", {
        name,
        adset_id,
        creative: { creative_id },
        status: "PAUSED",
      });
      get(
        await db
          .from("wa_ads")
          .update({ meta_id })
          .match({ id: b.id, owner_id: owner }),
      );
      return response({ ok: true });
    }
    if (
      b.action === "order" &&
      s.flags.checkout &&
      s.flags.razorpay &&
      (await access(owner, "link")) &&
      (!b.native || (await access(owner, "checkout")))
    ) {
      const { razorId, razorSecret, paymentConfiguration, merchant } =
        provider(owner);
      if (
        b.native &&
        (!paymentConfiguration ||
          !merchant?.importer_address ||
          !merchant?.country_of_origin ||
          !merchant?.importer_name)
      )
        return response({ error: "Native checkout unavailable" }, 409);
      if (!razorId || !razorSecret || !env("WA_ORDER_WEBHOOK_SECRET"))
        return response(
          { error: "Configure payment keys and webhook first" },
          409,
        );
      const chat = await one("salon_whatsapp_conversations", owner, {
        customer_wa_id: phone,
      });
      if (
        !/^91[6-9]\d{9}$/.test(phone) ||
        !chat ||
        chat.flow_state?.optOut ||
        !(Date.parse(chat.last_inbound_at) > Date.now() - 86400000)
      )
        return response(
          { error: "Choose a customer who messaged within 24 hours" },
          409,
        );
      if (!Number.isSafeInteger(b.amount) || !b.description?.trim())
        return response({}, 400);
      const row = get(
        await db
          .from("wa_orders")
          .insert({
            owner_id: owner,
            phone,
            description: b.description.trim().slice(0, 120),
            kind: b.kind,
            amount_paise: b.amount,
          })
          .select()
          .single(),
      );
      if (b.native) {
        const amount = { value: b.amount, offset: 100 };
        const reference_id = row.id.replaceAll("-", "");
        const item = {
          name: row.description.slice(0, 60),
          amount,
          quantity: 1,
          country_of_origin: merchant.country_of_origin,
          importer_name: merchant.importer_name,
          importer_address: merchant.importer_address,
        };
        get(
          await db
            .from("wa_orders")
            .update({ link_id: "wa_" + reference_id, state: "pending" })
            .eq("id", row.id),
        );
        await cloud(owner, phone, {
          type: "interactive",
          interactive: {
            type: "order_details",
            body: { text: row.description },
            action: {
              name: "review_and_pay",
              parameters: {
                reference_id,
                type:
                  row.kind === "Product" ? "physical-goods" : "digital-goods",
                currency: "INR",
                payment_settings: [
                  {
                    type: "payment_gateway",
                    payment_gateway: {
                      type: "razorpay",
                      configuration_name: paymentConfiguration,
                    },
                  },
                ],
                total_amount: amount,
                order: {
                  status: "pending",
                  items: [item],
                  subtotal: amount,
                  tax: { value: 0, offset: 100 },
                },
              },
            },
          },
        });
        return response({ ok: true });
      }
      const link = await post(
        "https://api.razorpay.com/v1/payment_links",
        {
          amount: b.amount,
          currency: "INR",
          description: row.description,
          reference_id: row.id,
          notes: { wa_order: row.id },
          notify: { sms: false, email: false },
          accept_partial: false,
        },
        "Basic " + btoa(razorId + ":" + razorSecret),
      );
      if (
        !link.id ||
        link.reference_id !== row.id ||
        link.amount !== b.amount ||
        !/^https:\/\/rzp\.io\//.test(link.short_url)
      )
        throw Error("Link mismatch");
      get(
        await db
          .from("wa_orders")
          .update({ link_id: link.id, url: link.short_url, state: "pending" })
          .eq("id", row.id),
      );
      await reply(
        owner,
        phone,
        row.description +
          " • ₹" +
          (b.amount / 100).toFixed(2) +
          " — Pay securely: " +
          link.short_url,
      );
      return response({ ok: true });
    }
    return response({}, 400);
  } catch {
    return response(
      {
        error:
          "Check your connection, permissions and transaction history before retrying.",
      },
      409,
    );
  }
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (!isAllowedBrowserOrigin(origin)) return response({}, 403);
  const result = await handler(req);
  for (const [name, value] of Object.entries(
    browserCorsHeaders(
      origin,
      "authorization,apikey,content-type,x-client-info",
    ),
  ))
    result.headers.set(name, value);
  return result;
});
