import type {
  Attention,
  BranchPoint,
  CreateSessionInput,
  EditMessageInput,
  ForkInput,
  MessagePage,
  MessagesQuery,
  ProviderCapabilities,
  ProviderHealth,
  ProviderOptions,
  ProviderRunRecord,
  RetryPreview,
  SendInput,
  SendDelivery,
  SendResult,
  Session,
  SessionHistory,
  SessionListQuery,
  SessionMoveInput,
  SessionPage,
  SessionSelectionInput,
  SessionWorkspace,
  Shell,
  ShellOutput,
} from "@amoshydra/oktoso-contracts";

export type ProviderEvent =
  | {
      type: "session.updated" | "session.created" | "session.deleted";
      sessionRef: string;
      data: unknown;
      at: number;
    }
  | {
      type: "message.created" | "message.updated" | "message.delta";
      sessionRef: string;
      data: unknown;
      at: number;
    }
  | {
      type: "attention.created" | "attention.updated" | "attention.resolved";
      sessionRef: string;
      attentionID: string;
      data: unknown;
      at: number;
    }
  | {
      type: "shell.created" | "shell.updated" | "shell.deleted";
      /** Hub-qualified shell ref (`providerID:nativeID`). */
      shellRef: string;
      /** Present when the shell belongs to a session. */
      sessionRef?: string;
      data: unknown;
      at: number;
    };

/** Locations whose running shells a provider should list. */
export interface ProviderShellQuery {
  directories: string[];
}

/** One page of a shell's retained output. */
export interface ProviderShellOutputQuery {
  directory?: string;
  cursor?: number;
  limit?: number;
}

/** A shell mutation scoped to its provider location. */
export interface ProviderShellStopQuery {
  directory?: string;
}

export interface ProviderResource {
  body: Uint8Array<ArrayBuffer>;
  contentType?: string;
  filename?: string;
}

/**
 * A provider resource whose body is still streaming.
 *
 * The hub relays this to the client, so a 100 MB video never passes through a
 * hub-side buffer. `contentRange` is set when the provider honored a `Range`
 * request; otherwise the caller is holding the whole resource.
 */
export interface ProviderResourceStream {
  status: 200 | 206;
  stream: ReadableStream<Uint8Array>;
  contentType?: string;
  filename?: string;
  /** Bytes in this response body, from `Content-Length`. */
  contentLength?: number;
  /** Raw `Content-Range`, e.g. `bytes 0-1023/8192`. */
  contentRange?: string;
  /** Whole-resource size, parsed from `Content-Range`. */
  totalBytes?: number;
}

/** The provider refused a range: the resource is shorter than `totalBytes`. */
export interface ProviderResourceUnsatisfiable {
  status: 416;
  totalBytes?: number;
}

export type ProviderResourceOpen =
  | ProviderResourceStream
  | ProviderResourceUnsatisfiable;

export interface ProviderResourceOptions {
  /** Override the resource cap, e.g. for a video the browser streams. */
  maxBytes?: number;
  /** `bytes=start-end`; forwarded upstream when the provider supports it. */
  range?: string;
  /** Abort a body that is still open after this long. Defaults to ten minutes. */
  streamTimeoutMs?: number;
}

export interface ProviderAttachment {
  name: string;
  mimeType: string;
  data: Uint8Array;
}

/**
 * A file inside a session's working directory.
 *
 * `path` is always relative to `directory` and has already passed
 * `normalizeSessionPath`. The adapter resolves it against the provider's
 * filesystem endpoint, so the hub never touches the provider's disk.
 */
export interface ProviderFileRequest {
  ref: string;
  directory?: string;
  path: string;
  /** Override the resource cap, e.g. for a video the browser streams. */
  maxBytes?: number;
  /** `bytes=start-end`; forwarded upstream when the provider supports it. */
  range?: string;
}

/** A filename/path search scoped to a session working directory. */
export interface ProviderFileSearchRequest {
  ref: string;
  directory?: string;
  query: string;
  limit?: number;
}

export interface ProviderSendInput extends SendInput {
  files?: ProviderAttachment[];
  /**
   * The session's selected model in `provider/model` form. Providers that
   * accept a model per request (Hermes) read it; others ignore it.
   */
  model?: string;
}

/**
 * A durable synthetic notice for a session's next turn.
 *
 * The provider must not start a turn. OpenCode v2 admits it to the inbox and
 * promotes it to a synthetic transcript notice when the session next runs.
 */
export interface ProviderSyntheticInput {
  text: string;
  /** Short label shown in the transcript instead of the full text. */
  description?: string;
  /** Stored on the message; the model does not see it. */
  metadata?: Record<string, unknown>;
  /** Stable provider message ID so a retry does not add a second notice. */
  id?: string;
}

export interface ProviderInboxItem {
  id: string;
  type: string;
  delivery: SendDelivery;
  text: string;
  /** Short provider label for synthetic notices. */
  description?: string;
  /** Provider metadata stored on synthetic notices. */
  metadata?: Record<string, unknown>;
  createdAt: number;
}

/**
 * Durable run index for providers with no run-list endpoint. The hub owns the
 * store; the adapter only reads its slice and replaces it on change.
 */
export interface ProviderRunStore {
  list(providerID: string): ProviderRunRecord[];
  replace(providerID: string, records: ProviderRunRecord[]): Promise<void>;
}

export interface ProviderAdapter {
  readonly id: string;
  readonly type: string;
  readonly capabilities: ProviderCapabilities;

  health(signal: AbortSignal): Promise<ProviderHealth>;
  listSessions(query: SessionListQuery, signal: AbortSignal): Promise<SessionPage>;
  getSession(ref: string, signal: AbortSignal): Promise<Session>;
  getMessages(
    ref: string,
    query: MessagesQuery,
    signal: AbortSignal,
  ): Promise<MessagePage>;
  sendMessage(
    ref: string,
    input: ProviderSendInput,
    signal: AbortSignal,
  ): Promise<SendResult>;
  /** Queue a synthetic notice without starting a turn. */
  queueSynthetic?(
    ref: string,
    input: ProviderSyntheticInput,
    signal: AbortSignal,
  ): Promise<{ id?: string } | void>;
  createSession(input: CreateSessionInput, signal: AbortSignal): Promise<Session>;

  interrupt?(ref: string, signal: AbortSignal): Promise<void>;
  /** Queue a context compaction for the session. */
  compactSession?(ref: string, signal: AbortSignal): Promise<void>;
  listBranches?(ref: string, signal: AbortSignal): Promise<BranchPoint[]>;
  switchBranch?(
    ref: string,
    siblingId: string,
    signal: AbortSignal,
  ): Promise<void>;
  forkSession?(
    ref: string,
    input: ForkInput,
    signal: AbortSignal,
  ): Promise<Session>;
  retryMessage?(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<SendResult>;
  /** Read-only retry effect and preconditions, shown before confirmation. */
  retryPreview?(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<RetryPreview>;
  /** Current undo/redo state, including a staged (undone) turn. */
  history?(ref: string, signal: AbortSignal): Promise<SessionHistory>;
  /** Undo the latest turn. Conversation only: files are reported, not restored. */
  undoLastTurn?(ref: string, signal: AbortSignal): Promise<SessionHistory>;
  /** Restore the latest undone turn. */
  redoLastTurn?(ref: string, signal: AbortSignal): Promise<SessionHistory>;
  /** Apply the undone turn's file changes on request. */
  restoreHistoryFiles?(
    ref: string,
    signal: AbortSignal,
  ): Promise<SessionHistory>;
  listInbox?(ref: string, signal: AbortSignal): Promise<ProviderInboxItem[]>;
  updateInbox?(
    ref: string,
    inboxID: string,
    delivery: SendDelivery,
    signal: AbortSignal,
  ): Promise<void>;
  deleteInbox?(ref: string, inboxID: string, signal: AbortSignal): Promise<void>;
  listAttention?(directories: string[], signal: AbortSignal): Promise<Attention[]>;
  actOnAttention?(
    id: string,
    action: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<void>;
  /** Running provider shell commands for the given project locations. */
  listShells?(
    query: ProviderShellQuery,
    signal: AbortSignal,
  ): Promise<Shell[]>;
  /** One page of a shell's retained output. */
  shellOutput?(
    id: string,
    query: ProviderShellOutputQuery,
    signal: AbortSignal,
  ): Promise<ShellOutput>;
  /** Terminate and remove a shell command. */
  removeShell?(
    id: string,
    query: ProviderShellStopQuery,
    signal: AbortSignal,
  ): Promise<void>;
  getOptions?(signal: AbortSignal): Promise<ProviderOptions>;
  setSessionOptions?(
    ref: string,
    input: SessionSelectionInput,
    signal: AbortSignal,
  ): Promise<void>;
  markRead?(ref: string, signal: AbortSignal): Promise<void>;
  renameSession?(ref: string, title: string, signal: AbortSignal): Promise<Session>;
  /** Delete the session and its child sessions at the provider. */
  deleteSession?(ref: string, signal: AbortSignal): Promise<void>;
  /** Edit a user message as an in-chat sibling and regenerate the answer. */
  editMessage?(
    ref: string,
    input: EditMessageInput,
    signal: AbortSignal,
  ): Promise<SendResult>;
  /** Move the session to another project directory, keeping its transcript. */
  moveSession?(
    ref: string,
    input: SessionMoveInput,
    signal: AbortSignal,
  ): Promise<Session>;
  /**
   * Whether the session's working directory still resolves, plus the
   * destinations a move may offer when it does not.
   */
  workspaceStatus?(
    ref: string,
    signal: AbortSignal,
  ): Promise<SessionWorkspace | undefined>;
  readResource?(
    url: string,
    signal: AbortSignal,
    options?: ProviderResourceOptions,
  ): Promise<ProviderResource>;
  /** Streaming media path; falls back to `readResource` when absent. */
  openResource?(
    url: string,
    signal: AbortSignal,
    options?: ProviderResourceOptions,
  ): Promise<ProviderResourceOpen>;
  readFile?(
    input: ProviderFileRequest,
    signal: AbortSignal,
  ): Promise<ProviderResource>;
  /** Provider roots a session may preview, including project worktrees. */
  fileRoots?(ref: string, signal: AbortSignal): Promise<string[]>;
  /** Paths relative to the search directory whose filename matches the query. */
  findFiles?(
    input: ProviderFileSearchRequest,
    signal: AbortSignal,
  ): Promise<string[]>;
  /** Streaming file path; falls back to `readFile` when absent. */
  openFile?(
    input: ProviderFileRequest,
    signal: AbortSignal,
  ): Promise<ProviderResourceOpen>;
  subscribe?(
    onEvent: (event: ProviderEvent) => void,
    signal: AbortSignal,
  ): Promise<() => void>;
}

export const emptyCapabilities: ProviderCapabilities = {
  list: false,
  read: false,
  send: false,
  steer: false,
  queue: false,
  create: false,
  stream: false,
  interrupt: false,
  compact: false,
  permissions: false,
  forms: false,
  attachments: false,
  attach: false,
  files: false,
  branches: false,
  fork: false,
  retry: false,
  undo: false,
  redo: false,
  branchEdit: false,
  move: false,
  restoreFiles: false,
  shells: false,
  search: false,
  options: false,
  directory: false,
  markRead: false,
  rename: false,
  delete: false,
};
