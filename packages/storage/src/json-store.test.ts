import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { JsonStateStore } from "./json-store";

const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "oktoso-store-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("JsonStateStore", () => {
  it("creates, persists, and reloads hub state", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    const store = await JsonStateStore.open({ filePath });

    expect(store.getState().lastSeq).toBe(0);
    await store.update((state) => {
      state.lastSeq = 7;
      state.readMarkers["desktop-opencode:ses_1"] = {
        readAt: 10,
        updatedAt: 10,
      };
    });
    const stats = store.stats();
    expect(stats.updates).toBe(1);
    expect(stats.writeBytes).toBeGreaterThan(0);
    expect(stats.lastWriteBytes).toBe(stats.writeBytes);
    await store.close();

    const reopened = await JsonStateStore.open({ filePath });
    expect(reopened.getState().lastSeq).toBe(7);
    expect(reopened.getState().readMarkers["desktop-opencode:ses_1"]?.readAt).toBe(10);
    await reopened.close();

    const mode = (await stat(filePath)).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(JSON.parse(await readFile(filePath, "utf8"))).toMatchObject({
      schemaVersion: 1,
      lastSeq: 7,
    });
  });

  it("serializes concurrent updates", async () => {
    const root = await tempRoot();
    const store = await JsonStateStore.open({ filePath: join(root, "state.json") });

    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        store.update((state) => {
          state.readMarkers[`s${index}`] = {
            readAt: index,
            updatedAt: index,
          };
        }),
      ),
    );

    expect(Object.keys(store.getState().readMarkers)).toHaveLength(20);
    await store.close();
  });

  it("keeps drafts in a sidecar without rewriting state.json per save", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    const draftsPath = join(root, "drafts.json");
    const store = await JsonStateStore.open({ filePath });
    const before = await readFile(filePath, "utf8");

    await store.updateDrafts((drafts) => {
      drafts["a:1"] = { text: "first draft", updatedAt: 1 };
    });
    await store.updateDrafts((drafts) => {
      drafts["a:1"] = { text: "second draft", updatedAt: 2 };
    });

    expect(await readFile(filePath, "utf8")).toBe(before);
    expect(store.getState().drafts["a:1"]?.text).toBe("second draft");
    expect(JSON.parse(await readFile(draftsPath, "utf8"))).toMatchObject({
      "a:1": { text: "second draft", updatedAt: 2 },
    });
    expect((await stat(draftsPath)).mode & 0o777).toBe(0o600);
    expect(store.stats().draftUpdates).toBe(2);
    expect(store.stats().updates).toBe(0);

    // A normal update still excludes draft text from state.json.
    await store.update((state) => {
      state.readMarkers["a:1"] = { readAt: 3, updatedAt: 3 };
    });
    const onDisk = JSON.parse(await readFile(filePath, "utf8")) as {
      drafts: Record<string, unknown>;
    };
    expect(onDisk.drafts).toEqual({});
    expect(await store.update((state) => {
      state.readMarkers["a:1"]!.readAt = 4;
    }).then(() => store.getState().drafts["a:1"]?.text)).toBe("second draft");
    await store.close();

    const reopened = await JsonStateStore.open({ filePath });
    expect(reopened.getState().drafts["a:1"]?.text).toBe("second draft");
    expect(reopened.getState().readMarkers["a:1"]?.readAt).toBe(4);
    await reopened.close();
  });

  it("skips a draft write when the draft text did not change", async () => {
    const store = await JsonStateStore.open({
      filePath: join(await tempRoot(), "state.json"),
    });
    await store.updateDrafts((drafts) => {
      drafts["a:1"] = { text: "same", updatedAt: 1 };
    });
    const before = store.stats().draftUpdates;
    await store.updateDrafts((drafts) => {
      drafts["a:1"] = { text: "same", updatedAt: 1 };
    });
    expect(store.stats().draftUpdates).toBe(before);
    await store.close();
  });

  it("migrates legacy drafts and sequence checkpoint into sidecars", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    await writeFile(
      filePath,
      JSON.stringify({
        lastSeq: 3,
        readMarkers: {},
        drafts: { "a:1": { text: "legacy draft", updatedAt: 1 } },
      }),
      "utf8",
    );
    await writeFile(`${filePath}.seq`, "10\n", "utf8");

    const store = await JsonStateStore.open({ filePath });
    expect(store.getState().lastSeq).toBe(10);
    expect(store.getState().drafts["a:1"]?.text).toBe("legacy draft");
    const draftsDisk = JSON.parse(
      await readFile(join(root, "drafts.json"), "utf8"),
    ) as Record<string, { text: string }>;
    expect(draftsDisk["a:1"]?.text).toBe("legacy draft");
    const stateDisk = JSON.parse(await readFile(filePath, "utf8")) as {
      drafts: Record<string, unknown>;
      lastSeq: number;
    };
    expect(stateDisk.drafts).toEqual({});
    expect(stateDisk.lastSeq).toBe(10);
    await expect(stat(`${filePath}.seq`)).rejects.toThrow();
    await store.close();
  });

  it("ignores a malformed sequence checkpoint and keeps state.json", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    await writeFile(
      filePath,
      JSON.stringify({ lastSeq: 3, readMarkers: {} }),
      "utf8",
    );
    await writeFile(`${filePath}.seq`, "{not json", "utf8");

    const store = await JsonStateStore.open({ filePath });
    expect(store.getState().lastSeq).toBe(3);
    await store.close();
  });

  it("refuses unsupported schema versions", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    await import("node:fs/promises").then(({ writeFile }) =>
      writeFile(filePath, JSON.stringify({ schemaVersion: 99 }), "utf8"),
    );

    await expect(JsonStateStore.open({ filePath })).rejects.toThrow(
      /Unsupported hub state schema version/,
    );
  });
});

describe("JsonStateStore provider runs", () => {
  it("loads a pre-change file and defaults the run index", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    await writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: 1,
        lastSeq: 0,
        readMarkers: {},
        attention: {},
        drafts: {},
        idempotency: {},
      }),
      "utf8",
    );

    const store = await JsonStateStore.open({ filePath });
    expect(store.getState().providerRuns).toEqual({});

    await store.update((state) => {
      state.providerRuns["pi-hermes"] = [
        { runID: "run_1", sessionRef: "pi-hermes:api-1" },
      ];
    });
    await store.close();

    const reopened = await JsonStateStore.open({ filePath });
    expect(reopened.getState().providerRuns["pi-hermes"]).toEqual([
      { runID: "run_1", sessionRef: "pi-hermes:api-1" },
    ]);
    await reopened.close();
  });
});
