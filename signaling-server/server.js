const { WebSocketServer } = require("ws");

async function start(port = 8080, host = "127.0.0.1", relay = null) {
  const { route } = await import("./router.mjs");
  const server = new WebSocketServer({ port, host, maxPayload: 65536 });
  const clients = new Map();
  const counts = new Map();
  const timer = setInterval(() => counts.clear(), 60000);
  server.on("close", () => clearInterval(timer));
  const adapter = {
    relay,
    read: ws => ws.state,
    write(ws, state) {
      ws.state = state;
      clients.set(state.id, ws);
    },
    find: id => clients.get(id),
    allow(ip) {
      counts.set(ip, (counts.get(ip) || 0) + 1);
      return counts.get(ip) <= 24;
    }
  };
  server.on("connection", (ws, request) => {
    ws.state = { ip: request.socket.remoteAddress };
    ws.on("error", () => ws.terminate());
    ws.on("message", (msg, binary) => {
      if (binary) return ws.close(1003);
      route(ws, msg.toString(), adapter);
    });
    ws.on("close", () => {
      if (clients.get(ws.state.id) === ws) clients.delete(ws.state.id);
    });
  });
  return server;
}
module.exports = { start };
if (require.main === module) start(Number(process.env.PORT || 8080));
