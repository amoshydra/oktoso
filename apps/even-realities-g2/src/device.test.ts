import { describe, expect, it } from "vitest";
import {
  deviceAwake,
  glassesStatusLabel,
  shouldPauseConnection,
  type GlassesSnapshot,
} from "./device";

function snapshot(overrides: GlassesSnapshot = {}): GlassesSnapshot {
  return { batteryLevel: 82, wearing: true, charging: false, inCase: false, ...overrides };
}

describe("G2 device status", () => {
  it("stays awake when the host reports nothing", () => {
    expect(deviceAwake({}, false)).toBe(true);
    expect(deviceAwake({}, true)).toBe(true);
  });

  it("sleeps in the case or when not worn", () => {
    expect(deviceAwake(snapshot({ inCase: true }), true)).toBe(false);
    expect(deviceAwake(snapshot({ wearing: false }), true)).toBe(false);
    expect(deviceAwake(snapshot(), true)).toBe(true);
  });

  it("pauses the connection only for a hidden page in the charging case", () => {
    expect(
      shouldPauseConnection(
        false,
        snapshot({ inCase: true, charging: true }),
      ),
    ).toBe(true);
    expect(
      shouldPauseConnection(
        false,
        snapshot({ inCase: true, charging: false }),
      ),
    ).toBe(false);
    // Wear detection is not trusted to stop the stream.
    expect(
      shouldPauseConnection(false, snapshot({ wearing: false })),
    ).toBe(false);
    expect(shouldPauseConnection(false, snapshot())).toBe(false);
    expect(shouldPauseConnection(false, {})).toBe(false);
    expect(
      shouldPauseConnection(
        true,
        snapshot({ inCase: true, charging: true }),
      ),
    ).toBe(false);
  });

  it("labels the battery for Settings", () => {
    expect(glassesStatusLabel(snapshot(), true)).toBe("Glasses · 82%");
    expect(glassesStatusLabel(snapshot({ charging: true }), true)).toBe(
      "Glasses · 82% · charging",
    );
    expect(glassesStatusLabel(snapshot({ inCase: true }), true)).toBe(
      "Glasses · 82% · in case",
    );
    expect(glassesStatusLabel(snapshot({ wearing: false }), true)).toBe(
      "Glasses · 82% · not worn",
    );
  });

  it("has no label before the first report", () => {
    expect(glassesStatusLabel({}, false)).toBe("");
    expect(glassesStatusLabel({}, true)).toBe("");
  });
});
