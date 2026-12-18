const test = require("node:test");
const assert = require("node:assert/strict");
const protocol = require("../src/protocol");

test("codes, endpoint restrictions, and verification", () => {
  for (let i = 0; i < 1000; i++) assert.match(protocol.code(), /^[1-9]\d{5}$/);
  assert.throws(() => protocol.endpoint("ws://example.com"));
  assert.throws(() => protocol.endpoint("wss://foo:pwd@example.com"));
  assert.equal(protocol.endpoint("ws://localhost:8080"), "ws://localhost:8080/");
  assert.equal(protocol.endpoint("wss://example.com"), "wss://example.com/");
  const fp = "AB:".repeat(31) + "CD";
  const line = "a=fingerprint:sha-256 " + fp + "\r\n";
  assert.equal(protocol.fingerprint({sdp:line.repeat(2)}), fp);
  assert.throws(() => protocol.fingerprint({sdp:line + line.replace("CD","AA")}));
  assert.throws(() => protocol.fingerprint({sdp:""}));
});

test("content bounds exclude black bars and physical keys map consistently", () => {
  const square = {left:10,top:20,width:400,height:400};
  assert.deepEqual(protocol.contentRect(square,800,400),{left:10,top:120,width:400,height:200});
  assert.deepEqual(protocol.contentRect(square,400,800),{left:110,top:20,width:200,height:400});
  assert.equal(protocol.key("KeyA"),65);
  assert.equal(protocol.key("Digit9"),57);
  assert.equal(protocol.key("F12"),123);
  assert.equal(protocol.key("Unidentified"),undefined);
});

test("router refuses duplicate ids, unauthenticated signaling, unsolicited answers and excess offers", async () => {
  const {route} = await import("../signaling-server/router.mjs");
  const byId = new Map();
  const adapter = {
    read: ws => ws.state,
    write(ws,state) { ws.state = state; byId.set(state.id,ws); },
    find: id => byId.get(id),
    allow: () => true
  };
  const socket = () => ({state:{ip:"local"}, send(raw) { this.last = JSON.parse(raw); }});
  const host = socket(), viewer = socket(), other = socket();
  const call = (ws,msg) => route(ws,JSON.stringify(msg),adapter);
  const id = "client_" + "a".repeat(32);
  call(host,{type:"register",id:"123456"});
  call(other,{type:"register",id:"123456"});
  assert.equal(other.last.type,"error");
  assert.equal(byId.get("123456"),host);
  const offer = {type:"signal",target:"123456",data:{sdp:{type:"offer",sdp:"example"}}};
  call(other,offer);
  assert.equal(other.last.message,"Register first");
  call(viewer,{type:"register",id});
  call(host,{type:"signal",target:id,data:{rejected:true}});
  assert.equal(host.last.message,"No matching request");
  call(viewer,offer);
  assert.equal(host.last.sender,id);
  adapter.allow = () => false;
  call(other,{type:"register",id:"654321"});
  assert.match(other.last.message,/Too many/);
  assert.equal(byId.has("654321"), false);
  call(viewer,offer);
  assert.match(viewer.last.message,/Too many/);
});

test("word pairing codes are valid on both signaling adapters", async () => {
  const { hostId } = await import("../signaling-server/router.mjs");
  for (let i=0; i<1000; i++) assert.ok(hostId.test(protocol.phrase()));
  assert.ok(hostId.test("crane-yellow-sunset"));
  assert.equal(hostId.test("one-two"), false);
});
