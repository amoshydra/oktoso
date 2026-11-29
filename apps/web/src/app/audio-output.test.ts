import { describe, expect, it } from "vitest";
import { isHeadphoneLabel } from "./audio-output";

describe("isHeadphoneLabel", () => {
  it("recognizes common wired and wireless headset names", () => {
    expect(isHeadphoneLabel("Headphones")).toBe(true);
    expect(isHeadphoneLabel("Headset Earphone (Bluetooth)")).toBe(true);
    expect(isHeadphoneLabel("AirPods Pro")).toBe(true);
    expect(isHeadphoneLabel("WH-1000XM5 Buds")).toBe(true);
  });

  it("does not confuse speakers, displays, or microphones", () => {
    expect(isHeadphoneLabel("Built-in Audio Analog Stereo")).toBe(false);
    expect(isHeadphoneLabel("DELL U2720Q")).toBe(false);
    expect(isHeadphoneLabel("Default")).toBe(false);
    expect(isHeadphoneLabel("Microphone")).toBe(false);
  });
});
