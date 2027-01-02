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
