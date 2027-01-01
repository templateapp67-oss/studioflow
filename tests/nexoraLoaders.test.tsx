import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { CustomerAppointments } from "../src/components/customer/Appointments";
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


test("customer appointments hand off loading, failure, retry, empty and successful states", async () => {
  const common = {
    bookings: [] as any[],
    salons: [] as any[],
    rebook: () => undefined,
    pay: () => undefined,
    signIn: () => undefined,
    signedIn: true,
  };
  const loadingHtml = renderToStaticMarkup(
    <CustomerAppointments {...common} loading error="" refresh={() => undefined} />,
  );
  assert.ok(loadingHtml.includes("Loading your appointments"));
  assert.ok(loadingHtml.includes('aria-busy="true"'));
  assert.ok(!loadingHtml.includes("No Upcoming appointments to show"));

  const errorHtml = renderToStaticMarkup(
    <CustomerAppointments
      {...common}
      loading={false}
      error="Booking service unavailable"
      refresh={() => undefined}
    />,
  );
  assert.ok(errorHtml.includes("Booking service unavailable"));
  assert.ok(errorHtml.includes("Retry bookings"));
  assert.ok(!errorHtml.includes("No Upcoming appointments to show"),
    "a failed response must not masquerade as an empty booking list");

  const emptyHtml = renderToStaticMarkup(
    <CustomerAppointments {...common} loading={false} error="" refresh={() => undefined} />,
  );
  assert.ok(emptyHtml.includes("No Upcoming appointments to show"),
    "a successful empty response must preserve the real empty state");

  const booking = {
    id: "booking-12345678",
    status: "confirmed",
    starts_at: "2027-01-03T10:00:00+05:30",
    hold_expires_at: null,
    total_amount: 500,
    paid_amount: 0,
    remaining_amount: 500,
    payment_status: "unpaid",
    payload: {
      serviceName: "Haircut",
      servicePrice: 500,
      date: "2027-01-03",
      time: "10:00 AM",
      stylistName: "Riya",
      clientName: "Customer",
      paymentStatus: "unpaid",
    },
  };
  const successHtml = renderToStaticMarkup(
    <CustomerAppointments
      {...common}
      bookings={[booking] as any}
      loading={false}
      error=""
      refresh={() => undefined}
    />,
  );
  assert.ok(successHtml.includes("Haircut"),
    "a resolved booking replaces placeholders with the real appointment content");
  assert.ok(!successHtml.includes("Loading your appointments"));

  let retries = 0;
  let renderer: ReturnType<typeof create>;
  await act(async () => {
    renderer = create(
      <CustomerAppointments
        {...common}
        loading={false}
        error="Temporary booking failure"
        refresh={() => { retries += 1; }}
      />,
    );
  });
  const retry = renderer!.root.findAllByType("button").find(button => button.props.children === "Retry bookings");
  assert.ok(retry, "failure state exposes a retry action");
  await act(async () => { retry!.props.onClick(); });
  assert.equal(retries, 1, "retry invokes the existing refresh callback without a duplicate fetch");
  await act(async () => renderer!.unmount());
});


test("loading requests are cancelled or ignored after navigation and do not duplicate owner fetches", () => {
  const catalog = readFileSync("src/components/customer/useCustomerCatalog.ts", "utf8");
  const reviews = readFileSync("src/components/customer/Salon.tsx", "utf8");
  const app = readFileSync("src/App.tsx", "utf8");
  assert.match(catalog, /return\(\)=>\{active=false;ticket\+\+;clearInterval\(timer\)/,
    "catalog responses are ignored after the customer page unmounts");
  assert.match(reviews, /return\(\)=>\{active=false\}/,
    "review responses are ignored after navigating away from the storefront");
  assert.match(app, /bookingRefreshInFlight\.current\)return bookingRefreshInFlight\.current/,
    "realtime/focus/manual refresh share a single in-flight booking request");
  assert.match(app, /if\(!workspaceActive\.current\)return/,
    "owner booking state is not updated after the workspace navigates away");
  const styles = readFileSync("src/components/loaders/NexoraLoaders.css", "utf8");
  assert.match(styles, /prefers-reduced-motion:reduce/,
    "skeleton shimmer respects reduced-motion preferences");
  assert.match(styles, /@media\(max-width:/,
    "skeleton layouts adapt to narrow viewports");
});
