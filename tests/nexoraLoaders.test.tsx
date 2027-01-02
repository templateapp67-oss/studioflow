import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SmartSpinner, SmartSkeleton, SmartProgressBar, SmartPulsing, SmartButtonLoader,
  SmartFullScreenLoader, SmartPullToRefresh, SmartInfiniteScroll, SmartSkeletonGrid,
} from "../src/components/loaders/NexoraLoaders";

test("all eight Smart Loaders render accessible UI", () => {
  const html = renderToStaticMarkup(<main>
    <SmartSpinner label="Signing in" />
    <SmartSkeleton lines={2} avatar />
    <SmartSkeletonGrid count={2} variant="salon" label="Loading salons" />
    <SmartSkeletonGrid count={1} variant="appointment" label="Loading appointments" />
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
  assert.ok(html.includes('aria-label="Loading salons"'));
  assert.ok(html.includes('nx-loader-card--salon'));
  assert.ok(html.includes('nx-loader-card--appointment'));
});
