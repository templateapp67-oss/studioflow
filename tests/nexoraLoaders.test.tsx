import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SmartSpinner, SmartSkeleton, SmartProgressBar, SmartPulsing, SmartButtonLoader,
  SmartFullScreenLoader, SmartPullToRefresh, SmartInfiniteScroll, AsyncActionButton,
} from "../src/components/loaders/NexoraLoaders";

test("all eight Smart Loaders render accessible UI", () => {
  const html = renderToStaticMarkup(<main>
    <SmartSpinner label="Signing in" />
    <SmartSkeleton lines={2} avatar />
    <SmartProgressBar label="Uploading file" indeterminate />
    <SmartProgressBar label="Download progress" progress={45} />
    <SmartPulsing label="Synchronizing" />
    <button><SmartButtonLoader loading>Save</SmartButtonLoader></button>
    <SmartFullScreenLoader label="Opening Nexora" />
    <SmartPullToRefresh onRefresh={() => undefined}><p>Bookings</p></SmartPullToRefresh>
    <SmartInfiniteScroll hasMore loading={false} onLoadMore={() => undefined}>Feed</SmartInfiniteScroll>
  </main>);
  for (const expected of ["Signing in", "Loading content", "Uploading file", "Download progress",
    "Synchronizing", "Please wait", "Opening Nexora", "Bookings", "Load more"]) {
    assert.ok(html.includes(expected), "expected loader content: " + expected);
  }
  assert.ok(html.includes('role="progressbar"'));
  assert.ok(html.includes('aria-live="polite"'));
});

test("async action button renders idle, loading, success and error without replacing its layout content", () => {
  const render = (status: "idle" | "loading" | "success" | "error") =>
    renderToStaticMarkup(
      <AsyncActionButton type="submit" status={status}
        loadingLabel="Submitting request…" successLabel="Request received">
        Send request
      </AsyncActionButton>,
    );
  const idle = render("idle");
  const loading = render("loading");
  const success = render("success");
  const error = render("error");

  assert.match(idle, /data-async-action-status="idle"/);
  assert.match(loading, /data-async-action-status="loading"/);
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /disabled=""/);
  assert.match(loading, /Submitting request…/);
  assert.match(loading, /nx-loader-button__spinner/);
  assert.match(success, /data-async-action-status="success"/);
  assert.match(success, /Request received/);
  assert.match(success, /nx-async-action-button__success-icon/);
  assert.match(error, /data-async-action-status="error"/);
  for (const html of [idle, loading, success, error]) {
    assert.match(html, /Send request/, "the original button content remains mounted to reserve its dimensions");
    assert.match(html, /type="submit"/);
  }
  assert.doesNotMatch(loading, /aria-valuenow|100%|setTimeout/);
});

import { act, create } from "react-test-renderer";
import { AsyncActionButton as AsyncButtonForHarness, type AsyncActionStatus } from "../src/components/loaders/NexoraLoaders";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function AsyncActionHarness({ request }: { request: () => Promise<void> }) {
  const [status, setStatus] = React.useState<AsyncActionStatus>("idle");
  const [error, setError] = React.useState("");
  const [draft, setDraft] = React.useState("My salon");
  const inFlight = React.useRef(false);
  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setStatus("loading");
    setError("");
    try {
      await request();
      setStatus("success");
    } catch (reason) {
      setStatus("error");
      setError(reason instanceof Error ? reason.message : "Request failed. Retry.");
    } finally {
      inFlight.current = false;
    }
  };
  return <section>
    <input required value={draft} onChange={event => setDraft(event.currentTarget.value)} />
    <AsyncButtonForHarness type="button" status={status}
      loadingLabel="Saving salon…" successLabel="Saved"
      disabled={status === "success"} onClick={submit}>
      Save salon
    </AsyncButtonForHarness>
    {error && <p role="alert">{error}</p>}
  </section>;
}

test("async action button blocks rapid clicks during a slow request and shows success only after resolution", async () => {
  let resolveRequest!: () => void;
  let requestCount = 0;
  const request = () => {
    requestCount += 1;
    return new Promise<void>(resolve => { resolveRequest = resolve; });
  };
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(<AsyncActionHarness request={request} />); });
  const button = () => renderer.root.findByType("button");
  let pending!: Promise<void>;
  act(() => {
    pending = button().props.onClick();
    void button().props.onClick();
  });

  assert.equal(requestCount, 1, "the in-flight ref prevents duplicate network calls");
  assert.equal(button().props["data-async-action-status"], "loading");
  assert.equal(button().props.disabled, true);
  assert.equal(button().props["aria-busy"], true);
  assert.equal(renderer.root.findByType("input").props.value, "My salon");
  assert.ok(JSON.stringify(renderer.toJSON()).includes("Saving salon…"));

  await act(async () => {
    resolveRequest();
    await pending;
  });
  assert.equal(button().props["data-async-action-status"], "success");
  assert.equal(button().props.disabled, true);
  await act(async () => { renderer.unmount(); });
});

test("failed async action keeps entered values, exposes the error and allows retry", async () => {
  let requestCount = 0;
  const request = async () => {
    requestCount += 1;
    if (requestCount === 1) throw new Error("Temporary service outage. Please retry.");
  };
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(<AsyncActionHarness request={request} />); });
  const button = () => renderer.root.findByType("button");

  await act(async () => { await button().props.onClick(); });
  assert.equal(button().props["data-async-action-status"], "error");
  assert.equal(button().props.disabled, false);
  assert.equal(renderer.root.findByProps({ role: "alert" }).children.join(""), "Temporary service outage. Please retry.");
  assert.equal(renderer.root.findByType("input").props.value, "My salon");

  await act(async () => { await button().props.onClick(); });
  assert.equal(requestCount, 2);
  assert.equal(button().props["data-async-action-status"], "success");
  assert.equal(renderer.root.findByType("input").props.value, "My salon");
  await act(async () => { renderer.unmount(); });
});
