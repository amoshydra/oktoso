/**
 * Public provider adapter SDK.
 *
 * An adapter is the only place provider-specific HTTP lives. The hub depends
 * on this contract and on capability flags, never on a provider type.
 *
 * Adding a provider:
 * 1. implement `ProviderAdapter`;
 * 2. declare every capability honestly;
 * 3. pass `assertProviderConformance` against a fixture server;
 * 4. document the endpoints and mapping in `docs/provider-adapters.md`.
 */
export type {
  ProviderAdapter,
  ProviderAttachment,
  ProviderEvent,
  ProviderFileRequest,
  ProviderFileSearchRequest,
  ProviderInboxItem,
  ProviderResource,
  ProviderResourceOpen,
  ProviderResourceOptions,
  ProviderSendInput,
  ProviderShellOutputQuery,
  ProviderShellQuery,
  ProviderShellStopQuery,
  ProviderSyntheticInput,
} from "./types";
export { emptyCapabilities } from "./types";
export { ProviderError, isProviderError } from "./errors";
export { decodeOffsetCursor, encodeOffsetCursor } from "./http/cursor";
export { readSse, type SseMessage } from "./http/sse";
export {
  assertProviderConformance,
  checkAdapterShape,
  type ProviderConformanceOptions,
} from "./conformance";
