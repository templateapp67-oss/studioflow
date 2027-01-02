import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { act, create } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { HoldToConfirmDialog } from "../src/components/HoldToConfirmDialog";

const baseProps = {
  title: "Deactivate staff login?",
  description: <p>The staff member will lose workspace access.</p>,
  actionLabel: "deactivate this staff login",
  successMessage: "The login was deactivated.",
  onConfirm: async () => "Server confirmed that the login was deactivated.",
  onCancel: () => undefined,
};

type RafHarness = {
  advance: (milliseconds: number) => void;
  restore: () => void;
};

function installFakeRaf(): RafHarness {
  const originalNow = Date.now;
  const originalRequest = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  let now = 10_000;
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  Date.now = () => now;
  globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    const id = nextId++;
    pending.set(id, callback);
    return id;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => { pending.delete(id); }) as typeof cancelAnimationFrame;
  return {
    advance(milliseconds: number) {
      now += milliseconds;
      const current = [...pending.entries()];
      pending.clear();
      for (const [, callback] of current) callback(now);
    },
    restore() {
      Date.now = originalNow;
      globalThis.requestAnimationFrame = originalRequest;
      globalThis.cancelAnimationFrame = originalCancel;
    },
  };
}

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

test("dialog exposes an alertdialog, progress semantics and a non-hold accessible alternative", () => {
  const html = renderToStaticMarkup(<HoldToConfirmDialog {...baseProps} />);
  assert.match(html, /role="alertdialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /data-hold-to-confirm="true"/);
  assert.match(html, /role="progressbar"/);
  assert.match(html, /Confirm without holding/);
  assert.match(html, /type="checkbox"/);
  assert.match(html, /aria-live="polite"/);
});

test("early pointer release resets progress and does not execute the operation", async () => {
  const raf = installFakeRaf();
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => { renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={() => { calls += 1; }} />); });
    const hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    act(() => {
      hold.props.onPointerDown({ button: 0, pointerType: "mouse", pointerId: 7, preventDefault() {} });
      raf.advance(550);
    });
    assert.ok(Number(renderer.root.findByProps({ role: "progressbar" }).props["aria-valuenow"]) > 0);
    act(() => hold.props.onPointerUp({ pointerId: 7 }));
    assert.equal(calls, 0);
    assert.equal(renderer.root.findByProps({ role: "progressbar" }).props["aria-valuenow"], 0);
  } finally {
    await act(async () => { renderer?.unmount(); });
    raf.restore();
  }
});

test("pointer leaving the button cancels the hold and clears progress", async () => {
  const raf = installFakeRaf();
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => { renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={() => { calls += 1; }} />); });
    const hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    act(() => {
      hold.props.onPointerDown({ button: 0, pointerType: "mouse", pointerId: 8, preventDefault() {} });
      raf.advance(700);
      hold.props.onPointerLeave({ pointerId: 8 });
    });
    assert.equal(calls, 0);
    assert.equal(renderer.root.findByProps({ role: "progressbar" }).props["aria-valuenow"], 0);
  } finally {
    await act(async () => { renderer?.unmount(); });
    raf.restore();
  }
});

test("a completed hold executes once and displays the actual operation response", async () => {
  const raf = installFakeRaf();
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => {
      renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={async () => {
        calls += 1;
        return "Server response: staff member 2f3 was deactivated.";
      }} />);
    });
    const hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    await act(async () => {
      hold.props.onPointerDown({ button: 0, pointerType: "touch", pointerId: 9, preventDefault() {} });
      raf.advance(1500);
      await Promise.resolve();
    });
    assert.equal(calls, 1);
    assert.ok(JSON.stringify(renderer.toJSON()).includes("Server response: staff member 2f3 was deactivated."));
    act(() => {
      hold.props.onPointerDown({ button: 0, pointerType: "touch", pointerId: 10, preventDefault() {} });
      hold.props.onPointerUp({ pointerId: 10 });
    });
    assert.equal(calls, 1);
  } finally {
    await act(async () => { renderer?.unmount(); });
    raf.restore();
  }
});

test("keyboard Space hold confirms after the required duration", async () => {
  const raf = installFakeRaf();
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => { renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={() => { calls += 1; return "Keyboard operation confirmed."; }} />); });
    const hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    await act(async () => {
      hold.props.onKeyDown({ key: " ", repeat: false, preventDefault() {} });
      raf.advance(1550);
      await Promise.resolve();
    });
    assert.equal(calls, 1);
    assert.ok(JSON.stringify(renderer.toJSON()).includes("Keyboard operation confirmed."));
  } finally {
    await act(async () => { renderer?.unmount(); });
    raf.restore();
  }
});

test("permission denial is announced and the owner can retry without closing the dialog", async () => {
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => {
      renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={async () => {
        calls += 1;
        if (calls === 1) throw new Error("Permission denied by the server.");
        return "Access removal accepted by the server.";
      }} />);
    });
    let checkbox = renderer.root.findByType("input");
    act(() => checkbox.props.onChange({ currentTarget: { checked: true } }));
    let directConfirm = renderer.root.findAllByType("button").find(button => button.children.join("") === "Confirm without holding")!;
    await act(async () => { directConfirm.props.onClick(); await Promise.resolve(); });
    assert.equal(calls, 1);
    assert.equal(renderer.root.findByProps({ role: "alert" }).children.join(""), "Permission denied by the server.");
    checkbox = renderer.root.findByType("input");
    act(() => checkbox.props.onChange({ currentTarget: { checked: true } }));
    directConfirm = renderer.root.findAllByType("button").find(button => button.children.join("") === "Confirm without holding")!;
    await act(async () => { directConfirm.props.onClick(); await Promise.resolve(); });
    assert.equal(calls, 2);
    assert.ok(JSON.stringify(renderer.toJSON()).includes("Access removal accepted by the server."));
  } finally {
    await act(async () => { renderer?.unmount(); });
  }
});

test("network failure remains retryable and never displays success prematurely", async () => {
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => {
      renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={async () => {
        calls += 1;
        if (calls === 1) throw new Error("Network request failed. Check your connection.");
        return "Backend completed the action after retry.";
      }} />);
    });
    const confirmAgain = async () => {
      const checkbox = renderer.root.findByType("input");
      act(() => checkbox.props.onChange({ currentTarget: { checked: true } }));
      const button = renderer.root.findAllByType("button").find(item => item.children.join("") === "Confirm without holding")!;
      await act(async () => { button.props.onClick(); await Promise.resolve(); });
    };
    await confirmAgain();
    assert.equal(calls, 1);
    assert.equal(renderer.root.findByProps({ role: "alert" }).children.join(""), "Network request failed. Check your connection.");
    assert.ok(!JSON.stringify(renderer.toJSON()).includes("Backend completed the action after retry."));
    await confirmAgain();
    assert.equal(calls, 2);
    assert.ok(JSON.stringify(renderer.toJSON()).includes("Backend completed the action after retry."));
  } finally {
    await act(async () => { renderer?.unmount(); });
  }
});


test("a slow request cannot be started twice while the first server call is in flight", async () => {
  const raf = installFakeRaf();
  let calls = 0;
  let finishRequest!: (value: string) => void;
  let renderer!: ReturnType<typeof create>;
  try {
    const pending = new Promise<string>(resolve => { finishRequest = resolve; });
    await act(async () => {
      renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={() => { calls += 1; return pending; }} />);
    });
    let hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    await act(async () => {
      hold.props.onPointerDown({ button: 0, pointerType: "mouse", pointerId: 11, preventDefault() {} });
      raf.advance(1500);
      await Promise.resolve();
    });
    assert.equal(calls, 1);
    hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    assert.equal(hold.props.disabled, true);
    act(() => {
      hold.props.onPointerDown({ button: 0, pointerType: "mouse", pointerId: 12, preventDefault() {} });
      hold.props.onPointerUp({ pointerId: 12 });
    });
    assert.equal(calls, 1);
    await act(async () => { finishRequest("Single server operation completed."); await Promise.resolve(); });
    assert.ok(JSON.stringify(renderer.toJSON()).includes("Single server operation completed."));
    assert.equal(calls, 1);
  } finally {
    await act(async () => { renderer?.unmount(); });
    raf.restore();
  }
});

test("Enter key hold confirms after the required duration", async () => {
  const raf = installFakeRaf();
  let calls = 0;
  let renderer!: ReturnType<typeof create>;
  try {
    await act(async () => { renderer = create(<HoldToConfirmDialog {...baseProps} onConfirm={() => { calls += 1; return "Enter key accepted."; }} />); });
    const hold = renderer.root.findByProps({ "data-hold-to-confirm": "true" });
    await act(async () => {
      hold.props.onKeyDown({ key: "Enter", repeat: false, preventDefault() {} });
      raf.advance(1500);
      await Promise.resolve();
    });
    assert.equal(calls, 1);
    assert.ok(JSON.stringify(renderer.toJSON()).includes("Enter key accepted."));
  } finally {
    await act(async () => { renderer?.unmount(); });
    raf.restore();
  }
});
