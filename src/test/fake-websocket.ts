import type { WebSocketLike } from "@/lib/net/reconnecting-socket";

/**
 * Test helper: a WebSocket that never touches the network. Tests trigger server-side events
 * by hand (open, message, close) and inspect what the client sent.
 */
export class FakeWebSocket implements WebSocketLike {
  readyState = 0; // CONNECTING
  onopen: WebSocketLike["onopen"] = null;
  onmessage: WebSocketLike["onmessage"] = null;
  onclose: WebSocketLike["onclose"] = null;
  onerror: WebSocketLike["onerror"] = null;
  sent: string[] = [];
  closeCalls = 0;

  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closeCalls++;
    this.readyState = 3;
  }

  /** Sent messages parsed as JSON. */
  sentJson(): unknown[] {
    return this.sent.map((s) => JSON.parse(s));
  }

  // ── Server-side events ──
  serverOpen() {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }
  serverMessage(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
  serverJson(payload: unknown) {
    this.serverMessage(JSON.stringify(payload));
  }
  serverClose() {
    this.readyState = 3;
    this.onerror?.(new Event("error"));
    this.onclose?.({} as CloseEvent);
  }
}
