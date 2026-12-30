// ExpressTURN Free only supports reusable TURN logins. This must be a
// dedicated relay login, never the account password or a provider API key.
function expressServers(env) {
  const { EXPRESS_TURN_HOST: host, EXPRESS_TURN_USER: username, EXPRESS_TURN_PASSWORD: credential } = env;
  if (!username || !credential || !/^[a-z0-9.-]+\.expressturn\.com$/i.test(host)) return [];
  return [{
    urls: ["udp", "tcp"].map(transport => "turn:" + host + ":3478?transport=" + transport),
    username, credential
  }];
}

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
  const primary = expressServers(env);
  const { TURNIX_API_TOKEN: turnix, TURN_KEY_ID: key, TURN_KEY_API_TOKEN: token } = env;
  // Free providers take precedence. Never spill over to a metered account.
  if (primary.length || turnix) return async ip => {
    if (!turnix) return primary;
    const servers = await temporaryServers(request, "https://turnix.io/api/v1/credentials/ice",
      turnix, ip ? { "X-TURN-CLIENT-IP": ip } : {}).catch(error => {
        console.warn("Relay provider request failed", error.name);
        return [];
      });
    // With ExpressTURN available, reserve Turnix for TLS through firewalls.
    // WebRTC implementations may reject the entire config for TURNS/UDP.
    const extra = servers.map(server => ({
      ...server,
      urls: server.urls.filter(url =>
        /^turns:[a-z0-9.-]+\.turnix\.io:443\?transport=tcp$/i.test(url) ||
        (!primary.length && /^turn:[a-z0-9.-]+\.turnix\.io:3478\?transport=(tcp|udp)$/i.test(url)))
    })).filter(server => server.urls.length);
    if (servers.length && !extra.length) console.warn("No compatible Turnix transports");
    return [...primary, ...extra];
  };
  if (!key || !token) return null;
  return () => temporaryServers(request,
    "https://rtc.live.cloudflare.com/v1/turn/keys/" + encodeURIComponent(key) + "/credentials/generate-ice-servers",
    token);
}
