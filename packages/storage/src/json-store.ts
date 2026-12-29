import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { writeJsonAtomic } from "./atomic-file";
import {
  createInitialState,
  zHubState,
  type HubState,
  type StateStore,
} from "./state";

export interface JsonStateStoreOptions {
  filePath: string;
  mode?: number;
}

export class JsonStateStore implements StateStore {
  readonly kind = "json";
  private state: HubState;
  private readonly seqFilePath: string;
  private queue: Promise<void> = Promise.resolve();

  private constructor(
    private readonly filePath: string,
    private readonly mode: number,
    state: HubState,
  ) {
    this.state = state;
    this.seqFilePath = `${filePath}.seq`;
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

    const persistedSeq = await readPersistedSeq(`${options.filePath}.seq`);
    if (persistedSeq !== undefined && persistedSeq > state.lastSeq) {
      state.lastSeq = persistedSeq;
    }

    return new JsonStateStore(options.filePath, mode, state);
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
      await writeJsonAtomic(this.filePath, parsed, this.mode);
      this.state = parsed;
      result = parsed;
    });
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    await next;
    return result;
  }

  async setLastSeq(seq: number): Promise<void> {
    if (!Number.isInteger(seq) || seq < 0) {
      throw new RangeError("lastSeq must be a non-negative integer");
    }
    const next = this.queue.then(async () => {
      if (seq <= this.state.lastSeq) return;
      // Streaming can advance the event sequence many times a second. A tiny
      // checkpoint avoids cloning, validating, and rewriting the whole state
      // document for every delta. The next normal update still folds the
      // sequence into state.json.
      await writeJsonAtomic(this.seqFilePath, seq, this.mode);
      this.state.lastSeq = seq;
    });
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    await next;
  }

  async close(): Promise<void> {
    await this.queue;
  }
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
    // A missing or damaged checkpoint only costs a resync after restart; it
    // must not block the hub from opening its main state.
  }
  return undefined;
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
