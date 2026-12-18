// Both adapters implement the same bounded, one-offer/one-answer protocol.
export const hostId = /^(?:[1-9]\d{5}|[a-z]{2,10}(?:-[a-z]{2,10}){2})$/;
const viewerId = /^client_[a-f0-9]{32}$/;
export const send = (socket, data) => socket.send(JSON.stringify(data));

export function route(socket, raw, { read, write, find, allow }) {
  const fail = message => send(socket, { type: "error", message });
  if (typeof raw !== "string" || raw.length > 65536) return socket.close(1009);
  let msg;
  try { msg = JSON.parse(raw); } catch { return socket.close(1007); }
  const state = read(socket);
  if (!state || !msg || typeof msg !== "object") return socket.close(1008);
  if (msg.type === "register") {
    if (state.id || typeof msg.id !== "string" || !(hostId.test(msg.id) || viewerId.test(msg.id)))
      return fail("Invalid registration");
    if (!allow(state.ip)) return fail("Too many attempts. Try again in a minute.");
    if (find(msg.id)) return fail("Code in use");
    write(socket, { ...state, id: msg.id });
    return send(socket, { type: "registered", id: msg.id });
  }
  if (!state.id || msg.type !== "signal" || typeof msg.target !== "string")
    return fail("Register first");
  const host = hostId.test(state.id);
  if (!(host ? viewerId : hostId).test(msg.target)) return fail("Invalid target");
  const data = msg.data;
  if (!(host && data?.rejected === true) &&
      (data?.sdp?.type !== (host ? "answer" : "offer") || typeof data.sdp.sdp !== "string"))
    return fail("Invalid description");
  if (!allow(state.ip)) return fail("Too many attempts. Try again in a minute.");
  const peer = find(msg.target);
  if (!peer) return fail("Device unavailable");
  const other = read(peer);
  if (host && other.target !== state.id) return fail("No matching request");
  if (!host) write(socket, { ...state, target: msg.target });
  send(peer, { type: "signal", sender: state.id, data });
}
