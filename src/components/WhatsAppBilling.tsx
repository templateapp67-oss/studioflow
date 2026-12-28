import React, { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
const format = (p: number) =>
  "₹" +
  (Number(p || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
type Plan = {
  plan_key: string;
  price_paise: number;
  seats: number;
  marketing: number;
  utility: number;
  ai: number;
  flows: string;
};
export type BillingSnapshot = {
  plans: Plan[];
  subscription?: { plan_key: string; ends_at: string };
  features: string[];
  usage: Record<string, number>;
  spent: number;
  topups: {id: string; amount: number; status: string; created_at: string; credited_at?: string}[];
  agents: number;
  wallet: {
    balance?: number;
    threshold?: number;
    amount?: number;
    auto_topup?: boolean;
    frozen?: boolean;
  };
  rates: { kind: string; base_paise: number | null; markup_bps: number }[];
  admin: boolean;
  auto_available: boolean;
  branches: { id: string; name: string }[];
};
export function WhatsAppBilling({
  owner,
  onData,
}: {
  owner: string;
  onData: (data: BillingSnapshot) => void;
}) {
  const [state, set] = useState<BillingSnapshot>(),
    [error, notice] = useState(""),
    [busy, lock] = useState(false),
    [amount, setAmount] = useState("200"),
    [threshold, low] = useState("100"),
    [auto, setAuto] = useState(false),
    [rate, rateSet] = useState({ kind: "marketing", base: "", markup: "0" }),
    [link, setLink] = useState("");
  // Retain the same request on a timeout so an uncertain response never creates
  // a second payment link automatically. OwnerWorkspace remounts on owner change.
  const pendingTopup = useRef<{amount: number; request: string} | undefined>(undefined);
  const call = async (action: string, fields: object = {}) => {
    const r = await supabase.functions.invoke("salon-wa-hub", {
      body: { owner, action, ...fields },
    });
    if (r.error) {
      let msg =
        "Billing action unavailable. Check subscription or provider setup.";
      try {
        msg = (await r.error.context?.json()).error || msg;
      } catch {}
      throw Error(msg);
    }
    return r.data;
  };
  const load = useCallback(async () => {
    const data = await call("billing_snapshot");
    set(data);
    onData(data);
    const recent = data.topups?.find((t: BillingSnapshot["topups"][number]) => t.id === pendingTopup.current?.request);
    if (recent && ["paid", "failed", "cancelled", "expired"].includes(recent.status)) {
      pendingTopup.current = undefined;
      setLink("");
    }
    return data;
  }, [owner, onData]);
  useEffect(() => {
    load()
      .then((d) => {
        low(String((d.wallet.threshold || 0) / 100));
        setAmount(String((d.wallet.amount || 20000) / 100));
        setAuto(!!d.wallet.auto_topup);
      })
      .catch((e) => notice(e.message));
    const channel = supabase.channel("wa-billing-" + owner);
    for (const table of [
      "whatsapp_usage_ledger",
      "whatsapp_wallets",
      "wa_topups",
    ])
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: "owner_id=eq." + owner },
        () => void load().catch((e) => notice(e.message)),
      );
    channel.subscribe();
    const refresh = () => void load().catch((e) => notice(e.message));
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      void supabase.removeChannel(channel);
    };
  }, [load, owner]);
  const run = async (fn: () => Promise<unknown>) => {
    lock(true);
    notice("");
    try {
      await fn();
      await load();
    } catch (e) {
      notice(e instanceof Error ? e.message : "Try again later");
    } finally {
      lock(false);
    }
  };
  const selected = state?.plans.find(
    (p) => p.plan_key === state.subscription?.plan_key,
  );
  return (
    <details open className="wh-billing">
      <summary>Plan & WhatsApp credits</summary>
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void run(async () => {})}>Refresh billing</button>
      {!state ? (
        <p>Loading billing details…</p>
      ) : (
        <>
          <div className="wh-grid">
            {state.plans.map((p) => (
              <article
                key={p.plan_key}
                style={{
                  border:
                    p === selected ? "2px solid #ad7500" : "1px solid #ddd",
                }}
              >
                <strong style={{ textTransform: "capitalize" }}>
                  {p.plan_key}
                </strong>
                <h3>
                  {format(p.price_paise)}
                  <small>per month</small>
                </h3>
                <p>
                  {p.seats} seats · {p.marketing.toLocaleString("en-IN")}{" "}
                  marketing
                </p>
                <p>
                  {p.utility.toLocaleString("en-IN")} utility ·{" "}
                  {p.ai.toLocaleString("en-IN")} AI replies
                </p>
                <p>{p.flows} automation</p>
                {p === selected ? (
                  <strong>Current plan</strong>
                ) : (
                  <a href="/pricing">View plan</a>
                )}
              </article>
            ))}
          </div>
          <h4>Current usage</h4>
          {selected ? (
            <>
              <p>
                Resets on{" "}
                {new Date(state.subscription!.ends_at).toLocaleDateString(
                  "en-IN",
                )}
              </p>
              {(
                [
                  ["Agents", state.agents, selected.seats],
                  ["Marketing", state.usage.marketing || 0, selected.marketing],
                  ["Utility", state.usage.utility || 0, selected.utility],
                  ["AI replies", state.usage.ai || 0, selected.ai],
                ] as [string, number, number][]
              ).map(([label, n, max]) => (
                <label key={label}>
                  {label} · {n} / {max}
                  <progress
                    style={{ width: "100%", accentColor: "#ad7500" }}
                    value={Math.min(n, max || 1)}
                    max={max || 1}
                  />
                </label>
              ))}
            </>
          ) : (
            <p>Activate a verified monthly plan to send messages.</p>
          )}
          <article>
            <small>Wallet balance</small>
            <h3>{format(state.wallet.balance || 0)}</h3>
            <p>Extra usage this term {format(state.spent)}</p>
            {(state.wallet.balance || 0) <= (state.wallet.threshold || 0) && (
              <p role="status">Low balance. Add credits before sending.</p>
            )}
          </article>
          <label>
            Top-up amount (₹)
            <input
              type="number"
              min="1"
              step=".01"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setLink(""); }}
            />
          </label>
          <button
            disabled={busy || !selected || !!link}
            onClick={() =>
              run(async () => {
                const paise = Math.round(Number(amount) * 100);
                if (!Number.isSafeInteger(paise) || paise < 100 || paise > 10000000)
                  throw Error("Enter a top-up between ₹1 and ₹1,00,000.");
                if (pendingTopup.current?.amount !== paise)
                  pendingTopup.current = { amount: paise, request: crypto.randomUUID() };
                const r = await call("billing_topup", pendingTopup.current);
                setLink(r.url);
              })
            }
          >
            Create secure top-up link
          </button>
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer">
              Open Razorpay checkout
            </a>
          )}
          <h4>Top-up history</h4>
          {state.topups?.length ? (
            <ul>{state.topups.map((t) => (
              <li key={t.id}>{format(t.amount)} · {t.status === "creating" ? "Needs reconciliation" : t.status} · {new Date(t.created_at).toLocaleString("en-IN")}</li>
            ))}</ul>
          ) : <p>No top-ups yet.</p>}
          {state.wallet.frozen && <p role="alert">Wallet is frozen. Contact support for reconciliation.</p>}
          <label>
            Low balance alert (₹)
            <input
              type="number"
              min="0"
              value={threshold}
              onChange={(e) => low(e.target.value)}
            />
          </label>
          <label className="wh-line">
            <input
              type="checkbox"
              checked={auto}
              disabled={!state.auto_available}
              onChange={(e) => setAuto(e.target.checked)}
            />
            Auto top-up
          </label>
          {!state.auto_available && (
            <p>
              Requires a verified Razorpay AutoPay mandate. Currently
              unavailable.
            </p>
          )}
          <button
            disabled={busy || !selected}
            onClick={() =>
              run(() =>
                call("billing_preferences", {
                  threshold: Math.round(Number(threshold) * 100),
                  amount: Math.round(Number(amount) * 100),
                  auto,
                }),
              )
            }
          >
            Save wallet settings
          </button>
          <details>
            <summary>Extra message rates</summary>
            {state.rates.map((r) => (
              <p key={r.kind}>
                {r.kind} ·{" "}
                {r.base_paise == null
                  ? "Awaiting partner quote"
                  : format((r.base_paise * (10000 + r.markup_bps)) / 10000)}
              </p>
            ))}
          </details>
          {state.admin && (
            <details>
              <summary>Admin · message rates</summary>
              <label>
                Category
                <select
                  value={rate.kind}
                  onChange={(e) => rateSet({ ...rate, kind: e.target.value })}
                >
                  {["marketing", "utility", "ai"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Base (paise)
                <input
                  type="number"
                  value={rate.base}
                  onChange={(e) => rateSet({ ...rate, base: e.target.value })}
                />
              </label>
              <label>
                Markup (%)
                <input
                  type="number"
                  value={rate.markup}
                  onChange={(e) => rateSet({ ...rate, markup: e.target.value })}
                />
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  run(() =>
                    call("billing_admin_rates", {
                      kind: rate.kind,
                      base: Number(rate.base),
                      markup: Math.round(Number(rate.markup) * 100),
                    }),
                  )
                }
              >
                Save rates
              </button>
            </details>
          )}
        </>
      )}
    </details>
  );
}
