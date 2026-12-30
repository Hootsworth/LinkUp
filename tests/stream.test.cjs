const test = require("node:test");
const assert = require("node:assert/strict");
const {measure, adapt, limits, valid} = require("../src/stream.js");

test("profile ceilings, bandwidth sharing and idle savings", () => {
  assert.equal(valid("__proto__"), false);
  assert.deepEqual(limits("smooth", 0, 2160, 0), {
    maxFramerate:60, maxBitrate:8000000, scaleResolutionDownBy:2
  });
  assert.equal(limits("sharp", 0, 2160, 0).scaleResolutionDownBy, 1);
  assert.equal(limits("saver", 0, 1080, 0).scaleResolutionDownBy, 1.5);
  assert.equal(limits("balanced", 0, 1080, 2000000, .5).maxBitrate, 820000);
  assert.equal(limits("balanced", 0, 1080, 0, 1, true).maxFramerate, 8);
  assert.equal(limits("smooth", 3, 1080, 0).maxFramerate, 10);
});

test("adaptation responds to congestion immediately and recovers gradually", () => {
  const initial = {level:0,healthy:0};
  for (const metric of [{rtt:230},{loss:7},{jitter:60},{dropped:14},{available:1100000},{encode:60}]) {
    assert.equal(adapt(initial,metric).level, 2);
  }
  let state = adapt(initial, {loss:19});
  for (const expected of [3,3,2,2,2,1,1,1,0]) {
    state = adapt(state,{});
    assert.equal(state.level,expected);
  }
});

test("selected ICE path and per-interval stats exclude previous losses", () => {
  const before = new Map([["video",{id:"video", timestamp:1000,packetsReceived:50,packetsLost:30,framesDecoded:10,bytesReceived:150}]]);
  const sample = measure(new Map([
    ["transport",{type:"transport", selectedCandidatePairId:"live"}],
    ["live",{type:"candidate-pair",remoteCandidateId:"relay",currentRoundTripTime:.071}],
    ["unused",{type:"candidate-pair",nominated:true,state:"succeeded",currentRoundTripTime:1}],
    ["relay",{candidateType:"relay"}],
    ["codec",{mimeType:"video/H264"}],
    ["video",{id:"video", type:"inbound-rtp", kind:"video",codecId:"codec",timestamp:3000,
      packetsReceived:148,packetsLost:32,bytesReceived:250150,framesDecoded:70,jitter:.012}]
  ]),before);
  assert.equal(sample.path,"Relay");
  assert.equal(sample.loss,2);
  assert.equal(sample.bitrate,1000000);
  assert.equal(sample.videos[0].fps,30);
  assert.equal(sample.videos[0].codec,"H264");
  assert.equal(sample.rtt,71);
  assert.equal(sample.jitter,12);
});

test("encoding time uses frame deltas and reports CPU limits", () => {
  const previous = new Map([["v",{id:"v",framesEncoded:30,totalEncodeTime:1}]]);
  const sample = measure(new Map([["v",{id:"v",kind:"video",type:"outbound-rtp",
    framesEncoded:50,totalEncodeTime:1.4,qualityLimitationReason:"cpu"}]]), previous);
  assert.equal(sample.encode,20);
  assert.equal(sample.cpu,true);
});

test("distinguish local candidates from public direct routes", () => {
  const stats = new Map([
    ["transport", {type:"transport", selectedCandidatePairId:"pair"}],
    ["pair", {localCandidateId:"local", remoteCandidateId:"remote"}],
    ["local", {candidateType:"host", address:"192.168.1.23"}],
    ["remote", {candidateType:"host", address:"host.local"}]
  ]);
  assert.equal(measure(stats).path, "LAN");
  stats.set("remote", {candidateType:"srflx", address:"203.0.113.21"});
  assert.equal(measure(stats).path, "Direct");
});

test("distance alone does not reduce quality and a route change resets the delay baseline", () => {
  let state = {level:0, healthy:0};
  for (const rtt of [310, 325, 300, 335]) {
    state = adapt(state, {pairId:"A", rtt});
    assert.equal(state.level, 0);
  }
  assert.equal(adapt(state,{pairId:"A", rtt:540}).level, 2);
  assert.equal(adapt(state,{pairId:"B", rtt:540}).level, 0);
  assert.equal(adapt(state,{pairId:"A", rtt:310, loss:15}).level, 3);
});
