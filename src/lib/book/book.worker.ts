/// <reference lib="webworker" />
/**
 * Order book Worker entry point. All the logic is in book-worker-host.ts (unit-tested);
 * this file only connects it to the Worker's message port.
 */
import type { ToWorker } from "./book-protocol";
import { BOOK_DEEP_LEVELS, BOOK_VISIBLE_LEVELS } from "./book-state";
import { createBookWorkerHost } from "./book-worker-host";

declare const self: DedicatedWorkerGlobalScope;

const handle = createBookWorkerHost((msg, transfer) => self.postMessage(msg, transfer ?? []), {
  visibleLevels: BOOK_VISIBLE_LEVELS,
  deepLevels: BOOK_DEEP_LEVELS,
});

self.onmessage = (event: MessageEvent<ToWorker>) => handle(event.data);
