import { describe, expect, it } from "vitest";
import {
  chatImageOverlayPage,
  FOOTER_Y,
  GLASS_HEIGHT,
  GLASS_WIDTH,
  listPage,
  markerPage,
  minimalPage,
  photoPage,
  textPage,
} from "./layout";

function captures(page: ReturnType<typeof textPage>): number {
  const textCaptures = (page.textObject ?? []).filter(
    (container) => container.isEventCapture === 1,
  ).length;
  const listCaptures = (page.listObject ?? []).filter(
    (container) => container.isEventCapture === 1,
  ).length;
  return textCaptures + listCaptures;
}

function assertInsideGlass(page: ReturnType<typeof textPage>): void {
  for (const container of [
    ...(page.textObject ?? []),
    ...(page.listObject ?? []),
    ...(page.imageObject ?? []),
  ]) {
    expect(container.xPosition ?? 0).toBeGreaterThanOrEqual(0);
    expect(container.yPosition ?? 0).toBeGreaterThanOrEqual(0);
    expect((container.xPosition ?? 0) + (container.width ?? 0)).toBeLessThanOrEqual(
      GLASS_WIDTH,
    );
    expect(
      (container.yPosition ?? 0) + (container.height ?? 0),
    ).toBeLessThanOrEqual(GLASS_HEIGHT);
  }
}

describe("G2 frame layout", () => {
  it("snapshots the text frame", () => {
    expect(textPage("Body copy", "Footer hint", "HEADER").toJson()).toMatchSnapshot();
  });

  it("snapshots the list frame", () => {
    expect(
      listPage("RECENT 2", ["First session", "Second session"], "Tap open").toJson(),
    ).toMatchSnapshot();
  });

  it("snapshots the list frame with a summary body", () => {
    expect(
      listPage("ATTENTION", ["One item"], "Tap choose", "Summary line").toJson(),
    ).toMatchSnapshot();
  });

  it("uses exactly one event-capturing container per page", () => {
    expect(captures(textPage("Body", "Footer"))).toBe(1);
    expect(captures(listPage("LIST", ["Item"], "Footer"))).toBe(1);
    expect(captures(listPage("LIST", ["Item"], "Footer", "Body"))).toBe(1);
  });

  it("keeps the list as the capture target and the footer as a hint", () => {
    const page = listPage("LIST", ["Item"], "Footer");
    expect(page.listObject?.[0]?.isEventCapture).toBe(1);
    expect(
      page.textObject?.filter((container) => container.containerName === "footer")[0]
        ?.isEventCapture,
    ).toBe(0);
    expect(page.textObject?.[0]?.containerName).toBe("header");
  });

  it("keeps every container within the 576×288 display", () => {
    assertInsideGlass(textPage("Body", "Footer"));
    assertInsideGlass(listPage("LIST", ["Item"], "Footer"));
    assertInsideGlass(listPage("LIST", ["Item"], "Footer", "Body"));
  });

  it("keeps the footer pinned to the bottom", () => {
    const page = listPage("LIST", ["Item"], "Footer", "Body");
    const footer = page.textObject?.find(
      (container) => container.containerName === "footer",
    );
    expect(footer?.yPosition).toBe(FOOTER_Y);
    expect((footer?.yPosition ?? 0) + (footer?.height ?? 0)).toBe(GLASS_HEIGHT);
  });

  it("maps list items without dropping or inventing rows", () => {
    const page = listPage("LIST", ["One", "Two", "Three"], "Footer");
    expect(page.listObject?.[0]?.itemContainer?.itemCount).toBe(3);
    expect(page.listObject?.[0]?.itemContainer?.itemName).toEqual([
      "One",
      "Two",
      "Three",
    ]);
  });

  it("gives the marker list a zero-scroll capture target", () => {
    const page = markerPage("› One\n  Two", "Footer", "LIST");
    const capture = page.textObject?.find(
      (container) => container.isEventCapture === 1,
    );
    const body = page.textObject?.find(
      (container) => container.containerName === "body",
    );

    expect(captures(page)).toBe(1);
    expect(capture?.containerName).toBe("capture");
    expect(capture?.content).toBe(" ");
    expect(body?.isEventCapture).toBe(0);
    expect(body?.content).toBe("› One\n  Two");
    assertInsideGlass(page);
  });

  it("keeps the empty screen to one line", () => {
    const page = minimalPage("Nothing needs you.");

    expect(page.textObject).toHaveLength(1);
    expect(page.listObject ?? []).toHaveLength(0);
    expect(page.textObject?.[0]?.containerName).toBe("message");
    expect(page.textObject?.[0]?.content).toBe("Nothing needs you.");
    expect(page.textObject?.[0]?.isEventCapture).toBe(1);
    expect(page.textObject?.[0]?.yPosition).toBe(38);
    assertInsideGlass(page);
  });

  it("lays out the two-tile chat image overlay on the right half", () => {
    const ready = chatImageOverlayPage({
      header: "SESSION",
      body: "ASSISTANT\nIMAGE",
      footer: "Tap reply",
    });
    expect(ready.imageObject).toHaveLength(2);
    expect(ready.imageObject?.map((image) => image.width)).toEqual([288, 288]);
    expect(ready.imageObject?.map((image) => image.height)).toEqual([144, 144]);
    expect(ready.imageObject?.map((image) => image.xPosition)).toEqual([288, 288]);
    expect(ready.imageObject?.map((image) => image.yPosition)).toEqual([0, 144]);
    expect(captures(ready)).toBe(1);
    assertInsideGlass(ready);
    const zOrders = [
      ...(ready.textObject ?? []),
      ...(ready.imageObject ?? []),
    ].map((container) => container.zOrderIndex);
    expect(new Set(zOrders).size).toBe(zOrders.length);

    const loading = chatImageOverlayPage({
      header: "SESSION",
      body: "ASSISTANT\nIMAGE",
      footer: "Tap reply",
      status: "Loading image…",
    });
    expect(loading.imageObject ?? []).toHaveLength(0);
    expect(loading.textObject?.[0]?.zOrderIndex).toBe(0);
    expect(captures(loading)).toBe(1);
    assertInsideGlass(loading);
  });

  it("lays out the full-screen photo page as four tiles behind one capture layer", () => {
    const page = photoPage();
    expect(captures(page)).toBe(1);
    expect(page.imageObject).toHaveLength(4);
    expect(page.imageObject?.map((image) => image.width)).toEqual([
      288, 288, 288, 288,
    ]);
    expect(page.imageObject?.map((image) => image.height)).toEqual([
      144, 144, 144, 144,
    ]);
    expect(page.imageObject?.map((image) => image.xPosition)).toEqual([
      0, 288, 0, 288,
    ]);
    expect(page.imageObject?.map((image) => image.yPosition)).toEqual([
      0, 0, 144, 144,
    ]);
    assertInsideGlass(page);
  });
});
