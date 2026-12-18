import { route } from "./router.mjs";

export default {
  fetch(request, env) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("WebSocket required", { status: 426 });
    return env.HUB.get(env.HUB.idFromName("linkup-v1")).fetch(request);
  }
};

export class Hub {
  constructor(ctx) {
    this.ctx = ctx;
    this.clients = new Map();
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
    route(ws, raw, {
      read: socket => socket.deserializeAttachment(),
      write: (socket, state) => {
        socket.serializeAttachment(state);
        this.clients.set(state.id, socket);
      },
      find: id => this.clients.get(id),
      allow: ip => {
        const minute = Math.floor(Date.now() / 60000);
        const sql = this.ctx.storage.sql;
        sql.exec("CREATE TABLE IF NOT EXISTS attempts (ip TEXT PRIMARY KEY, minute INTEGER, n INTEGER)");
        sql.exec("DELETE FROM attempts WHERE minute < ?", minute);
        const [row] = sql.exec("INSERT INTO attempts VALUES (?, ?, 1) ON CONFLICT(ip) DO UPDATE SET n=n+1 RETURNING n", ip, minute);
        return row.n <= 24;
      }
    });
  }
  webSocketClose(ws, code, reason) {
    const id = ws.deserializeAttachment()?.id;
    if (this.clients.get(id) === ws) this.clients.delete(id);
    ws.close(code === 1000 ? 1000 : 1001, reason);
  }
  webSocketError(ws) { this.webSocketClose(ws, 1001, ""); }
}
