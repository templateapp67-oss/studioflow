import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SmartSpinner, SmartSkeleton, SmartProgressBar, SmartPulsing, SmartButtonLoader,
  SmartFullScreenLoader, SmartPullToRefresh, SmartInfiniteScroll,
  SkeletonText, SkeletonTitle, SkeletonAvatar, SkeletonImage, SkeletonCard,
  SkeletonGrid, SkeletonProfile, SkeletonTable, SkeletonCalendar, SkeletonDashboard,
} from "../src/components/loaders/NexoraLoaders";

test("existing Smart Loaders keep their accessible UI", () => {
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

test("the full skeleton handoff component set renders stable accessible layouts", () => {
  const html = renderToStaticMarkup(<main>
    <SkeletonText width="72%" />
    <SkeletonTitle />
    <SkeletonAvatar size="lg" />
    <SkeletonImage aspectRatio="280 / 176" />
    <SkeletonCard />
    <SkeletonGrid count={3} />
    <SkeletonGrid count={2} variant="profile" />
    <SkeletonGrid count={4} variant="metric" />
    <SkeletonProfile />
    <SkeletonTable rows={4} columns={6} />
    <SkeletonCalendar days={7} rows={3} />
    <SkeletonDashboard />
  </main>);
  for (const expected of [
    "nx-skeleton-text", "nx-skeleton-title", "nx-skeleton-avatar--lg", "nx-skeleton-image",
    "nx-skeleton-card", "nx-skeleton-grid", "nx-skeleton-profile", "nx-skeleton-table",
    "nx-skeleton-calendar", "nx-skeleton-dashboard", "Loading table", "Loading dashboard",
  ]) {
    assert.ok(html.includes(expected), "expected skeleton UI: " + expected);
  }
  assert.ok((html.match(/aria-busy="true"/g) || []).length >= 6,
    "each asynchronous skeleton region announces that it is busy");
  assert.ok(html.includes('aria-live="polite"'));
  assert.ok(html.includes('aria-hidden="true"'),
    "decorative placeholder shapes are hidden from assistive technology");
  assert.ok(html.includes('--nx-skeleton-columns:6'),
    "table skeleton preserves its requested column geometry");
  assert.ok(html.includes('aspect-ratio:280 / 176'),
    "image skeleton reserves its final aspect ratio");
});
