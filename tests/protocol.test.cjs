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

test("temporary relay credentials stay separate from signaling and are bounded per pairing", async () => {
  const { route } = await import("../signaling-server/router.mjs");
  const peers = new Map();
  let issued = 0;
  const adapter = {
    read: ws => ws.state,
    write(ws,state) { ws.state = state; peers.set(state.id,ws); },
    find: id => peers.get(id), allow: () => true,
    relay: () => [{ username:"user", credential:String(++issued), urls:["turn:example.com:3478"] }]
  };
  const socket = () => ({state:{ip:"local"}, send(raw) { this.last = JSON.parse(raw); }});
  const host = socket(), viewer = socket();
  const call = (ws,msg) => route(ws,JSON.stringify(msg),adapter);
  const id = "client_" + "a".repeat(32);
  call(host,{type:"register",id:"123456"});
  call(viewer,{type:"register",id});
  assert.equal(viewer.last.relay,true);
  await call(viewer,{type:"relay",target:"987654"});
  await call(host,{type:"relay",target:id});
  assert.equal(issued,0);
  await call(viewer,{type:"relay",target:"123456"});
  assert.equal(viewer.last.iceServers[0].credential,"1");
  await call(viewer,{type:"relay",target:"123456"});
  assert.deepEqual(viewer.last.iceServers,[]);
  call(viewer,{type:"signal",target:"123456",data:{sdp:{type:"offer",sdp:"test"}}});
  assert.equal(host.last.type,"signal");
  assert.ok(!JSON.stringify(host.last).includes("credential"));
  await call(host,{type:"relay",target:id});
  assert.equal(host.last.iceServers[0].credential,"2");
  assert.ok(!JSON.stringify(viewer.state).includes("credential"));
});

test("relay provider filters STUN, keeps transports and handles service failure", async () => {
  const { relayProvider } = await import("../signaling-server/relay.mjs");
  assert.equal(relayProvider({}),null);
  const env = { TURN_KEY_ID:"test", TURN_KEY_API_TOKEN:"private" };
  const urls = ["turn:turn.cloudflare.com:3478?transport=udp","turn:turn.cloudflare.com:80?transport=tcp","turns:turn.cloudflare.com:443?transport=tcp"];
  const issue = relayProvider(env,async (url,options) => {
    assert.equal(options.headers.Authorization,"Bearer private");
    assert.equal(JSON.parse(options.body).ttl,3600);
    return {ok:true,json:async () => ({iceServers:[{urls:["stun:test:3478"]},
      {username:"temp",credential:"short",urls:[...urls,"https://invalid","turn:example.org:53"]}]})};
  });
  assert.deepEqual(protocol.relayServers(await issue()),[{username:"temp",credential:"short",urls}]);
  assert.deepEqual(await relayProvider(env,async()=>({ok:false}))(),[]);
  assert.deepEqual(protocol.relayServers([null,{},false]),[]);
});

test("free relay mix isolates tokens and keeps ExpressTURN during Turnix outages", async () => {
  const { relayProvider } = await import("../signaling-server/relay.mjs");
  const env = { EXPRESS_TURN_HOST:"free.expressturn.com", EXPRESS_TURN_USER:"dedicated",
    EXPRESS_TURN_PASSWORD:"relay-only", TURNIX_API_TOKEN:"private",
    TURN_KEY_ID:"unused", TURN_KEY_API_TOKEN:"unused" };
  const urls = ["turn:us-west.turnix.io:3478?transport=udp",
    "turns:us-west.turnix.io:443?transport=tcp","turns:us-west.turnix.io:443?transport=udp"];
  let sent;
  const request = async (url,options) => {
    sent = {url,headers:options.headers,redirect:options.redirect};
    return {ok:true,json:async () => ({iceServers:[{urls,username:"temp",credential:"short"}]})};
  };
  const servers = await relayProvider(env,request)("192.0.2.1");
  assert.equal(sent.redirect, "manual");
  assert.equal(sent.url,"https://turnix.io/api/v1/credentials/ice");
  assert.equal(sent.headers.Authorization,"Bearer private");
  assert.equal(sent.headers["X-TURN-CLIENT-IP"],"192.0.2.1");
  assert.deepEqual(servers[0].urls,["turn:free.expressturn.com:3478?transport=udp","turn:free.expressturn.com:3478?transport=tcp"]);
  assert.deepEqual(servers[1].urls,[urls[1]]);
  assert.deepEqual(protocol.relayServers(servers),servers);
  assert.ok(!JSON.stringify(servers).includes("private"));
  assert.deepEqual(await relayProvider(env,async()=>{throw Error("offline")})(),[servers[0]]);
  assert.deepEqual((await relayProvider({TURNIX_API_TOKEN:"private"},request)())[0].urls,urls.slice(0,2));
  assert.equal(relayProvider({EXPRESS_TURN_HOST:"free.expressturn.com"}),null);
});
