// Stateless WebRTC calculations shared by the viewer, host and tests.
const LinkStream = (() => {
  const profiles = {
    saver:    { height: 720,  fps: 18, bitrate: 1_500_000, hint: "detail" },
    balanced: { height: 1080, fps: 30, bitrate: 4_000_000, hint: "detail" },
    smooth:   { height: 1080, fps: 60, bitrate: 8_000_000, hint: "motion" },
    sharp:    { height: 4320, fps: 30, bitrate: 12_000_000, hint: "text" }
  };
  function valid(name) { return typeof name === "string" && Object.hasOwn(profiles, name); }

  // Back off promptly. Recover one step after three consecutive healthy samples.
  function adapt(state, { pairId, rtt, loss, jitter, dropped, available, encode, cpu }) {
    // Propagation delay on a distant route is normal. React to extra queueing
    // above that route's minimum RTT, resetting when ICE changes paths.
    let baseline = pairId && pairId === state.pairId ? state.baseline : 0;
    if (pairId && rtt > 0) {
      baseline = Math.min(baseline || rtt, rtt);
      rtt -= baseline;
    }
    const route = { pairId, baseline };
    let target = 0;
    if (rtt > 120 || jitter > 25 || loss > 2 || dropped > 5 || encode > 25 || cpu || (available > 0 && available < 3000000)) target = 1;
    if (rtt > 220 || jitter > 55 || loss > 6 || dropped > 12 || encode > 45 || (available > 0 && available < 1300000)) target = 2;
    if (rtt > 400 || jitter > 100 || loss > 12 || dropped > 25 || (available > 0 && available < 600000)) target = 3;
    if (target >= state.level) return { ...route, level: target, healthy: 0 };
    if (state.healthy >= 2) return { ...route, level: state.level - 1, healthy: 0 };
    return { ...route, level: state.level, healthy: state.healthy + 1 };
  }

  function limits(name, level, height, available, share = 1, idle = false) {
    const p = profiles[valid(name) ? name : "balanced"];
    const cap = Math.min(p.bitrate, [Infinity, 2600000, 1200000, 500000][level],
      available > 0 ? available * .82 : Infinity);
    const targetHeight = Math.min(p.height, [Infinity, 900, 720, 480][level]);
    return {
      maxBitrate: Math.max(100000, Math.floor(cap * share)),
      maxFramerate: Math.min(p.fps, [60, 30, 18, 10][level], idle ? 8 : 60),
      scaleResolutionDownBy: Math.max(1, (height || targetHeight) / targetHeight)
    };
  }

  function selectedPair(stats) {
    const all = [...stats.values()];
    const transport = all.find(s => s.type === "transport" && s.selectedCandidatePairId);
    return stats.get(transport?.selectedCandidatePairId) ||
      all.find(s => s.type === "candidate-pair" && s.nominated && s.state === "succeeded");
  }

  function delta(current, previous, key) {
    if (!previous || previous.id !== current.id) return 0;
    return Math.max(0, (current[key] || 0) - (previous[key] || 0));
  }

  function measure(stats, previous = new Map()) {
    const pair = selectedPair(stats);
    const candidates = pair ? [pair.localCandidateId, pair.remoteCandidateId].map(id => stats.get(id)) : [];
    let path = pair ? "Direct" : "Connecting";
    if (candidates.some(c => c?.candidateType === "relay")) path = "Relay";
    else if (pair && candidates.every(c => c?.candidateType === "host" &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.|f[cd][0-9a-f]{2}:|fe80:|::1$|.+\.local$)/i.test(c.address || c.ip))) path = "LAN";
    const result = {
      path, pairId: pair?.id,
      rtt: Math.round((pair?.currentRoundTripTime || 0) * 1000),
      available: pair?.availableOutgoingBitrate || 0,
      jitter: 0, bitrate: 0, loss: 0, dropped: 0, encode: 0, cpu: false, videos: []
    };
    let received = 0, lost = 0, dropped = 0, decoded = 0;
    for (const report of stats.values()) {
      if ((report.kind || report.mediaType) !== "video") continue;
      const prev = previous.get(report.id);
      const diff = key => delta(report, prev, key);
      if (report.type === "inbound-rtp") {
        const ms = diff("timestamp");
        received += diff("packetsReceived");
        lost += diff("packetsLost");
        dropped += diff("framesDropped");
        decoded += diff("framesDecoded");
        result.jitter = Math.max(result.jitter, Math.round((report.jitter || 0) * 1000));
        if (ms) result.bitrate += diff("bytesReceived") * 8000 / ms;
        result.videos.push({
          mid: report.mid, width: report.frameWidth, height: report.frameHeight,
          codec: stats.get(report.codecId)?.mimeType?.split("/")[1],
          fps: ms ? Math.round(diff("framesDecoded") * 1000 / ms) : report.framesPerSecond
        });
      }
      if (report.type === "outbound-rtp") {
        const frames = diff("framesEncoded");
        if (frames) result.encode = Math.max(result.encode, Math.round(diff("totalEncodeTime") * 1000 / frames));
        if (report.qualityLimitationReason === "cpu") result.cpu = true;
        if (report.powerEfficientEncoder !== undefined) result.hardware = report.powerEfficientEncoder;
      }
    }
    result.loss = 100 * lost / Math.max(1, received + lost);
    result.dropped = 100 * dropped / Math.max(1, decoded + dropped);
    return result;
  }

  return { profiles, valid, adapt, measure, limits };
})();
if (typeof module !== "undefined") module.exports = LinkStream;
