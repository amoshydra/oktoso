import { describe, expect, it } from "vitest";
import { MENU_ID, menuForScreen } from "./menu";

describe("G2 contextual menu", () => {
  it("always offers stop first on the chat", () => {
    expect(menuForScreen("chat")).toEqual([
      { id: MENU_ID.stop, label: "Stop agent" },
      { id: MENU_ID.bottom, label: "Scroll to the bottom" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("offers Reload app on every screen", () => {
    for (const screen of [
      "home",
      "inbox",
      "attention",
      "sessions",
      "reply",
      "voice",
      "settings",
      "failure",
      "interrupt-confirm",
      "pairing",
      "images",
    ]) {
      expect(menuForScreen(screen)).toEqual([
        { id: MENU_ID.reload, label: "Reload app" },
      ]);
    }
  });

  it("offers image entries on chat and reply when images exist", () => {
    expect(menuForScreen("chat", { images: 3 })).toEqual([
      { id: MENU_ID.stop, label: "Stop agent" },
      { id: MENU_ID.bottom, label: "Scroll to the bottom" },
      { id: MENU_ID.images, label: "View images (3)" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
    expect(menuForScreen("reply", { images: 1 })).toEqual([
      { id: MENU_ID.images, label: "View image" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("offers fit width on a tall image and labels the current mode", () => {
    expect(
      menuForScreen("image", { imageFit: "fit", imageCanFitWidth: true }),
    ).toEqual([
      { id: MENU_ID.fitImage, label: "Fit width" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
    expect(
      menuForScreen("image", { imageFit: "width", imageCanFitWidth: true }),
    ).toEqual([
      { id: MENU_ID.fitImage, label: "Fit whole image" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
    expect(menuForScreen("image", { imageCanFitWidth: false })).toEqual([
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("adds read-aloud when the hub has a speech endpoint", () => {
    expect(menuForScreen("chat", { speech: true })).toEqual([
      { id: MENU_ID.stop, label: "Stop agent" },
      { id: MENU_ID.bottom, label: "Scroll to the bottom" },
      { id: MENU_ID.read, label: "Read from here" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("keeps stop reading reachable from any screen while playing", () => {
    expect(menuForScreen("sessions", { reading: true })).toEqual([
      { id: MENU_ID.read, label: "Stop reading" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("offers retry after stop while reading a fallback", () => {
    expect(menuForScreen("chat", { speech: true, reading: true, retry: true })).toEqual([
      { id: MENU_ID.read, label: "Stop reading" },
      { id: MENU_ID.retry, label: "Retry formatting" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("offers retry on the idle chat after a fallback", () => {
    expect(menuForScreen("chat", { speech: true, retry: true })).toEqual([
      { id: MENU_ID.stop, label: "Stop agent" },
      { id: MENU_ID.bottom, label: "Scroll to the bottom" },
      { id: MENU_ID.read, label: "Read from here" },
      { id: MENU_ID.retry, label: "Retry formatting" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });

  it("keeps ids unique and labels within the 32-byte limit", () => {
    const items = menuForScreen("chat", {
      speech: true,
      retry: true,
      dismissError: true,
    });
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    for (const item of items) {
      expect(item.id).toBeGreaterThan(0);
      expect(new TextEncoder().encode(item.label).length).toBeLessThanOrEqual(32);
    }
  });
});

describe("G2 contextual menu dismiss", () => {
  it("offers Dismiss failure when the open session has an error", () => {
    expect(menuForScreen("chat", { dismissError: true })).toEqual([
      { id: MENU_ID.stop, label: "Stop agent" },
      { id: MENU_ID.bottom, label: "Scroll to the bottom" },
      { id: MENU_ID.dismiss, label: "Dismiss failure" },
      { id: MENU_ID.reload, label: "Reload app" },
    ]);
  });
});
