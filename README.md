# LinkUp

<p align="center">
  <strong>Free remote desktop for macOS, Windows and Linux with encrypted WebRTC connections.</strong>
</p>

<p align="center">
  <a href="https://github.com/Hootsworth/LinkUp/releases"><img src="https://img.shields.io/github/v/release/Hootsworth/LinkUp?style=flat-square" alt="GitHub release"></a>
  <img src="https://img.shields.io/badge/License-Apache%202.0-blue?style=flat-square" alt="License">
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey?style=flat-square" alt="Platforms Supported">
</p>

---

LinkUp is a Tauri and Rust remote desktop app. WebRTC carries video, audio, input and files. A signaling service exchanges connection descriptions for internet pairing. On a trusted LAN the two apps can exchange them directly.

## Stable releases

[Get the latest stable installers](https://github.com/Hootsworth/LinkUp/releases/latest) · [Release notes](https://linkup.singulr.tech/#releases)

Install **LinkUp 1.2.1 or later on both computers** for automatic relay support. Choose Host, share the code privately, and enter it on the viewer. Leave **Settings → Network profile** on **Automatic**. LinkUp prefers a direct connection and can use an encrypted relay path when a firewall gets in the way. Open Stats to see LAN, Direct or Relay. Existing custom servers take priority. Clear a custom address in Settings to return to the built-in service.

Starting with 1.0, LinkUp checks the latest stable GitHub release on startup, when the network returns and every six hours while idle. **Settings → Check for updates** runs a manual check. Enable automatic installation and restart while idle if you want future releases installed without a prompt. Otherwise, choose Install Update when prompted. Keep the app in a writable location outside the DMG. Some platforms may require installer approval.

The app verifies the signed update package before installation. A LinkUp updater signature is separate from Apple notarization and Windows publisher signing. These free builds lack those publisher certificates. See [the release process](RELEASING.md) for details.

## Streaming and control

The viewer toolbar includes screen layout, streaming quality, remote shortcuts, clipboard sync, audio playback, file transfer, full screen and live diagnostics. Some options require host permission or support from the system WebView.

| Profile | Resolution target | Maximum frame rate | Video budget |
| --- | --- | --- | --- |
| Data saver | 720p | 18 fps | 1.5 Mbps |
| Balanced | 1080p | 30 fps | 4 Mbps |
| Smooth | 1080p | 60 fps | 8 Mbps |
| Sharp | Source up to 4320p | 30 fps | 12 Mbps |

These are ceilings. The host adjusts encoding using available bandwidth, increases above the current route’s baseline round-trip time, jitter, packet loss, dropped frames and encoder load. A quiet screen can drop to 8 fps. WebRTC chooses the encoder, with a preference for power-efficient codecs when reported. Open **Stats** to inspect the negotiated codec, relay use, latency, loss, jitter, encoding time, resolution, frame rate and aggregate video bitrate.

After connecting, the host can choose **Share a second screen** in supported system pickers. The viewer can then select either screen, side by side or picture in picture. Both feeds share the video budget. The second screen is view-only. The host can stop sharing it independently. For input, always select the full primary display as screen 1. The app disables input for captures reported as a window or tab.

## Connect two devices

Update both computers before pairing. Hosts and viewers on 1.2.1 require the new code format. Self-hosted pairing servers also need the updated router.

1. Choose **Start hosting** and privately share the nine-digit code or four-word phrase. Select the format in Settings. The code expires after ten minutes or one accepted viewer.
2. On the viewer choose **Connect** and enter the code. Select the host under nearby devices for LAN pairing. If UDP discovery is blocked, enter the host's private IPv4 address. For internet pairing leave the address blank. WebRTC checks local and internet routes automatically.
3. Compare the verification characters displayed on the two devices over a separate trusted channel. Decline unexpected requests or any mismatch. The characters come from the viewer's WebRTC certificate. The code alone does not authenticate a person.
4. Approve viewing and select the screen. Mouse and keyboard control, clipboard sharing and receiving files are separate opt-ins. Clipboard sync also requires the viewer's consent. Control applies to the primary desktop, so share the entire primary display for accurate pointing.
5. Double-click inside the video to lock the pointer. Escape unlocks it. The host can revoke control during a session or stop sharing.

On a brief interruption the host waits up to 30 seconds. The viewer retries ICE negotiation up to five times using the existing peer connection. Both peers check the original certificate fingerprint. A closed session, expired timeout or change of device requires fresh pairing.

### Windows hosts and Remote Desktop

Start LinkUp from the PC’s own desktop for a session independent of Remote Desktop. If you start it inside RDP, leave that client connected and visible. Some clients stop drawing when minimized without notifying Windows. A disconnected session can lose its display. Restore the same RDP session to resume a live capture, or pair again if capture ended. A friend with an active RDP window can see and control that desktop.

While actively sharing, LinkUp periodically requests that Windows delay idle sleep. Explicit sleep, closing a laptop lid, locking the machine and administrative policies can still interrupt access. Wake the PC before connecting. LinkUp never switches desktops or bypasses sign-in. When Windows reports an inactive session or the primary capture track mutes, LinkUp suspends outgoing tracks, remote input, clipboard and file reception while the connection survives.

## Connectivity and cost

- The default build uses `wss://linkup-pair.adityapdixit.workers.dev`. The service handles pairing codes, addresses and WebRTC descriptions. WebRTC encrypts video, audio, files and input between peers, including when a relay forwards the packets. To avoid registering a code online, enable **Settings → Local pairing only** before hosting. Nearby discovery uses IPv4 UDP broadcast on port 8081. LAN pairing uses SPAKE2 to agree on a fresh key from the code and ChaCha20-Poly1305 to protect the offer and answer over TCP 8081. Discovery reveals presence. The LAN exchange does not transmit the code. Older plaintext requests are rejected. Use only on trusted LANs. Never forward this port to the internet. Screen and control traffic use encrypted WebRTC channels.
- **Automatic** uses Cloudflare and Google STUN for address discovery. When supported by the pairing service, it also gathers relay routes. Relay providers can see connection addresses and traffic volume. The pairing service sends each peer’s public IP to Turnix when configured for region selection. WebRTC prefers direct paths and can use TURN over UDP, TCP or TLS when needed. Stats shows the selected route. Direct only disables local TURN allocation. Custom TURN passwords last for the current launch.
- The hosted Worker uses a single SQLite-backed Durable Object. It forwards pairing messages and keeps short-lived attempt counters by source IP. Free plan limits can interrupt pairing. No paid plan is required by the code. See [Cloudflare plan limits](https://developers.cloudflare.com/durable-objects/platform/pricing/).
- The app sends ordinary pointer moves on an unordered channel. Drags, clicks, scrolling and physical keyboard events use a reliable channel. Input is scoped to the viewer window. OS-reserved shortcuts, IME composition, and Wayland input are not guaranteed. Linux input uses X11 through rdev. Files are buffered in memory up to 256 MiB. Clipboard text is limited to 12,000 UTF-16 units.

### Optional self-hosted pairing service

From the repository root, run the following only when ready to publish on your own Cloudflare Workers Free account.

```bash
cd signaling-server
npx wrangler@4 login
npx wrangler@4 deploy
```

For a separate self-hosted deployment, use the returned workers.dev hostname with the `wss://` scheme. Enter it in Settings on both devices, or set `window.LINKUP_SIGNAL_URL` in `src/config.js` before building the app to make code-only pairing the default. Never put credentials in that file. A saved Settings override takes precedence. Only use a signaling service you trust.

For local development run `npm ci --prefix signaling-server` and `node signaling-server/server.js`. This binds to loopback. Use `ws://127.0.0.1:8080` in Settings for both local peers. Non-loopback signaling requires WSS.

### Automatic relay for operators

Set secrets on the pairing Worker from `signaling-server` with `npx wrangler@4 secret put NAME`. Keep login passwords and API tokens out of the client, repository and logs.

- [Turnix](https://turnix.io/turn-server) uses `TURNIX_API_TOKEN` from a dedicated free project. The Worker requests one-hour credentials for UDP and TCP on 3478 and TLS on 443. The shared free plan includes 10 GB of relay traffic each month in trial regions. The hosted service no longer distributes reusable relay logins. Rotate any old ExpressTURN credentials and remove the three obsolete EXPRESS_TURN bindings when upgrading a self-hosted Worker.
- [Cloudflare Realtime](https://developers.cloudflare.com/realtime/turn/generate-credentials/) is an optional standalone metered alternative. Leave `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` unset for free-only deployments. The Worker never calls Realtime while a free provider is configured.

Without provider secrets, pairing stays direct. Existing builds continue using their original connection settings. The viewer needs a registered host code. The host app waits for approval. The Worker limits requests to eight per IP and 120 overall per minute. Public pairing codes are not account authentication. The limits do not cap relay bandwidth or prevent reuse. Revoke leaked credentials with the provider.

### Verification

```bash
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm ci --prefix signaling-server
npm install --no-save --package-lock=false playwright-core
node tests/session.cjs
TEST_LAN=1 node tests/session.cjs
```

The session test requires Google Chrome. It uses isolated profiles, local IP candidates, synthetic video and mocked native commands. The LAN variant simulates the Tauri exchange. To test the Worker, start `npx wrangler@4 dev --local --port 8798` in signaling-server and run `TEST_SIGNAL_URL=ws://127.0.0.1:8798 node tests/session.cjs` from the root. Use `TEST_PUBLIC=1 node tests/session.cjs` for a synthetic session against the built-in public endpoint. Add `TEST_FORCE_RELAY=1` to require real relayed video on that service. Use `TEST_PUBLIC=1 TEST_PROVIDER=turnix node tests/session.cjs` to isolate Turnix. Space out runs to stay under the per-IP rate limit. For a local relay-only run set `TEST_TURN_URL`, `TEST_TURN_USER` and `TEST_TURN_PASSWORD` for a test relay before running `node tests/session.cjs`. The test checks both selected paths and credential refresh. Verify actual LAN discovery, physical input, capture permissions, network loss and cross-network TURN separately on two devices.

---

## Installation & Download

Pre-compiled platform installers are available on the [Releases Page](https://github.com/Hootsworth/LinkUp/releases/latest) and the [landing page](https://linkup.singulr.tech/).

*   **macOS (Apple Silicon / Intel)**: Download and mount the `.dmg` installer on macOS 13 or later. Alternatively, run `brew install --cask hootsworth/tap/linkup`. For an existing cask run `brew update` and `brew upgrade --cask --greedy hootsworth/tap/linkup`.
*   **Windows 10 / 11**: Install using the standalone setup `.exe`.
*   **Linux**: Install the `.deb` package on Ubuntu or Debian-based distributions.

---

## Local Development Setup

### Prerequisites

1.  **Node.js**: Use Node.js 22 or newer.
2.  **Rust & Cargo**: Follow the setup at [rustup.rs](https://rustup.rs/).
3.  **Tauri CLI Dependencies**:
    *   **macOS**: Native Xcode command line tools.
    *   **Windows**: Visual Studio C++ Build Tools.
    *   **Linux**: Webkit2GTK, AppIndicator, and development packages:
        ```bash
        sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf xdg-utils libxtst-dev libx11-dev libxdo-dev xclip
        ```

### Getting Started

1.  Clone the repository:
    ```bash
    git clone https://github.com/Hootsworth/LinkUp.git
    cd LinkUp
    ```

2.  Install dependencies:
    ```bash
    npm install
    ```

3.  Run the application in development mode (spawns both the frontend dev server and Rust/Tauri window):
    ```bash
    npm run tauri dev
    ```

4.  Build the production bundle for your platform:
    ```bash
    npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
    ```

---

## Contributing

We welcome contributions! Please review our [Contributing Guide](CONTRIBUTING.md) to understand coding styles, commit formats, and our pull request pipeline.

## License

This project is open-source under the terms of the Apache License 2.0. See the [LICENSE](LICENSE) file for details.
