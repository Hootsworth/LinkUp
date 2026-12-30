import { relayProvider } from "./relay.mjs";
import { route } from "./router.mjs";

export default {
  fetch(request, env) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    return env.HUB.get(env.HUB.idFromName("linkup-v1")).fetch(request);
  }
};

export class Hub {
  constructor(ctx, env) {
    this.issue = relayProvider(env);
    this.ctx = ctx;
    this.clients = new Map();
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS attempts (ip TEXT PRIMARY KEY, minute INTEGER, n INTEGER)");
    this.lastMinute = 0;
    for (const ws of ctx.getWebSockets()) {
      const id = ws.deserializeAttachment()?.id;
      if (id) this.clients.set(id, ws);
    }
  }
  fetch(request) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ip: request.headers.get("CF-Connecting-IP") });
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, raw) {
    const count = key => {
      const minute = Math.floor(Date.now() / 60000);
      const sql = this.sql;
      if (minute !== this.lastMinute) {
        sql.exec("DELETE FROM attempts WHERE minute < ?", minute);
        this.lastMinute = minute;
      }
      const [row] = sql.exec("INSERT INTO attempts VALUES (?, ?, 1) ON CONFLICT(ip) DO UPDATE SET n=n+1 RETURNING n", key, minute);
      return row.n;
    };
    return route(ws, raw, {
      read: socket => socket.deserializeAttachment(),
      write: (socket, state) => {
        socket.serializeAttachment(state);
        this.clients.set(state.id, socket);
      },
      find: id => this.clients.get(id),
      allow: ip => count(ip) <= 24,
      relay: this.issue && (ip => {
        if (!ip || count("relay:" + ip) > 8 || count("relay:global") > 120) return [];
        return this.issue(ip);
      })
    });
  }
  webSocketClose(ws, code, reason) {
    const id = ws.deserializeAttachment()?.id;
    if (this.clients.get(id) === ws) this.clients.delete(id);
    ws.close(1000);
  }
  webSocketError(ws) { this.webSocketClose(ws, 1001, ""); }
}
