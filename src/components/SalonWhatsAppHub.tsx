import React, { useState, useEffect, useCallback } from "react";
import { WhatsAppBilling, type BillingSnapshot } from "./WhatsAppBilling";
import { supabase } from "../lib/supabase";
import type { ClientRecord } from "../types";
import "./salon-hub.css";

const hubTables: Record<string, string> = {
  settings: "wa_settings",
  agents: "wa_agents",
  threads: "wa_threads",
  messages: "wa_messages",
  orders: "wa_orders",
  payments: "wa_payments",
  ads: "wa_ads",
  jobs: "wa_jobs",
  campaigns: "wa_campaigns",
  templates: "wa_templates",
};
const modules = {
  broadcast: "Broadcasts",
  automation: "Booking messages",
  bot: "Chatbot",
  razorpay: "Razorpay",
  inbox: "Team inbox",
  checkout: "Collect payment",
  ads: "WhatsApp ads",
  extras: "Customer care",
};
type Tab = keyof typeof modules;
type Row = Record<string, any>;
const events = {
  confirmed: "Booking confirmation",
  reminder: "2 hours before visit",
  invoice: "Bill link after service",
  review: "Review after 1 hour",
  rebook: "Book again after 30 days",
};
const extras = {
  birthday: "Birthday coupon",
  anniversary: "Anniversary coupon",
  summary: "Daily bookings at 8 am",
  balance: "Reply to POINTS",
};
const phoneOf = (p: string) => {
  const n = String(p || "").replace(/[\s()+-]/g, "");
  if (!/^(91)?[6-9]\d{9}$/.test(n))
    throw Error("Enter valid Indian mobile numbers");
  return "91" + n.slice(-10);
};
const when = (d: string) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
const money = (p: number) => "₹" + (p / 100).toLocaleString("en-IN");
function csv(raw: string) {
  const rows = raw
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  const split = (line: string) => {
    if (
      !/^(?:"(?:[^"]|"")*"|[^",]*)(?:,(?:"(?:[^"]|"")*"|[^",]*))*$/.test(line)
    )
      throw Error("Invalid CSV. Use one customer per line.");
    return line
      .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
      .map((c) => c.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
  };
  const keys = split(rows.shift() || "").map((k) => k.toLowerCase());
  if (!keys.includes("phone") || !keys.includes("name"))
    throw Error("CSV needs name and phone columns");
  return rows.map((line) => {
    const values = split(line);
    if (values.length !== keys.length)
      throw Error("Check the number of CSV columns");
    return Object.fromEntries(keys.map((k, i) => [k, values[i]]));
  });
}
const defaults = [
  { keyword: "LOCATION", reply: "" },
  { keyword: "FAQ", reply: "" },
];
export function SalonWhatsAppHub({
  owner,
  clients = [],
  desk = false,
  refresh,
}: {
  owner: string;
  clients?: ClientRecord[];
  desk?: boolean;
  refresh?: () => unknown;
}) {
  const [tab, select] = useState<Tab>(desk ? "inbox" : "broadcast"),
    [data, set] = useState<Row>({}),
    [form, change] = useState<Row>({}),
    [info, say] = useState(""),
    [busy, lock] = useState(false),
    [ready, mark] = useState(false);
  const flags = data.settings?.[0]?.flags || {},
    rules = data.settings?.[0]?.rules || {},
    provider = data.settings?.[0]?.provider || "cloud";
  const [billing, setBilling] = useState<BillingSnapshot>();
  const featureByTab: Record<Tab, string> = {
    broadcast: "campaign",
    automation: "confirmed",
    bot: "ai",
    razorpay: "link",
    inbox: "inbox",
    checkout: "link",
    ads: "ads",
    extras: "birthday",
  };
  const entitled = desk || !!billing?.features.includes(featureByTab[tab]);
  const on =
      entitled &&
      (desk || (tab === "bot" ? flags.bot !== false : !!flags[tab])),
  const on = desk || (tab === "bot" ? flags.bot !== false : !!flags[tab]),
    flows = form.flows || rules.flows || defaults;
  const update = (v: Row) => change((prev) => ({ ...prev, ...v }));
  const load = useCallback(async () => {
    const names = desk
      ? ["threads", "messages"]
      : [
          "settings",
          "templates",
          "campaigns",
          "jobs",
          "threads",
          "messages",
          "payments",
          "orders",
          "ads",
          "agents",
        ];
    const result = await Promise.all(
      names.map(async (n) => {
        let q = supabase.from(hubTables[n]).select("*").eq("owner_id", owner);
        const sort: Row = {
          threads: "touched",
          messages: "created_at",
          orders: "created_at",
          payments: "updated_at",
          jobs: "run_at",
          campaigns: "run_at",
        };
        if (sort[n]) q = q.order(sort[n], { ascending: false });
        if (n === "messages") {
          if (!form.phone) return [n, []];
          q = q.eq("phone", form.phone);
        }
        const { data, error } = await q.limit(150);
        if (error) throw Error("Hub unavailable. Check migration and access.");
        return [n, data || []];
      }),
    );
    const loaded = Object.fromEntries(result);
    if (!desk) {
      const grants = await supabase
        .from("wa_agents")
        .select("owner_id")
        .eq("agent_id", owner)
        .limit(30);
      loaded.grants = grants.data || [];
    }
    set(loaded);
    mark(true);
  }, [owner, desk, form.phone]);
  useEffect(() => {
    const sync = () => load().catch((e) => say(e.message));
    void sync();
    const channel = supabase.channel(
      "salon-hub-" + owner + "-" + (desk ? "desk" : "owner"),
    );
    for (const table of desk
      ? ["wa_messages", "wa_threads"]
      : ["wa_messages", "wa_threads", "wa_payments", "wa_orders", "wa_jobs"])
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: "owner_id=eq." + owner },
        () => {
          void sync();
          if (table === "wa_payments") void refresh?.();
        },
      );
    channel.subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load, owner, desk]);
  async function run(fn: () => Promise<any>, done = "Saved") {
    if (busy) return;
    lock(true);
    say("Working…");
    try {
      const r = await fn();
      if (r?.error) throw Error(r.error.message);
      await load();
      say(done);
    } catch (e) {
      say(e instanceof Error ? e.message : "Please try again");
    } finally {
      lock(false);
    }
  }
  const config = (x: Row) =>
    run(
      async () =>
        await supabase.from("wa_settings").upsert({ owner_id: owner, ...x }),
    );
  const field = (key: string, title: string, type = "text", initial = "") => (
    <label key={key}>
      {title}
      <input
        type={type}
        value={form[key] ?? initial}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </label>
  );
  const pick = (key: string, title: string, list: string[], init = list[0]) => (
    <label>
      {title}
      <select
        value={form[key] ?? init}
        onChange={(e) => update({ [key]: e.target.value })}
      >
        {list.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  const invoke = (action: string, params: Row) =>
    run(
      async () => {
        const r = await supabase.functions.invoke("salon-wa-hub", {
          body: { owner, action, ...params },
        });
        if (r.error)
          throw Error(
            "Action unavailable. Check provider setup, consent and chat window before retrying.",
          );
        update({ message: "", description: "", amount: "" });
        return r;
      },
      action === "reply"
        ? "Reply sent"
        : action === "ad"
          ? "Paused ad created. Review in Meta before publishing."
          : "Payment request sent",
    );
  const templates = (data.templates || []).filter((t: Row) =>
    ["festival", "combo", "weekday"].includes(t.purpose),
  );
  const options = templates.filter(
    (t: Row) => t.approved && t.provider === provider,
  );
  const saveRules = (keys: string[]) =>
    config({
      rules: {
        ...rules,
        ...Object.fromEntries(
          keys.filter((k) => form[k] !== undefined).map((k) => [k, form[k]]),
        ),
      },
    });
  const switches = (entries: Row) => (
    <>
      {Object.entries(entries).map(([key, title]) => (
        <label key={key} className="wh-line">
          <input
            type="checkbox"
            checked={form[key] ?? rules[key] ?? false}
            disabled={!billing?.features.includes(key)}
            onChange={(e) => update({ [key]: e.target.checked })}
          />
          {title}
        </label>
      ))}
    </>
  );
  const upload = (file?: File) =>
    run(async () => {
      if (!form.consent || !form.source?.trim())
        throw Error("Confirm permission and enter the consent source first");
      if (file && file.size > 500000) throw Error("Use a CSV below 500 KB");
      const rows: Row[] = file
        ? csv(await file.text())
        : clients.map((c) => ({
            name: c.name,
            phone: c.phone,
            last_visit: c.lastVisit,
            points: c.points,
            vip: ["gold", "platinum"].includes(c.loyaltyTier),
          }));
      if (!rows.length || rows.length > 500)
        throw Error("Choose between 1 and 500 customers per import");
      const unique = new Map(
        rows.map((c) => {
          const phone = phoneOf(c.phone);
          return [
            phone,
            {
              owner_id: owner,
              phone,
              name: c.name || phone,
              gender: c.gender || "",
              vip: ["true", "yes", "1"].includes(String(c.vip).toLowerCase()),
              last_visit: c.last_visit?.slice(0, 10) || null,
              birthday: c.birthday || null,
              anniversary: c.anniversary || null,
              points: Number(c.points || 0),
              consent_at: new Date().toISOString(),
              consent_source: form.source.trim(),
            },
          ];
        }),
      );
      return await supabase
        .from("wa_contacts")
        .upsert([...unique.values()], { onConflict: "owner_id,phone" });
    }, "Contacts saved. Stopped numbers stay blocked.");
  const thread = (data.threads || []).find((t: Row) => t.phone === form.phone);
  const assign = (x: Row) =>
    run(
      async () =>
        await supabase
          .from("wa_threads")
          .update(x)
          .match({ owner_id: owner, phone: form.phone }),
    );
  const ruleKeys = tab === "extras" ? extras : events;
  const adCopy = [
    "Bridal consultation • Chat for dates",
    "Haircut and spa • Ask for prices",
    "Weekday offer • Book on WhatsApp",
  ];
  const ad = {
    copy: form.copy || adCopy[0],
    locality: form.locality || "",
    radius_km: Number(form.radius || 3),
    daily_inr: Number(form.budget || 500),
    branch_id: billing?.features.includes("branches")
      ? form.adBranch || null
      : null,
  };
  if (desk && ready && !data.threads?.length)
    return <p>No active salon conversations.</p>;
  return (
    <section className="wh-hub" aria-label="WhatsApp marketing hub">
      <header>
        <div>
          <small>NEXORA / SALONOS</small>
          <h2>WhatsApp Hub</h2>
        </div>
        <button type="button" onClick={() => run(load, "Updated")}>
          Refresh
        </button>
      </header>
      {!desk && (data.grants || []).length > 0 && (
        <div className="wh-body">
          {data.grants.map((g: Row) => (
            <details key={g.owner_id}>
              <summary>Reception inbox · {g.owner_id.slice(0, 8)}</summary>
              <SalonWhatsAppHub desk owner={g.owner_id} />
            </details>
          ))}
        </div>
      )}
      {!desk && (
        <nav>
          {(Object.keys(modules) as Tab[]).map((id, i) => (
            <button
              type="button"
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                select(id);
                change({});
                say("");
              }}
            >
              <small>
                0{i + 1} ·{" "}
                {(id === "bot" ? flags.bot !== false : flags[id])
                  ? "ON"
                  : "OFF"}
              </small>
              {modules[id]}
            </button>
          ))}
        </nav>
      )}
      <div className="wh-body">
        {!desk && <WhatsAppBilling owner={owner} onData={setBilling} />}
        {!desk && ready && !data.settings?.length && (
          <button type="button" disabled={busy} onClick={() => config({})}>
            Prepare templates for this salon
          </button>
        )}
        <div className="wh-line">
          <h3>{modules[tab]}</h3>
          {!desk && (
            <button
              type="button"
              role="switch"
              aria-checked={on}
              disabled={!ready || busy || !entitled}
              disabled={!ready || busy}
              onClick={() => config({ flags: { ...flags, [tab]: !on } })}
            >
              {on ? "● On" : "○ Off"}
            </button>
          )}
        </div>
        <p role="status">
          {info ||
            (!ready
              ? "Loading…"
              : !on
                ? "Turn on to configure this feature. Provider access is required for live actions."
                : "")}
        </p>
        {!entitled && (
          <p>Upgrade or renew your WhatsApp plan to enable this feature.</p>
        )}
        <fieldset disabled={!on || busy || !ready}>
          {tab === "broadcast" && (
            <>
              <h4>1. Add customers</h4>
              <p>
                CSV columns: name, phone, gender, vip, last_visit, birthday,
                anniversary, points. Use YYYY-MM-DD. Maximum 500 contacts.
              </p>
              {field("source", "How did these customers give permission?")}
              <label className="wh-line">
                <input
                  type="checkbox"
                  checked={!!form.consent}
                  onChange={(e) => update({ consent: e.target.checked })}
                />
                Everyone in this import agreed to WhatsApp offers and updates.
              </label>
              <div className="wh-grid">
                <label>
                  Upload CSV
                  <input
                    type="file"
                    accept=".csv"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void upload(f);
                      e.target.value = "";
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={!form.consent || !form.source}
                  onClick={() => upload()}
                >
                  Import all {clients.length} salon clients
                </button>
              </div>
              <h4>2. Plan your broadcast</h4>
              <label>
                Delivery service
                <select
                  value={provider}
                  onChange={(e) => config({ provider: e.target.value })}
                >
                  <option value="cloud">WhatsApp Cloud</option>
                  <option value="aisensy">AiSensy</option>
                </select>
              </label>
              <div className="wh-grid">
                {pick("segment", "Audience · Inactive means 30+ days", [
                  "All",
                  "VIP",
                  "Inactive",
                  "Female",
                  "Male",
                ])}
                {field("time", "Send at (India time)", "datetime-local")}
              </div>
              <label>
                Approved message
                <select
                  value={form.template || ""}
                  onChange={(e) => update({ template: e.target.value })}
                >
                  <option value="">Choose a template</option>
                  {options.map((t: Row) => (
                    <option key={t.code} value={t.code}>
                      {t.body}
                    </option>
                  ))}
                </select>
              </label>
              {!options.length && (
                <p>No approved offers for this provider yet.</p>
              )}
              <button
                type="button"
                disabled={
                  !form.template ||
                  !form.time ||
                  !options.some((t: Row) => t.code === form.template)
                }
                onClick={() =>
                  run(async () => {
                    const at = new Date(form.time + ":00+05:30");
                    if (at.getTime() <= Date.now())
                      throw Error("Choose a future time");
                    const r = await supabase.from("wa_campaigns").insert({
                      owner_id: owner,
                      template: form.template,
                      segment: form.segment || "All",
                      run_at: at.toISOString(),
                    });
                    if (!r.error) update({ time: "" });
                    return r;
                  }, "Broadcast scheduled")
                }
              >
                Schedule broadcast
              </button>
              {(data.campaigns || []).slice(0, 5).map((c: Row) => (
                <p key={c.id}>
                  {c.template} · {c.segment} · {when(c.run_at)}
                </p>
              ))}
            </>
          )}
          {["automation", "extras"].includes(tab) && (
            <>
              {switches(ruleKeys)}
              {pick(
                "language",
                "Message language for both sections",
                ["en", "hi"],
                rules.language || "en",
              )}
              {tab === "automation" ? (
                <>
                  {field(
                    "reviewUrl",
                    "Google review link",
                    "url",
                    rules.reviewUrl,
                  )}
                  <p>
                    Bill sharing needs an HTTPS invoice link on the completed
                    booking.
                  </p>
                </>
              ) : (
                <>
                  {field("coupon", "Coupon code", "text", rules.coupon)}
                  {field(
                    "staffPhone",
                    "Opted-in staff number with 91",
                    "tel",
                    rules.staffPhone,
                  )}
                  <p>
                    Points use the last client import. Wishes run at 9 am IST.
                  </p>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  saveRules([
                    ...Object.keys(ruleKeys),
                    "language",
                    "reviewUrl",
                    "coupon",
                    "staffPhone",
                  ])
                }
              >
                Save schedule
              </button>
            </>
          )}
          {tab === "bot" && (
            <>
              <p>
                24/7 keyword replies. BOOK and AVAILABILITY open booking slots.
                PRICES shows services. HELP, CANCEL and RESCHEDULE go to your
                team when the inbox is on.
              </p>
              {flows.map((r: Row, i: number) => (
                <div key={i} className="wh-grid">
                  {["keyword", "reply"].map((k) => (
                    <label key={k}>
                      {k === "keyword" ? "Customer says" : "Bot replies"}
                      <input
                        value={r[k]}
                        onChange={(e) =>
                          update({
                            flows: flows.map((x: Row, n: number) =>
                              i === n ? { ...x, [k]: e.target.value } : x,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      update({
                        flows: flows.filter((_: Row, n: number) => n !== i),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="wh-line">
                <button
                  type="button"
                  onClick={() =>
                    update({ flows: [...flows, { keyword: "", reply: "" }] })
                  }
                >
                  Add reply
                </button>
                <button
                  type="button"
                  onClick={() => config({ rules: { ...rules, flows } })}
                >
                  Save flow
                </button>
              </div>
            </>
          )}
          {tab === "razorpay" && (
            <>
              <p>
                WhatsApp booking advances use your existing payment link and
                verified booking workflow. This switch controls payment tracking
                in the hub.
              </p>
              {!(data.payments || []).length && (
                <p>No new booking payments yet.</p>
              )}
              {(data.payments || []).map((p: Row) => (
                <p key={p.booking}>
                  {p.booking} · {money(p.amount_paise)} · {p.status}
                </p>
              ))}
            </>
          )}
          {tab === "inbox" && (
            <>
              {!desk && (
                <details>
                  <summary>Reception access</summary>
                  {field("agent", "Staff Supabase user ID")}
                  {billing?.features.includes("permissions") && (
                    <>
                      <label>
                        Branch access
                        <select
                          value={form.agentBranch || ""}
                          onChange={(e) =>
                            update({ agentBranch: e.target.value })
                          }
                        >
                          <option value="">All branches</option>
                          {billing.branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="wh-line">
                        <input
                          type="checkbox"
                          checked={form.agentReply !== false}
                          onChange={(e) =>
                            update({ agentReply: e.target.checked })
                          }
                        />
                        Can reply and add notes
                      </label>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      run(
                        async () =>
                          await supabase
                            .from("wa_agents")
                            .insert({
                              owner_id: owner,
                              agent_id: form.agent,
                              branch_id: billing?.features.includes(
                                "permissions",
                              )
                                ? form.agentBranch || null
                                : null,
                              may_reply: billing?.features.includes(
                                "permissions",
                              )
                                ? form.agentReply !== false
                                : true,
                            }),
                            .insert({ owner_id: owner, agent_id: form.agent }),
                      )
                    }
                  >
                    Grant inbox access
                  </button>
                  {(data.agents || []).map((a: Row) => (
                    <p key={a.agent_id}>
                      {a.agent_id}{" "}
                      <button
                        type="button"
                        onClick={() =>
                          run(
                            async () =>
                              await supabase.from("wa_agents").delete().match({
                                owner_id: owner,
                                agent_id: a.agent_id,
                              }),
                          )
                        }
                      >
                        Revoke
                      </button>
                    </p>
                  ))}
                </details>
              )}
              <label>
                Recent chats
                <select
                  value={form.phone || ""}
                  onChange={(e) =>
                    update({ phone: e.target.value, message: "" })
                  }
                >
                  <option value="">Choose a conversation</option>
                  {(data.threads || []).map((t: Row) => (
                    <option key={t.phone} value={t.phone}>
                      {t.phone} · {t.human ? "Team" : "Bot"}{" "}
                      {t.ad_id ? "· Ad " + t.ad_id : ""}
                    </option>
                  ))}
                </select>
              </label>
              {thread && (
                <>
                  <div className="wh-line">
                    <button
                      type="button"
                      onClick={() =>
                        assign({ human: !thread.human, assigned: null })
                      }
                    >
                      {thread.human ? "Return to bot" : "Take over"}
                    </button>
                    {!desk && (
                      <label>
                        Assign to
                        <select
                          value={thread.assigned || ""}
                          onChange={(e) =>
                            assign({
                              assigned: e.target.value || null,
                              human: true,
                            })
                          }
                        >
                          <option value="">Salon team</option>
                          {(data.agents || []).map((a: Row) => (
                            <option key={a.agent_id}>{a.agent_id}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                  <div className="wh-log">
                    {[...(data.messages || [])]
                      .reverse()
                      .filter((m) => m.phone === form.phone)
                      .map((m) => (
                        <article key={m.id} data-note={m.kind === "note"}>
                          <small>
                            {m.kind === "note" ? "Private note" : m.kind} ·{" "}
                            {when(m.created_at)}
                          </small>
                          <div>{m.body}</div>
                        </article>
                      ))}
                  </div>
                  {field("message", "Message or private note")}
                  <div className="wh-line">
                    <button
                      type="button"
                      disabled={!form.message?.trim()}
                      onClick={() =>
                        invoke("reply", {
                          phone: form.phone,
                          message: form.message,
                        })
                      }
                    >
                      Send reply
                    </button>
                    <button
                      type="button"
                      disabled={!form.message?.trim()}
                      onClick={() =>
                        run(async () => {
                          const r = await supabase.from("wa_messages").insert({
                            owner_id: owner,
                            phone: form.phone,
                            kind: "note",
                            body: form.message,
                          });
                          if (!r.error) update({ message: "" });
                          return r;
                        }, "Note saved")
                      }
                    >
                      Save private note
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          {tab === "checkout" && (
            <>
              <p>
                Send a Razorpay link in an active chat. For a new bill only.
                Native WhatsApp Pay needs separate activation.
              </p>
              {pick("kind", "Order type", ["Service", "Membership", "Product"])}
              {pick("method", "Checkout", [
                "Razorpay link",
                ...(billing?.features.includes("checkout")
                  ? ["WhatsApp Review and Pay"]
                  : []),
                "WhatsApp Review and Pay",
              ])}
              {field("customer", "Customer WhatsApp number", "tel")}
              {field("description", "Bill details")}
              {field("amount", "Full bill (₹)", "number")}
              <button
                type="button"
                disabled={
                  !flags.razorpay ||
                  !form.description ||
                  !(Number(form.amount) > 0)
                }
                onClick={() => {
                  try {
                    invoke("order", {
                      native: form.method === "WhatsApp Review and Pay",
                      phone: phoneOf(form.customer),
                      kind: form.kind || "Service",
                      description: form.description,
                      amount: Math.round(Number(form.amount) * 100),
                    });
                  } catch {
                    say("Check mobile number");
                  }
                }}
              >
                Send payment request
              </button>
              {(data.orders || []).map((o: Row) => (
                <p key={o.id}>
                  {o.description} · {money(o.amount_paise)} · {o.state}{" "}
                  {o.url && (
                    <a href={o.url} target="_blank" rel="noreferrer">
                      View link
                    </a>
                  )}
                </p>
              ))}
            </>
          )}
          {tab === "ads" && (
            <>
              {pick("copy", "Ad template", adCopy)}
              {field("locality", "Area or city")}
              {billing?.features.includes("branches") && (
                <label>
                  Ad branch
                  <select
                    value={form.adBranch || ""}
                    onChange={(e) => update({ adBranch: e.target.value })}
                  >
                    <option value="">All branches</option>
                    {billing.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {field("radius", "Radius (km)", "number", "3")}
              {field("budget", "Daily budget (₹)", "number", "500")}
              <article>
                <strong>{ad.copy}</strong>
                <p>
                  {ad.locality} · within {ad.radius_km} km · ₹{ad.daily_inr}/day
                </p>
              </article>
              <button
                type="button"
                disabled={!ad.locality}
                onClick={() =>
                  run(
                    async () =>
                      await supabase
                        .from("wa_ads")
                        .insert({ owner_id: owner, ...ad }),
                    "Draft saved. No ad spend.",
                  )
                }
              >
                Save draft
              </button>
              <div className="wh-grid">
                {field("lat", "Centre latitude", "number")}
                {field("lng", "Centre longitude", "number")}
              </div>
              <p>
                Use your salon coordinates. Only paused ads are created. Review
                the area and activate in Meta.
              </p>
              {(data.ads || []).map((a: Row) => (
                <button
                  type="button"
                  key={a.id}
                  disabled={!!a.meta_id || !form.lat || !form.lng}
                  onClick={() =>
                    invoke("ad", {
                      id: a.id,
                      lat: Number(form.lat),
                      lng: Number(form.lng),
                    })
                  }
                >
                  {a.meta_id ? "Meta " + a.meta_id : "Create paused ad"} ·{" "}
                  {a.locality} · {a.radius_km} km · ₹{a.daily_inr}/day
                </button>
              ))}
              <a
                href="https://adsmanager.facebook.com/"
                target="_blank"
                rel="noreferrer"
              >
                Open Meta Ads Manager ↗
              </a>
              <p>
                Launch manually in Meta. Recent chats from ads:{" "}
                {(data.threads || []).filter((t: Row) => t.ad_id).length}
              </p>
              {(data.ads || []).map((a: Row) => (
                <p key={a.id}>
                  {a.locality} · {a.copy} · ₹{a.daily_inr}/day
                </p>
              ))}
            </>
          )}
        </fieldset>
        {!desk && (
          <>
            <details>
              <summary>Hindi and English templates</summary>
              {(data.templates || []).map((t: Row) => (
                <article key={t.code}>
                  <small>
                    {t.code} ·{" "}
                    {t.approved ? t.provider + " approved" : "Sample only"}
                  </small>
                  <p>{t.body}</p>
                </article>
              ))}
            </details>
            <details>
              <summary>Recent sending activity</summary>
              {(data.jobs || []).slice(0, 40).map((j: Row) => (
                <p key={j.id}>
                  {when(j.run_at)} · {j.event} · {j.state} {j.detail}
                </p>
              ))}
            </details>
          </>
        )}
      </div>
    </section>
  );
}
