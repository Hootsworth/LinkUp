const LinkProtocol = (() => {
  function code() {
    const value = new Uint32Array(1);
    do crypto.getRandomValues(value); while (value[0] >= Math.floor(2 ** 32 / 900000000) * 900000000);
    return String(100000000 + value[0] % 900000000);
  }

  const words = ("crane yellow sunset ocean breeze mountain forest river glacier desert cactus canyon meadow valley spring autumn winter summer canopy pebble shadow light aurora comet galaxy nebula planet crater crescent horizon summit tundra island lagoon harbor anchor compass beacon voyage safari maple pine glass oak amber cloud morning velvet delta cedar hail silver coral plum jade indigo green rose flame opal ivory birch blue stone ember rain sand grass swift robin elm golden atlas cedarwood moss mint trail hill fern solar willow grove raven pearl wave brook cave sky field lake reed shell coralwood moon dawn dove frost iris lotus polar pond pinecone ash flint beach apple leaf peach snow fox bear lion wind bell orchid echo thorn linen rust quiet tide arch bay star dawnlight dune sun kite sail copper violet owl falcon").split(" ");
  function phrase() {
    const ids = crypto.getRandomValues(new Uint16Array(4));
    return Array.from(ids, id => words[Math.floor(id * words.length / 65536)]).join("-");
  }

  function endpoint(value) {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || !(url.protocol === "wss:" || (local && url.protocol === "ws:")))
      throw Error("Use a secure wss:// server or ws://localhost for development.");
    return url.href;
  }

  function fingerprint(description) {
    const lines = description.sdp.split(/\r?\n/).filter(line => /^a=fingerprint:/i.test(line));
    if (new Set(lines).size !== 1 || !/^a=fingerprint:sha-256 ([a-f\d]{2}:){31}[a-f\d]{2}$/i.test(lines[0]))
      throw Error("Invalid device fingerprint");
    return lines[0].split(" ")[1].toUpperCase();
  }

  function contentRect(rect, width, height) {
    if (!width || !height) return rect;
    const scale = Math.min(rect.width / width, rect.height / height);
    return {
      width: width * scale, height: height * scale,
      left: rect.left + (rect.width - width * scale) / 2,
      top: rect.top + (rect.height - height * scale) / 2
    };
  }

  function key(code) {
    if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3);
    if (/^Digit\d$/.test(code)) return code.charCodeAt(5);
    if (/^F([1-9]|1[0-2])$/.test(code)) return Number(code.slice(1)) + 111;
    return ({
      Backspace:8, Tab:9, Enter:13, NumpadEnter:13, ShiftLeft:16, ShiftRight:16,
      ControlLeft:17, ControlRight:17, AltLeft:18, AltRight:18, Escape:27, Space:32,
      PageUp:33, PageDown:34, End:35, Home:36, ArrowLeft:37, ArrowUp:38,
      ArrowRight:39, ArrowDown:40, Insert:45, Delete:46, MetaLeft:91, MetaRight:92,
      Semicolon:186, Equal:187, Comma:188, Minus:189, Period:190, Slash:191,
      Backquote:192, BracketLeft:219, Backslash:220, BracketRight:221, Quote:222
    })[code];
  }
  function relayServers(servers) {
    if (!Array.isArray(servers)) return [];
    return servers.slice(0, 4).flatMap(server => {
      if (![server?.username, server?.credential].every(v => typeof v === "string" && v && v.length <= 1024)) return [];
      const urls = [server.urls].flat().slice(0, 8).filter(url =>
        typeof url === "string" && /^turns?:[a-z0-9.-]+:\d{1,5}(\?transport=(udp|tcp))?$/i.test(url) &&
        !url.includes(":53?") && !url.endsWith(":53"));
      return urls.length ? [{ urls, username: server.username, credential: server.credential }] : [];
    });
  }

  return { relayServers, code, phrase, endpoint, fingerprint, contentRect, key };
})();
if (typeof module !== "undefined") module.exports = LinkProtocol;
