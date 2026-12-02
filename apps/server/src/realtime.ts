import type { ServerEvent } from "@aislo/shared";
import type { WebSocket } from "ws";

/**
 * Verteilt Änderungen an alle offenen Verbindungen eines Haushalts.
 * Ein Prozess reicht für ein paar Familien; für mehrere Instanzen würde
 * man hier Postgres LISTEN/NOTIFY einhängen.
 */
export class Realtime {
  private readonly sockets = new Map<string, Set<WebSocket>>();

  add(householdId: string, socket: WebSocket) {
    let set = this.sockets.get(householdId);
    if (!set) this.sockets.set(householdId, (set = new Set()));
    set.add(socket);
    socket.on("close", () => {
      set.delete(socket);
      if (set.size === 0) this.sockets.delete(householdId);
    });
  }

  publish(householdId: string, event: ServerEvent) {
    const payload = JSON.stringify(event);
    for (const socket of this.sockets.get(householdId) ?? []) {
      if (socket.readyState === socket.OPEN) socket.send(payload);
    }
  }

  connectionCount(householdId: string): number {
    return this.sockets.get(householdId)?.size ?? 0;
  }

  closeAll() {
    for (const set of this.sockets.values()) for (const s of set) s.close(1001, "server shutdown");
    this.sockets.clear();
  }
}
