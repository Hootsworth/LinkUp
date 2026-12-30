async function temporaryServers(request, url, token, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await request(url, {
      method: "POST", signal: controller.signal, redirect: "manual",
      headers: { ...headers, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 3600 })
    });
    if (!response.ok) {
      console.warn("Relay provider HTTP status", response.status);
      return [];
    }
    const { iceServers } = await response.json();
    return iceServers.filter(s => s?.username && s.credential && Array.isArray(s.urls))
      .map(({ urls, username, credential }) => ({ urls, username, credential }));
  } finally {
    clearTimeout(timer);
  }
}

export function relayProvider(env, request = fetch) {
  // A TURN login is visible to peers. Only issue temporary credentials.
  const { TURNIX_API_TOKEN: turnix, TURN_KEY_ID: key, TURN_KEY_API_TOKEN: token } = env;
  if (turnix) return async ip => {
    const servers = await temporaryServers(request, "https://turnix.io/api/v1/credentials/ice",
      turnix, ip ? { "X-TURN-CLIENT-IP": ip } : {}).catch(error => {
        console.warn("Relay provider request failed", error.name);
        return [];
      });
    // WebRTC implementations may reject the entire config for TURNS/UDP.
    const extra = servers.map(server => ({
      ...server,
      urls: server.urls.filter(url =>
        /^turns:[a-z0-9.-]+\.turnix\.io:443\?transport=tcp$/i.test(url) ||
        (/^turn:[a-z0-9.-]+\.turnix\.io:3478\?transport=(tcp|udp)$/i.test(url)))
    })).filter(server => server.urls.length);
    if (servers.length && !extra.length) console.warn("No compatible Turnix transports");
    return extra;
  };
  if (!key || !token) return null;
  return () => temporaryServers(request,
    "https://rtc.live.cloudflare.com/v1/turn/keys/" + encodeURIComponent(key) + "/credentials/generate-ice-servers",
    token);
}
