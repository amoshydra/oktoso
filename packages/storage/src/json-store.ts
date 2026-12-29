import { mkdir, readFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeJsonAtomic } from "./atomic-file";
import {
  createInitialState,
  zDrafts,
  zHubState,
  type DraftsState,
  type HubState,
  type StateStore,
  type StateStoreStats,
} from "./state";

export interface JsonStateStoreOptions {
  filePath: string;
  mode?: number;
}

export class JsonStateStore implements StateStore {
  readonly kind = "json";
  private state: HubState;
  private readonly draftsFilePath: string;
  private readonly legacySeqFilePath: string;
  private legacySeqPresent: boolean;
  private queue: Promise<void> = Promise.resolve();
  private readonly statsState: StateStoreStats = {
    updates: 0,
    writeBytes: 0,
    lastWriteBytes: 0,
    draftUpdates: 0,
    draftWriteBytes: 0,
  };

  private constructor(
    private readonly filePath: string,
    private readonly mode: number,
    state: HubState,
    legacySeqPresent: boolean,
  ) {
    this.state = state;
    this.draftsFilePath = join(dirname(filePath), "drafts.json");
    this.legacySeqFilePath = `${filePath}.seq`;
    this.legacySeqPresent = legacySeqPresent;
  }

  static async open(options: JsonStateStoreOptions): Promise<JsonStateStore> {
    const mode = options.mode ?? 0o600;
    await mkdir(dirname(options.filePath), { recursive: true, mode: 0o700 });

    let state: HubState;
    try {
      const raw = await readFile(options.filePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      state = migrate(parsed);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new Error(
          `Unable to load hub state from ${options.filePath}: ${(error as Error).message}`,
          { cause: error },
        );
      }
      state = createInitialState();
      await writeJsonAtomic(options.filePath, state, mode);
    }

    // Older builds stored a tiny sequence checkpoint beside state.json.
    // Merge it once; the next full update folds it into state.json and removes
    // the legacy file.
    const legacySeqFilePath = `${options.filePath}.seq`;
    const persistedSeq = await readPersistedSeq(legacySeqFilePath);
    if (persistedSeq !== undefined && persistedSeq > state.lastSeq) {
      state.lastSeq = persistedSeq;
    }
    let legacySeqPresent = persistedSeq !== undefined;

    // Drafts live in a small sidecar so typing never rewrites state.json.
    // Migrate legacy drafts out of state.json on first open.
    const draftsFilePath = join(dirname(options.filePath), "drafts.json");
    const legacyDrafts = state.drafts;
    const persistedDrafts = await readDrafts(draftsFilePath);
    let stripLegacyDrafts = false;
    if (persistedDrafts !== undefined) {
      state.drafts = persistedDrafts;
      stripLegacyDrafts = Object.keys(legacyDrafts).length > 0;
    } else if (Object.keys(legacyDrafts).length > 0) {
      state.drafts = legacyDrafts;
      stripLegacyDrafts = true;
      await writeJsonAtomic(draftsFilePath, legacyDrafts, mode);
    } else {
      state.drafts = {};
    }
    if (stripLegacyDrafts) {
      await writeJsonAtomic(options.filePath, withoutDrafts(state), mode);
      if (legacySeqPresent) {
        await unlink(legacySeqFilePath).catch(() => undefined);
        legacySeqPresent = false;
      }
    }

    return new JsonStateStore(
      options.filePath,
      mode,
      state,
      legacySeqPresent,
    );
  }

  getState(): HubState {
    return this.state;
  }

  async update(
    mutator: (state: HubState) => void | Promise<void>,
  ): Promise<HubState> {
    let result!: HubState;
    const next = this.queue.then(async () => {
      const draft = structuredClone(this.state);
      await mutator(draft);
      const parsed = zHubState.parse(draft);
      const draftsChanged =
        JSON.stringify(parsed.drafts) !== JSON.stringify(this.state.drafts);
      if (draftsChanged) {
        const draftBytes = await writeJsonAtomic(
          this.draftsFilePath,
          parsed.drafts,
          this.mode,
        );
        this.statsState.draftUpdates += 1;
        this.statsState.draftWriteBytes += draftBytes;
      }
      // Drafts have their own durable sidecar; keep state.json free of the
      // duplicate copy so it stays small and one draft never bloats state.
      const bytes = await writeJsonAtomic(
        this.filePath,
        withoutDrafts(parsed),
        this.mode,
      );
      this.state = parsed;
      this.statsState.updates += 1;
      this.statsState.writeBytes += bytes;
      this.statsState.lastWriteBytes = bytes;
      result = parsed;
      if (this.legacySeqPresent) {
        this.legacySeqPresent = false;
        await unlink(this.legacySeqFilePath).catch(() => undefined);
      }
    });
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    await next;
    return result;
  }

  async updateDrafts(
    mutator: (drafts: DraftsState) => void | Promise<void>,
  ): Promise<DraftsState> {
    let result!: DraftsState;
    const next = this.queue.then(async () => {
      const draft = structuredClone(this.state.drafts);
      await mutator(draft);
      const parsed = zDrafts.parse(draft);
      if (JSON.stringify(parsed) === JSON.stringify(this.state.drafts)) {
        result = parsed;
        return;
      }
      const bytes = await writeJsonAtomic(
        this.draftsFilePath,
        parsed,
        this.mode,
      );
      this.state.drafts = parsed;
      this.statsState.draftUpdates += 1;
      this.statsState.draftWriteBytes += bytes;
      result = parsed;
    });
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    await next;
    return result;
  }

  stats(): StateStoreStats {
    return { ...this.statsState };
  }

  async close(): Promise<void> {
    await this.queue;
  }
}

function withoutDrafts(state: HubState): HubState {
  if (Object.keys(state.drafts).length === 0) return state;
  return { ...state, drafts: {} };
}

async function readPersistedSeq(filePath: string): Promise<number | undefined> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "number" &&
      Number.isInteger(parsed) &&
      parsed >= 0
    ) {
      return parsed;
    }
  } catch {
    // A missing or damaged legacy checkpoint only costs a resync after
    // restart; it must not block the hub from opening its main state.
  }
  return undefined;
}

async function readDrafts(filePath: string): Promise<DraftsState | undefined> {
  try {
    const raw = await readFile(filePath, "utf8");
    return zDrafts.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function migrate(raw: unknown): HubState {
  if (!raw || typeof raw !== "object") {
    throw new Error("State must be a JSON object");
  }

  const schemaVersion = (raw as { schemaVersion?: unknown }).schemaVersion;
  if (schemaVersion === undefined) {
    return zHubState.parse({ ...createInitialState(), ...raw, schemaVersion: 1 });
  }
  if (schemaVersion !== 1) {
    throw new Error(
      `Unsupported hub state schema version: ${String(schemaVersion)}. Back up the state file and migrate it explicitly.`,
    );
  }
  return zHubState.parse(raw);
}
