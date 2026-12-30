export type { PlatformCapabilities } from "./capabilities.ts";
export type * from "./clipboard.ts";
export { type ClockPort, systemClock } from "./clock.ts";
export { createEmitter } from "./emitter.ts";
export { createFakeClipboard, type FakeClipboard } from "./fake/clipboard.ts";
export {
  createFakeFile,
  createFakeFiles,
  createFakeHotkeys,
  createFakeScanner,
  createFakeSelection,
  createFakeShareIntake,
  type FakeFile,
  type FakeFiles,
  type FakeHotkeys,
  type FakeSelection,
  type FakeShareIntake,
} from "./fake/input.ts";
export { createFakeDatabase, createFakeSecureStore, type FakeDatabase } from "./fake/storage.ts";
export {
  createFakeLifecycle,
  createFakeNotifications,
  createFakeUpdater,
  type FakeLifecycle,
  type FakeNotifications,
} from "./fake/system.ts";
export type * from "./input.ts";
export {
  createWebTransport,
  type SocketListener,
  type TransportError,
  type TransportPort,
  type TransportRequest,
  type TransportResponse,
  type TransportSocket,
} from "./network.ts";
export type * from "./storage.ts";
export type * from "./system.ts";
