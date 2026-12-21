import { createClient } from "npm:@supabase/supabase-js@2.118.0";
const env = (key: string) => Deno.env.get(key) || "";
const url = env("SUPABASE_URL"),
  key = env("SUPABASE_SERVICE_ROLE_KEY");
const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const headers = {
  "Access-Control-Allow-Origin": "*",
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
  const body = await r.json();
  if (!r.ok || body.error || body.success === false)
    throw Error("Provider declined request");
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
async function cloud(owner: string, to: string, payload: object) {
  const c = provider(owner);
  if (!c.token || !/^\d+$/.test(c.numberId))
    throw Error("Cloud not configured");
  const connected = await one("salon_whatsapp_connections", owner, {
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
    });
  }
  return {
    state: "accepted",
    external_id: result.messages?.[0]?.id || result.messageId || null,
  };
}
async function run() {
  const jobs = get(await db.rpc("wa_claim"));
  for (let i = 0; i < jobs.length; i += 5)
    await Promise.all(
      jobs.slice(i, i + 5).map(async (j: any) => {
        const outcome = await dispatch(j).catch(() => ({
          state: "check",
          detail: "Check provider history before retrying",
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
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response({});
  if (req.method !== "POST") return response({}, 405);
  try {
    const raw = await req.text();
    if (raw.length > 65536) return response({}, 413);
    const route = new URL(req.url).pathname.split("/").pop();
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
    if (!user || typeof owner !== "string") return response({}, 403);
    const s = await one("wa_settings", owner);
    if (!s) return response({}, 403);
    const phone = String(b.phone || "");
    if (b.action === "reply" && s.flags.inbox) {
      if (
        user.id !== owner &&
        !(await one("wa_agents", owner, { agent_id: user.id }))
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
    if (b.action === "order" && s.flags.checkout && s.flags.razorpay) {
      const { razorId, razorSecret } = provider(owner);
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
});
