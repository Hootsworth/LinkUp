// Destructure Tauri APIs
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

// UI Screens
const viewSelection = document.getElementById("screen-selection");
const viewHosting = document.getElementById("screen-hosting");
const viewClientConfig = document.getElementById("screen-client-config");
const viewRemoteView = document.getElementById("screen-remote-view");
const viewSettings = document.getElementById("screen-settings");

// Selection Page Buttons
const btnModeHost = document.getElementById("btn-mode-host");
const btnModeClient = document.getElementById("btn-mode-client");

// Host Page Elements
const btnStopHosting = document.getElementById("btn-stop-hosting");
const localConnectionCode = document.getElementById("local-connection-code");
const hostStatusText = document.getElementById("host-status-text");
const hostStatusDot = document.getElementById("host-status-dot");
const hostIpAddress = document.getElementById("host-ip-address");

// Client Config Page Elements
const btnClientBack = document.getElementById("btn-client-back");
const btnClientConnect = document.getElementById("btn-client-connect");
const inputHostCode = document.getElementById("input-host-code");
const inputClientSigUrl = document.getElementById("input-client-sig-url");
const clientError = document.getElementById("client-error");

// Viewport Page Elements
const btnClientDisconnect = document.getElementById("btn-client-disconnect");
const remoteScreenVideo = document.getElementById("remote-screen-video");
const remoteScreenImg = document.getElementById("remote-screen-img");
const remoteHostInfo = document.getElementById("remote-host-info");

// Connection Settings Panel Elements
const btnToggleSettings = document.getElementById("btn-toggle-settings");
const btnSaveSettings = document.getElementById("btn-save-settings");
const btnSettingsBack = document.getElementById("btn-settings-back");
const inputSigUrl = document.getElementById("input-sig-url");
const inputTurnUrl = document.getElementById("input-turn-url");
const inputTurnUser = document.getElementById("input-turn-user");
const inputTurnPass = document.getElementById("input-turn-pass");


// Security Handshake Elements
const securityDialog = document.getElementById("security-dialog");
const securityRequestMessage = document.getElementById("security-request-message");
const btnSecurityAccept = document.getElementById("btn-security-accept");
const btnSecurityDecline = document.getElementById("btn-security-decline");

// Update Notification Elements
const updateDialog = document.getElementById("update-dialog");
const updateTitle = document.getElementById("update-title");
const updateDetails = document.getElementById("update-details");
const btnUpdateAccept = document.getElementById("btn-update-accept");
const btnUpdateDecline = document.getElementById("btn-update-decline");
const updateProgressContainer = document.getElementById("update-progress-container");
const updateProgressBar = document.getElementById("update-progress-bar");
const updateProgressLabel = document.getElementById("update-progress-label");
const updateButtonRow = document.getElementById("update-button-row");

// Advanced Features HUD, Checklist & History Elements
const checkAllowInput = document.getElementById("check-allow-input");
const checkAllowClipboard = document.getElementById("check-allow-clipboard");
const btnTransferFile = document.getElementById("btn-transfer-file");
const inputFileSelect = document.getElementById("input-file-select");
const fileProgressHud = document.getElementById("file-progress-hud");
const fileProgressName = document.getElementById("file-progress-name");
const fileProgressStatus = document.getElementById("file-progress-status");
const fileProgressPercent = document.getElementById("file-progress-percent");
const fileProgressBar = document.getElementById("file-progress-bar");
const hudStats = document.getElementById("hud-stats");
const hudType = document.getElementById("hud-type");
const hudPing = document.getElementById("hud-ping");
const hudRes = document.getElementById("hud-res");
const hudFps = document.getElementById("hud-fps");
const hudRate = document.getElementById("hud-rate");
const localCursorEcho = document.getElementById("local-cursor-echo");

// WebRTC & Signaling state
let sigWs = null;
let peerConnection = null;
let screenChannel = null;
let inputChannel = null;
let fileChannel = null; // Dedicated binary file transfer datachannel
let localTauriFrameUnlisten = null;

let localScreenStream = null;
let activeRole = null; // 'host' or 'client'

// Polish State
let lastSentClipboardText = "";
let clipboardInterval = null;
let heartbeatInterval = null;
let lastHeartbeatTime = 0;
let isReconnecting = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
const MAX_RECONNECT_ATTEMPTS = 5;
let savedHostCode = null;
let savedClientId = null;

// Diagnostics & File State
let receivedChunks = [];
let incomingFileInfo = null;
let hudInterval = null;
let virtualMouseX = 0.5;
let virtualMouseY = 0.5;
const MAX_SCREEN_BUFFER_BYTES = 4 * 1024 * 1024;

// ----------------------------------------------------
// CONNECTION INFRASTRUCTURE SETTINGS (localStorage)
// ----------------------------------------------------
const pairStyle = document.getElementById("pair-style");
const relayStyle = document.getElementById("relay-style");
relayStyle.onchange = () => {
  for (const input of [inputTurnUrl,inputTurnUser,inputTurnPass]) input.parentElement.hidden = lanOnly.checked || relayStyle.value !== "custom";
};
const lanOnly = document.getElementById("lan-only");
function pairingServer() {
  return lanOnly.checked ? "" : inputSigUrl.value.trim() || window.LINKUP_SIGNAL_URL;
}

function showPairingMode() {
  inputSigUrl.disabled = lanOnly.checked;
  relayStyle.disabled = lanOnly.checked;
  relayStyle.onchange();
  document.getElementById("service-mode").textContent = pairingServer() ? "Internet + LAN" : "LAN only";
}

lanOnly.onchange = showPairingMode;

function loadSettings() {
  autoInstall.checked = localStorage.getItem("auto-install") === "yes";
  pairStyle.value = localStorage.getItem("pair-style") === "phrase" ? "phrase" : "digits";
  const network = localStorage.getItem("linkup_turn_profile");
  relayStyle.value = ["custom", "direct-only"].includes(network) ? network : "auto";
  lanOnly.checked = localStorage.getItem("linkup_lan_only") === "yes";
  const sigUrl = localStorage.getItem("linkup_sig_url") || "";
  const turnUrl = localStorage.getItem("linkup_turn_url") || "";
  const turnUser = localStorage.getItem("linkup_turn_user") || "";
  const turnPass = "";
  
  inputSigUrl.value = sigUrl;
  showPairingMode();
  inputTurnUrl.value = turnUrl;
  inputTurnUser.value = turnUser;
  inputTurnPass.value = turnPass;
}

function saveSettings() {
  localStorage.setItem("auto-install",autoInstall.checked ? "yes" : "no");
  localStorage.setItem("pair-style",pairStyle.value);
  localStorage.setItem("linkup_turn_profile",relayStyle.value);
  localStorage.setItem("linkup_lan_only", lanOnly.checked ? "yes" : "no");
  localStorage.setItem("linkup_sig_url", inputSigUrl.value.trim());
  localStorage.setItem("linkup_turn_url", inputTurnUrl.value.trim());
  localStorage.setItem("linkup_turn_user", inputTurnUser.value.trim());
  localStorage.removeItem("linkup_turn_pass");
}

// Generate dynamic ICE configuration based on settings
function getIceConfiguration() {
  if (lanOnly.checked) return { iceServers: [] };
  const turnUrl = inputTurnUrl.value.trim();
  const turnUser = inputTurnUser.value.trim();
  const turnPass = inputTurnPass.value.trim();
  
  const servers = [
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun.l.google.com:19302" }
  ];
  
  if (relayStyle.value === "custom" && turnUrl && turnPass) {
    servers.push({
      urls: turnUrl,
      username: turnUser,
      credential: turnPass
    });
  }
  
  return { iceServers: servers };
}

// Settings Actions
btnToggleSettings.addEventListener("click", () => {
  autoInstall.checked = localStorage.getItem("auto-install") === "yes";
  showScreen(viewSettings);
});

btnSaveSettings.addEventListener("click", () => {
  if (!lanOnly.checked && inputSigUrl.value.trim()) {
    try { LinkProtocol.endpoint(inputSigUrl.value.trim()); }
    catch (error) { alert(error.message); return; }
  }
  saveSettings();
  showPairingMode();
  showScreen(viewSelection);
  console.log("Settings saved.");
});

btnSettingsBack.addEventListener("click", () => {
  const password = inputTurnPass.value;
  loadSettings();
  inputTurnPass.value = password;
  showScreen(viewSelection);
});

// ----------------------------------------------------
// Page Navigation
function setModal(dialog, open) {
  dialog.classList.toggle("open", open);
  const modalOpen = !!document.querySelector(".workspace > .dialog.open");
  document.querySelector(".app-header").inert = modalOpen;
  for (const screen of document.querySelectorAll(".screen-view")) screen.inert = modalOpen;
}

function showScreen(screen) {
  [viewSelection, viewHosting, viewClientConfig, viewRemoteView, viewSettings].forEach(s => {
    s.classList.remove("active");
  });
  screen.classList.add("active");
  btnToggleSettings.hidden = screen !== viewSelection;
  if (screen === viewSettings) document.querySelector(".settings-scroll").scrollTop = 0;
  document.querySelector(".workspace").scrollTop = 0;
  if (screen === viewClientConfig) inputHostCode.focus();
}

function cleanupWebRTC() {
  console.log("Cleaning up WebRTC state");
  closeSession();
  activeRole = null;
  
  if (clipboardInterval) {
    clearInterval(clipboardInterval);
    clipboardInterval = null;
  }
  
  if (hudInterval) {
    clearInterval(hudInterval);
    hudInterval = null;
  }
  
  if (localTauriFrameUnlisten) {
    localTauriFrameUnlisten();
    localTauriFrameUnlisten = null;
  }

  if (localScreenStream) {
    localScreenStream.getTracks().forEach(track => track.stop());
    localScreenStream = null;
  }
  
  if (screenChannel) {
    try { screenChannel.close(); } catch(e){}
    screenChannel = null;
  }
  if (inputChannel) {
    try { inputChannel.close(); } catch(e){}
    inputChannel = null;
  }
  if (fileChannel) {
    try { fileChannel.close(); } catch(e){}
    fileChannel = null;
  }
  if (peerConnection) {
    try { peerConnection.close(); } catch(e){}
    peerConnection = null;
  }
  if (sigWs) {
    try { sigWs.close(); } catch(e){}
    sigWs = null;
  }
  
  hideFileProgressOverlay();
  stopKeepWebviewAlive();
  
  invoke("stop_host").catch(console.error);
  
  if (remoteScreenVideo.srcObject) {
    remoteScreenVideo.srcObject.getTracks().forEach(track => track.stop());
  }
  remoteScreenVideo.srcObject = null;
  remoteScreenVideo.classList.remove("fallback-hidden");
  remoteScreenImg.src = "";
  remoteScreenImg.classList.remove("fallback-active");
  clientError.style.display = "none";

  setModal(securityDialog, false);
  document.getElementById("host-permissions").append(document.querySelector(".permissions-checklist"));
}

function resetSession() {
  cleanupWebRTC();
  showScreen(viewSelection);
  reconnectAttempts = 0;
}

let generation = 0;
let expiryTimer, signalTimer, deadline, consentTimer;
let viewer, pinned, pending, localRoute, signalUrl, routeBusy, connectedOnce;
let pointerChannel, sequence = 0, appliedSequence = 0;
let controlAllowed = false, clipboardAllowed = false, viewerOptIn = false;
const viewerClipboard = document.getElementById("viewer-clipboard");
const nearby = document.getElementById("nearby");
const verification = document.getElementById("verification");
const checkFiles = document.getElementById("check-files");
const verifyText = fp => fp.slice(0, 17);

function closeSession() {
  clearTimeout(desktopTimer);
  desktopPaused = false;
  sessionState = "local";
  desktopWarning.hidden = pausedNotice.hidden = true;
  generation++;
  resetStreaming();
  checkAllowInput.disabled = false;
  checkAllowInput.parentElement.title = "";
  for (const timer of [expiryTimer, signalTimer, deadline, reconnectTimer, consentTimer, heartbeatInterval])
    clearTimeout(timer);
  if (inputChannel?.readyState === "open") inputChannel.send('{"type":"end"}');
  releaseInputs();
  document.exitPointerLock?.();
  document.getElementById("reconnection-overlay")?.remove();
  window.onfocus = null;
  viewer = pinned = pending = pointerChannel = localRoute = null;
  controlAllowed = clipboardAllowed = connectedOnce = isReconnecting = routeBusy = false;
  viewerOptIn = viewerClipboard.checked = false;
  btnTransferFile.disabled = true;
  checkAllowInput.checked = checkAllowClipboard.checked = checkFiles.checked = false;
  sequence = appliedSequence = 0;
  btnClientConnect.disabled = false;
  btnClientConnect.textContent = "Connect";
  verification.textContent = "";
  receivedChunks = [];
  incomingFileInfo = null;
  lastSentClipboardText = "";
}

function failClient(message) {
  cleanupWebRTC();
  showScreen(viewClientConfig);
  clientError.textContent = message;
  clientError.style.display = "block";
}

async function description(pc, value) {
  await pc.setLocalDescription(value);
  if (pc.iceGatheringState !== "complete") await new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const relay = pc.getConfiguration().iceServers.some(s => s.username);
    const timer = setTimeout(finish, relay ? 6500 : 3500);
    const check = () => { if (pc.iceGatheringState === "complete") finish(); };
    pc.addEventListener("icegatheringstatechange", check);
    check();
  });
  if (pc !== peerConnection) throw Error("Session closed");
  return pc.localDescription.toJSON();
}

// Ask only a capable signaling server. Never put credentials in peer messages.
async function prepareRoute(pc, ws, target) {
  if (!ws?.supportsRelay || ws.readyState !== 1 || lanOnly.checked || relayStyle.value !== "auto") return;
  const servers = await new Promise(resolve => {
    const finish = servers => {
      clearTimeout(timer);
      ws.relayReply = null;
      ws.removeEventListener("close", closed);
      resolve(servers);
    };
    const closed = () => finish([]);
    const timer = setTimeout(closed, 3200);
    ws.addEventListener("close", closed);
    ws.relayReply = finish;
    ws.send(JSON.stringify({ type: "relay", target }));
  });
  if (pc !== peerConnection || ws !== sigWs) throw Error("Session closed");
  const extra = LinkProtocol.relayServers(servers);
  if (!extra.length) return;
  try {
    const config = getIceConfiguration();
    config.iceServers.push(...extra);
    pc.setConfiguration(config);
  } catch {
    console.warn("Relay unavailable on this device. Continuing with existing routes.");
  }
}

function register(url, id, receive, disconnected) {
  const ws = new WebSocket(LinkProtocol.endpoint(url));
  const timeout = setTimeout(() => ws.close(), 8000);
  sigWs = ws;
  ws.onopen = () => ws.send(JSON.stringify({ type: "register", id }));
  ws.onmessage = e => {
    if (ws !== sigWs) return;
    clearTimeout(timeout);
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === "registered") ws.supportsRelay = msg.relay === true;
      if (msg.type === "relay") return ws.relayReply?.(msg.iceServers);
      receive(msg, ws);
    }
    catch { ws.close(); }
  };
  ws.onclose = () => {
    clearTimeout(timeout);
    if (sigWs !== ws) return;
    sigWs = null;
    disconnected();
  };
  return ws;
}

function hostOnline() {
  if (!signalUrl || activeRole !== "host" || sigWs) return;
  clearTimeout(signalTimer);
  try {
    register(signalUrl, savedHostCode, (msg, ws) => {
      if (msg.type === "registered" && !viewer) hostStatusText.textContent = "Ready for internet pairing";
      if (msg.type === "error" && msg.message === "Code in use") {
        // A connection on the old network can briefly retain the registration.
        if (connectedOnce) ws.close();
        else hostStatusText.textContent = "Code already in use online. Stop and host again.";
      } else if (msg.type === "error" && !viewer) {
        hostStatusText.textContent = msg.message;
      }
      if (msg.type === "signal") {
        handleOffer(msg.sender, msg.data, "internet", data => {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "signal", target: msg.sender, data }));
        }, ws);
      }
    }, () => {
      if (!viewer) hostStatusText.textContent = "Internet pairing offline · retrying…";
      signalTimer = setTimeout(hostOnline, 3000);
    });
  } catch (error) { hostStatusText.textContent = error.message; }
}

const codeHelp = document.getElementById("code-help");
const codeHint = codeHelp.textContent;
let copyTimer;
document.getElementById("copy-code").onclick = async () => {
  const session = generation;
  try {
    await invoke("write_clipboard", { text: savedHostCode });
    if (session !== generation) return;
    codeHelp.textContent = "Code copied";
  } catch {
    if (session !== generation) return;
    window.getSelection().selectAllChildren(localConnectionCode);
    codeHelp.textContent = "Code selected. Copy it with your keyboard.";
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { codeHelp.textContent = codeHint; }, 2000);
};

btnModeHost.addEventListener("click", async () => {
  clearTimeout(copyTimer);
  codeHelp.textContent = codeHint;
  const session = ++generation;
  document.querySelector("#screen-hosting .info-box").hidden = false;
  activeRole = "host";
  watchDesktop(session);
  savedHostCode = pairStyle.value === "phrase" ? LinkProtocol.phrase() : LinkProtocol.code();
  signalUrl = pairingServer();
  showScreen(viewHosting);
  localConnectionCode.classList.toggle("phrase", savedHostCode.includes("-"));
  localConnectionCode.textContent = savedHostCode.includes("-") ? savedHostCode : savedHostCode.match(/.{3}/g).join(" ");
  hostStatusText.textContent = "Starting local pairing…";
  hostStatusDot.className = "status-dot pulsing";
  hostIpAddress.textContent = "Checking…";
  expiryTimer = setTimeout(resetSession, 600000);
  try {
    const discoverable = await invoke("start_lan", { code: savedHostCode });
    if (session !== generation) return;
    hostIpAddress.textContent = await invoke("get_local_ip").catch(() => "Unknown");
    if (session !== generation) return;
    hostStatusText.textContent = discoverable ? "Ready on local network" : "LAN ready · enter IP manually";
  } catch {
    if (session !== generation) return;
    hostIpAddress.textContent = "LAN unavailable";
    hostStatusText.textContent = "Port 8081 unavailable";
  }
  hostOnline();
});

listen("lan-offer", ({ payload: { id, offer, ip } }) => {
  const reply = answer => invoke("answer_lan", { id, answer }).catch(console.error);
  if (activeRole !== "host" || offer.code !== savedHostCode) return reply({ rejected: true });
  handleOffer(offer.clientId, offer, "LAN " + ip, reply);
}).catch(console.error);

async function handleOffer(sender, data, route, reply, ws) {
  const decline = () => reply({ rejected: true });
  if (activeRole !== "host" || (!viewer && desktopPaused) || pending || !/^client_[a-f0-9]{32}$/.test(sender) ||
      data?.sdp?.type !== "offer") return decline();
  let fp;
  try { fp = LinkProtocol.fingerprint(data.sdp); } catch { return decline(); }
  const session = generation;
  if (viewer) {
    if (!connectedOnce || viewer !== sender || pinned !== fp || !data.restart) return decline();
    pending = sender;
    const pc = peerConnection;
    try {
      await prepareRoute(pc, ws, sender);
      await pc.setRemoteDescription(data.sdp);
      reply({ sdp: await description(pc, await pc.createAnswer()) });
    } catch { decline(); }
    finally { if (session === generation) pending = null; }
    return;
  }
  if (data.restart) return decline();
  pending = sender;
  securityRequestMessage.textContent = "Screen request via " + route + ". Compare " + verifyText(fp) +
    " with the viewer before accepting. Only grant permissions you trust.";
  document.getElementById("approval-permissions").append(document.querySelector(".permissions-checklist"));
  setModal(securityDialog, true);
  btnSecurityDecline.focus();
  btnSecurityDecline.onclick = () => {
    clearTimeout(consentTimer);
    pending = null;
    checkAllowInput.checked = checkAllowClipboard.checked = checkFiles.checked = false;
    setModal(securityDialog, false);
    document.getElementById("host-permissions").append(document.querySelector(".permissions-checklist"));
    decline();
  };
  consentTimer = setTimeout(btnSecurityDecline.onclick, 25000);
  btnSecurityAccept.onclick = async () => {
    if (session !== generation || pending !== sender) return;
    if (desktopPaused) return btnSecurityDecline.onclick();
    clearTimeout(consentTimer);
    clearTimeout(expiryTimer);
    setModal(securityDialog, false);
    document.getElementById("host-permissions").append(document.querySelector(".permissions-checklist"));
    viewer = sender;
    pinned = fp;
    document.querySelector("#screen-hosting .info-box").hidden = true;
    deadline = setTimeout(resetSession, 40000);
    try {
      setupHostPeerConnection();
      const pc = peerConnection;
      await prepareRoute(pc, ws, sender);
      await pc.setRemoteDescription(data.sdp);
      if (pc !== peerConnection) return;
      await startHostScreenShare();
      if (pc !== peerConnection) return;
      const primary = localScreenStream.getVideoTracks()[0];
      primary.onmute = primary.onunmute = () => {
        if (pc === peerConnection) updateDesktopState();
      };
      if (desktopPaused) localScreenStream.getTracks().forEach(t => { t.enabled = false; });
      updateDesktopState();
      keepWebviewAlive();
      await preferVideoCodec(pc);
      const sdp = await description(pc, await pc.createAnswer());
      pending = null;
      reply({ sdp });
    } catch (error) {
      decline();
      if (session === generation) {
        resetSession();
        alert("Sharing failed. " + error.message);
      }
    }
  };
}

function watchPeer(pc) {
  pc.onconnectionstatechange = () => {
    if (pc !== peerConnection) return;
    const state = pc.connectionState;
    if (state === "connected") {
      recovered();
      if (connectedOnce) return;
      connectedOnce = true;
      if (activeRole === "host") {
        startHostClipboardMonitor();
        extraSource.hidden = !secondSender || !navigator.mediaDevices?.getDisplayMedia;
        startHudDiagnostics();
      } else {
        showScreen(viewRemoteView);
        remoteScreenVideo.focus();
        keepWebviewAlive();
        startHudDiagnostics();
        startClientClipboardSync();
      }
    } else if (state === "disconnected" || state === "failed") {
      if (connectedOnce) triggerReconnectionFlow();
      else if (state === "failed") {
        if (activeRole === "client") failClient("Could not reach the host. Check both connections and try again.");
        else resetSession();
      }
    } else if (state === "closed") resetSession();
  };
}

function setupHostPeerConnection() {
  peerConnection = new RTCPeerConnection(getIceConfiguration());
  watchPeer(peerConnection);
  const owner = peerConnection;
  peerConnection.ondatachannel = (event) => {
    if (owner !== peerConnection) return;
    const channel = event.channel;
    console.log("Host received data channel:", channel.label);
    
    if (channel.label === "pointer") {
      channel.onmessage = ({ data }) => {
        if (owner !== peerConnection || typeof data !== "string" || data.length > 256) return;
        const event = JSON.parse(data);
        if (event.type === "move") applyControl(event);
      };
    } else if (channel.label === "screen") {
      screenChannel = channel;
      // Send the first frame the instant the channel opens.
      screenChannel.onopen = () => {
        console.log("Screen data channel opened on host side");
        hostStatusText.textContent = "Screen channel open — streaming...";
      };
      screenChannel.onerror = (err) => {
        console.error("Screen channel error:", err);
      };
    } else if (channel.label === "input") {
      if (inputChannel) return channel.close();
      inputChannel = channel;
      channel.onopen = sendPermissions;
      if (channel.readyState === "open") sendPermissions();
      channel.onclose = () => { if (inputChannel === channel) releaseInputs(); };
      inputChannel.onmessage = (e) => {
        if (channel !== inputChannel || typeof e.data !== "string" || e.data.length > 65536) return;
        let inputEvent;
        try { inputEvent = JSON.parse(e.data); } catch { return; }
        if (!inputEvent) return;
        if (inputEvent.type === "ping") {
          if (inputChannel.readyState === "open") {
            inputChannel.send(JSON.stringify({ type: "pong" }));
          }
          return;
        }
        if (inputEvent.type === "opt-in") {
          viewerOptIn = inputEvent.clipboard === true;
          return;
        }
        if (inputEvent.type === "end") return resetSession();
        if (inputEvent.type === "release") return releaseInputs();
        if (["move", "click", "key", "wheel"].includes(inputEvent.type)) {
          applyControl(inputEvent);
        } else if (inputEvent.type === "clipboard") {
          if (desktopPaused || !viewerOptIn || !checkAllowClipboard.checked || typeof inputEvent.text !== "string" || inputEvent.text.length > 12000) {
            return;
          }
          // Sync clipboard natively on Host
          invoke("write_clipboard", { text: inputEvent.text }).catch(console.error);
          lastSentClipboardText = inputEvent.text; // Prevent echo loop
        } else {
          streamMessage(inputEvent);
        }
      };
    } else if (channel.label === "file") {
      fileChannel = channel;
      setupFileChannelHandlers(fileChannel);
    }
  };
}

const desktopWarning = document.getElementById("desktop-warning");
const pausedNotice = document.getElementById("desktop-paused");
let desktopPaused = false, desktopTimer, sessionState = "local";

function updateDesktopState() {
  if (activeRole !== "host") return;
  const track = localScreenStream?.getVideoTracks()[0];
  const paused = sessionState === "disconnected" || !!track?.muted;
  const warning = paused ? "Sharing paused. Restore the display or reconnect the same Remote Desktop session."
    : sessionState === "rdp" ? "Remote Desktop is providing this screen. Keep its window connected and visible, or share from the PC directly." : "";
  desktopWarning.hidden = !warning;
  desktopWarning.textContent = warning;
  if (paused === desktopPaused) return;
  desktopPaused = paused;
  if (paused) {
    releaseInputs();
    receivedChunks = [];
    incomingFileInfo = null;
    hideFileProgressOverlay();
  }
  for (const stream of [localScreenStream, secondStream]) {
    stream?.getTracks().forEach(t => { t.enabled = !paused; });
  }
  sendPermissions();
}

async function watchDesktop(session) {
  if (session !== generation || activeRole !== "host") return;
  try {
    const state = await invoke("desktop_state", { sharing: !!localScreenStream && !desktopPaused });
    if (session !== generation) return;
    sessionState = state;
    updateDesktopState();
  } catch {
    if (session !== generation) return;
    if (sessionState === "rdp") {
      sessionState = "disconnected";
      updateDesktopState();
    }
  }
  desktopTimer = setTimeout(() => watchDesktop(session), 1500);
}

async function startHostScreenShare() {
  const pc = peerConnection;
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      throw new DOMException("Display capture unavailable", "NotSupportedError");
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 60, max: 60 }
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    if (pc !== peerConnection) { stream.getTracks().forEach(t => t.stop()); return; }
    localScreenStream = stream;
    const [videoTrack] = localScreenStream.getVideoTracks();
    if (!videoTrack) {
      throw new Error("No screen video track was captured");
    }

    // Native pointer coordinates target the desktop. A shared tab or window
    // has no reliable mapping to that desktop, so keep it view-only.
    const surface = videoTrack.getSettings().displaySurface;
    if (surface === "window" || surface === "browser") {
      checkAllowInput.checked = false;
      checkAllowInput.disabled = true;
      checkAllowInput.parentElement.title = "Share the entire primary screen to allow control.";
    }
    videoTrack.onended = () => {
      if (activeRole === "host" && pc === peerConnection) {
        hostStatusText.textContent = "Screen sharing stopped.";
        resetSession();
      }
    };

    // Add all captured tracks (video and audio) to peer connection
    localScreenStream.getTracks().forEach(track => {
      peerConnection.addTrack(track, localScreenStream);
    });

    const sender = peerConnection.getSenders().find(s => s.track === videoTrack);
    reserveSecondScreen(sender);
    hostStatusText.textContent = "Streaming screen as WebRTC video...";
    return true;
  } catch (videoErr) {
    if (pc !== peerConnection || localScreenStream || !["NotSupportedError","TypeError"].includes(videoErr.name)) throw videoErr;
    await invoke("start_host");
    console.warn("WebRTC video capture failed, falling back to JPEG data channel:", videoErr);
    hostStatusText.textContent = "Video capture unavailable. Falling back to compatibility stream...";
    if (pc !== peerConnection) return;
    await startJpegFallbackStream();
    return false;
  }
}

function reserveSecondScreen(primary) {
  const spare = peerConnection.getTransceivers().find(t => t.receiver.track.kind === "video" && t.sender !== primary);
  if (spare) {
    spare.direction = "sendonly";
    secondSender = spare.sender;
  }
}

async function startJpegFallbackStream() {
  // Create canvas for WebRTC native video track streaming
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");

  // Capture canvas at 30 fps
  const canvasStream = canvas.captureStream(30);
  localScreenStream = canvasStream;
  const [videoTrack] = canvasStream.getVideoTracks();

  // Add the captured track to the peer connection
  const sender = peerConnection.addTrack(videoTrack, canvasStream);
  reserveSecondScreen(sender);

  let framesSent = 0;
  localTauriFrameUnlisten = await listen("local-frame", (e) => {
    const blob = new Blob([new Uint8Array(e.payload)], { type: 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    
    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      framesSent++;
      if (framesSent % 30 === 0) {
        hostStatusText.textContent = `WebRTC Video stream: ${framesSent} frames processed`;
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

function startHostClipboardMonitor() {
  const channelOwner = peerConnection;
  let reading = false;
  clipboardInterval = setInterval(async () => {
    if (desktopPaused || reading || !checkAllowClipboard.checked || !viewerOptIn || inputChannel?.readyState !== "open") return;
    reading = true;
    try {
      const text = await invoke("read_clipboard");
      if (desktopPaused || channelOwner !== peerConnection || !checkAllowClipboard.checked || !viewerOptIn) return;
      if (text && text.length <= 12000 && text !== lastSentClipboardText) {
        lastSentClipboardText = text;
        sendInput({ type:"clipboard", text });
      }
    } finally { reading = false; }
  }, 1000);
}

btnStopHosting.addEventListener("click", () => {
  resetSession();
});

// ----------------------------------------------------
// 2. CLIENT MODE (VIEWER)
// ----------------------------------------------------
async function discoverNearby() {
  if (nearby.value) {
    inputClientSigUrl.value = "";
    document.getElementById("address-options").open = false;
  }
  nearby.replaceChildren(new Option("Searching nearby…", ""));
  const hosts = await invoke("discover_hosts").catch(() => []);
  nearby.replaceChildren(new Option(hosts.length ? "Select a nearby host" : "No nearby hosts found", ""));
  for (const host of hosts) nearby.add(new Option("LinkUp · " + host, host));
}
nearby.onchange = () => {
  inputClientSigUrl.value = nearby.value;
  document.getElementById("address-options").open = false;
};
inputClientSigUrl.oninput = () => { nearby.value = ""; };
document.getElementById("address-options").ontoggle = event => {
  if (!event.target.open && !nearby.value) inputClientSigUrl.value = "";
};
document.getElementById("rescan").onclick = discoverNearby;
btnModeClient.addEventListener("click", () => {
  inputHostCode.value = "";
  document.getElementById("address-options").open = false;
  inputClientSigUrl.value = "";
  showScreen(viewClientConfig);
  discoverNearby();
});
btnClientBack.addEventListener("click", resetSession);

btnClientConnect.addEventListener("click", async () => {
  savedHostCode = inputHostCode.value.trim().toLowerCase().replace(/\s+/g, m => /[a-z]/i.test(inputHostCode.value) ? "-" : "");
  if (!/^(?:[1-9]\d{8}|[a-z]{2,10}(?:-[a-z]{2,10}){3})$/.test(savedHostCode)) return failClient("Enter nine digits or four words. Update both computers to 1.2.1 or later.");
  const target = nearby.value || inputClientSigUrl.value.trim();
  localRoute = target && !/^wss?:\/\//i.test(target) ? target : "";
  if (lanOnly.checked && target && !localRoute) return failClient("Local pairing only is enabled in Settings.");
  signalUrl = localRoute ? "" : target || pairingServer();
  if (!signalUrl && !localRoute) return failClient("Choose a nearby host, enter its local IP or turn off local-only pairing in Settings.");
  const session = ++generation;
  btnTransferFile.disabled = true;
  savedClientId = "client_" + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
  activeRole = "client";
  clientError.style.display = "none";
  btnClientConnect.disabled = true;
  btnClientConnect.textContent = "Connecting…";
  deadline = setTimeout(() => failClient("Pairing timed out. Check the code and network."), 75000);
  try {
    setupClientPeerConnection();
    await negotiate(false);
  } catch (err) {
    if (session === generation) failClient(err.message);
  }
});

function exchange(makeOffer, restart) {
  if (localRoute) return makeOffer().then(offer => invoke("pair_lan", { ip: localRoute, offer }))
    .catch(err => { throw Error(String(err)); });
  return new Promise((resolve, reject) => {
    let registered = false;
    const ws = register(signalUrl, savedClientId, msg => {
      if (msg.type === "registered" && !registered) {
        registered = true;
        makeOffer(ws).then(data => {
          if (ws === sigWs && ws.readyState === 1)
            ws.send(JSON.stringify({ type: "signal", target: savedHostCode, data }));
        }).catch(error => { reject(error); ws.close(); });
      } else if (msg.type === "signal" && msg.sender === savedHostCode) {
        resolve(msg.data);
        ws.close();
      } else if (msg.type === "error") {
        reject(Error(msg.message));
        ws.close();
      }
    }, () => reject(Error("Pairing service unavailable. Retry or select a nearby host.")));
    if (restart) {
      const timer = setTimeout(() => ws.close(), 22000);
      ws.addEventListener("close", () => clearTimeout(timer));
    }
  });
}

async function negotiate(restart) {
  const pc = peerConnection;
  const data = await exchange(async ws => {
    await prepareRoute(pc, ws, savedHostCode);
    if (!restart) await preferVideoCodec(pc);
    const offer = await pc.createOffer({ iceRestart: restart });
    const sdp = await description(pc, offer);
    verification.textContent = "Compare with host · " + verifyText(LinkProtocol.fingerprint(sdp));
    return { code: savedHostCode, clientId: savedClientId, sdp, restart };
  }, restart);
  if (pc !== peerConnection) return;
  if (data.rejected) throw Error("Pairing declined or code invalid.");
  if (data.sdp?.type !== "answer") throw Error("Invalid host reply.");
  const fp = LinkProtocol.fingerprint(data.sdp);
  if (restart && pinned !== fp) throw Error("Host identity changed.");
  pinned = fp;
  await pc.setRemoteDescription(data.sdp);
}

// Prefer efficient encoders where the runtime exposes them. Keep every
// negotiated fallback and let WebRTC allocate the actual hardware encoder.
async function preferVideoCodec(pc) {
  const codecs = globalThis.RTCRtpSender?.getCapabilities?.("video")?.codecs;
  if (!codecs?.length) return;
  const formats = ["video/H264", "video/VP8", "video/VP9", "video/AV1"]
    .filter(type => codecs.some(c => c.mimeType === type));
  if (!formats.length) return;
  let choice = formats[0];
  if (navigator.mediaCapabilities?.encodingInfo) {
    const checks = formats.map(async contentType => {
      try {
        const result = await navigator.mediaCapabilities.encodingInfo({
          type:"webrtc", video:{contentType, width:1920, height:1080, bitrate:4000000, framerate:30}
        });
        return result.supported && result.smooth && result.powerEfficient;
      } catch { return false; }
    });
    const results = await Promise.race([Promise.all(checks), new Promise(resolve => setTimeout(() => resolve([]), 300))]);
    choice = formats[results.indexOf(true)] || choice;
  }
  if (pc !== peerConnection) return;
  const ordered = [...codecs].sort((a,b) => Number(b.mimeType === choice) - Number(a.mimeType === choice));
  for (const transceiver of pc.getTransceivers()) {
    if (transceiver.receiver.track.kind !== "video") continue;
    try { transceiver.setCodecPreferences?.(ordered); }
    catch (error) { console.warn("Using WebRTC codec order", error.name); }
  }
}

function setupClientPeerConnection() {
  peerConnection = new RTCPeerConnection(getIceConfiguration());
  watchPeer(peerConnection);
  pointerChannel = peerConnection.createDataChannel("pointer", { ordered: false, maxRetransmits: 0 });
  peerConnection.ontrack = receiveTrack;

  // Create data channels
  screenChannel = peerConnection.createDataChannel("screen");
  inputChannel = peerConnection.createDataChannel("input");
  fileChannel = peerConnection.createDataChannel("file");
  setupFileChannelHandlers(fileChannel);
  setupClientInputChannelHandlers(inputChannel);
  primaryReceiver = peerConnection.addTransceiver("video", { direction: "recvonly" });
  secondaryReceiver = peerConnection.addTransceiver("video", { direction: "recvonly" });
  peerConnection.addTransceiver("audio", { direction: "recvonly" });
  
  screenChannel.onopen = () => {
    console.log("Screen data channel opened on client side — waiting for frames");
    updateLayout();
  };
  screenChannel.onerror = (err) => {
    console.error("Client screen channel error:", err);
  };
  screenChannel.onmessage = (e) => {
    remoteScreenVideo.classList.add("fallback-hidden");
    remoteScreenImg.classList.add("fallback-active");
    remoteScreenImg.src = "data:image/jpeg;base64," + e.data;
  };
  
}

function startClientClipboardSync() {
  window.onfocus = async () => {
    if (activeRole === "client" && viewerClipboard.checked && clipboardAllowed && inputChannel?.readyState === "open") {
      try {
        const text = await invoke("read_clipboard");
        if (viewerClipboard.checked && clipboardAllowed && text && text.length <= 12000 && text !== lastSentClipboardText) {
          lastSentClipboardText = text;
          inputChannel.send(JSON.stringify({ type: "clipboard", text }));
          console.log("Synced client clipboard update to remote host");
        }
      } catch (e) {
        console.error("Client clipboard sync error:", e);
      }
    }
  };
}

btnClientDisconnect.addEventListener("click", () => {
  resetSession();
  btnClientConnect.textContent = "Connect";
  btnClientConnect.disabled = false;
});

// ----------------------------------------------------
// 3. INPUT INTERCEPTIONS (CLIENT SIDE)
// ----------------------------------------------------
const pressedKeys = new Set();
const pressedButtons = new Set();
let lastPoint = { x: 0.5, y: 0.5 };

function sendInput(event) {
  if (inputChannel?.readyState === "open") inputChannel.send(JSON.stringify(event));
}

function sendPermissions() {
  sendInput({ type: "permissions", paused: desktopPaused, control: !desktopPaused && checkAllowInput.checked,
    clipboard: !desktopPaused && checkAllowClipboard.checked, files: !desktopPaused && checkFiles.checked, second: !!secondStream });
}

function releaseInputs() {
  if (activeRole === "client") sendInput({ type: "release" });
  for (const keycode of pressedKeys) invoke("send_key_event", { keycode, down: false });
  for (const button of pressedButtons) invoke("send_mouse_click", { button, down: false, ...lastPoint });
  pressedKeys.clear();
  pressedButtons.clear();
}
checkAllowInput.onchange = () => {
  if (!checkAllowInput.checked) releaseInputs();
  sendPermissions();
};
checkAllowClipboard.onchange = sendPermissions;
checkFiles.onchange = () => {
  if (!checkFiles.checked) {
    receivedChunks = [];
    incomingFileInfo = null;
    hideFileProgressOverlay();
  }
  sendPermissions();
};
window.addEventListener("blur", () => {
  if (activeRole === "client") {
    releaseInputs();
    document.exitPointerLock?.();
  }
});

function applyControl(event) {
  if (desktopPaused || activeRole !== "host" || checkAllowInput.disabled || !checkAllowInput.checked || isReconnecting) return;
  if (requestedLayout === "second") return;
  if (feedback.quiet && Date.now() - lastMotion > 8000) {
    feedback.quiet = false;
    tuneSession();
  }
  lastMotion = Date.now();
  const { type, x, y, button, keycode, down, seq, dx, dy } = event;
  if (type === "key") {
    if (!Number.isInteger(keycode) || keycode < 1 || keycode > 254 || typeof down !== "boolean") return;
    if (down) pressedKeys.add(keycode);
    else if (!pressedKeys.delete(keycode)) return;
    invoke("send_key_event", { keycode, down });
  } else if (type === "wheel") {
    if (Number.isSafeInteger(dx) && Number.isSafeInteger(dy)) invoke("send_wheel", { dx, dy });
  } else if (type === "move" || type === "click") {
    if (![x,y].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || !Number.isSafeInteger(seq)) return;
    if (type === "move" && seq <= appliedSequence) return;
    appliedSequence = Math.max(appliedSequence, seq);
    lastPoint = { x, y };
    if (type === "move") invoke("send_mouse_move", lastPoint);
    else if ([0,1,2].includes(button) && typeof down === "boolean") {
      if (down) pressedButtons.add(button);
      else if (!pressedButtons.delete(button)) return;
      invoke("send_mouse_click", { button, down, x, y });
    }
  }
}

function viewport(target) {
  return LinkProtocol.contentRect(target.getBoundingClientRect(),
    target.videoWidth || target.naturalWidth, target.videoHeight || target.naturalHeight);
}

function position(e) {
  const rect = viewport(e.currentTarget);
  if (!rect.width || !rect.height) return null;
  const locked = document.pointerLockElement === e.currentTarget;
  const x = locked ? virtualMouseX + (e.type === "mousemove" ? e.movementX / rect.width : 0) : (e.clientX - rect.left) / rect.width;
  const y = locked ? virtualMouseY + (e.type === "mousemove" ? e.movementY / rect.height : 0) : (e.clientY - rect.top) / rect.height;
  if (!locked && e.type !== "pointerup" && !e.buttons && (x < 0 || x > 1 || y < 0 || y > 1)) return null;
  if (!locked && e.type === "pointerdown" && (x < 0 || x > 1 || y < 0 || y > 1)) return null;
  virtualMouseX = Math.max(0, Math.min(1, x));
  virtualMouseY = Math.max(0, Math.min(1, y));
  return { x: virtualMouseX, y: virtualMouseY };
}

function canControl() {
  return activeRole === "client" && layout.value !== "second" && controlAllowed && !isReconnecting && inputChannel?.readyState === "open";
}

for (const target of [remoteScreenVideo, remoteScreenImg]) {
  target.addEventListener("mousemove", e => {
    if (!canControl()) return;
    const point = position(e);
    if (!point) return;
    const rect = viewport(target);
    const box = document.getElementById("viewport-container").getBoundingClientRect();
    Object.assign(localCursorEcho.style, { display:"block",
      left: rect.left - box.left + point.x * rect.width + "px",
      top: rect.top - box.top + point.y * rect.height + "px" });
    const event = { type: "move", ...point, seq: ++sequence };
    if (e.buttons || pointerChannel?.readyState !== "open") {
      if (inputChannel.bufferedAmount < 4096) sendInput(event);
    }
    else if (pointerChannel.bufferedAmount < 4096) pointerChannel.send(JSON.stringify(event));
  });
  target.addEventListener("mouseleave", () => { localCursorEcho.style.display = "none"; });
  for (const type of ["pointerdown", "pointerup"]) target.addEventListener(type, e => {
    if (!canControl() || e.button < 0 || e.button > 2) return;
    const point = position(e);
    if (!point) return;
    e.preventDefault();
    const down = type === "pointerdown";
    if (down) {
      target.focus();
      if (!document.pointerLockElement) target.setPointerCapture(e.pointerId);
    }
    sendInput({ type:"click", button:[0,2,1][e.button], down, ...point, seq:++sequence });
  });
  target.addEventListener("pointercancel", releaseInputs);
  target.addEventListener("contextmenu", e => e.preventDefault());
  target.addEventListener("dblclick", () => {
    if (canControl()) target.requestPointerLock?.()?.catch(console.warn);
  });
  target.addEventListener("wheel", e => {
    if (!canControl() || !position(e)) return;
    e.preventDefault();
    const scale = [1, 40, 800][e.deltaMode] || 1;
    sendInput({ type:"wheel", dx:Math.round(e.deltaX * scale), dy:Math.round(e.deltaY * scale) });
  }, { passive:false });
  target.addEventListener("blur", releaseInputs);
}
document.addEventListener("pointerlockchange", () => {
  if (!document.pointerLockElement) releaseInputs();
});
for (const type of ["keydown","keyup"]) window.addEventListener(type, e => {
  if (!canControl() || ![remoteScreenVideo,remoteScreenImg].includes(document.pointerLockElement || document.activeElement)) return;
  const keycode = LinkProtocol.key(e.code);
  if (!keycode || (keycode === 27 && document.pointerLockElement)) return;
  e.preventDefault();
  sendInput({ type:"key", keycode, down:type === "keydown" });
});

const autoInstall = document.getElementById("auto-install");
const updateStatus = document.getElementById("update-status");
const checkButton = document.getElementById("check-updates");
let checking = false, installing = false, lastChecked = 0;

async function checkForUpdatesSilently(manual = false) {
  if (checking || installing || activeRole || updateDialog.classList.contains("open")) return;
  checking = checkButton.disabled = true;
  lastChecked = Date.now();
  updateStatus.textContent = "Checking for updates…";
  try {
    const update = await invoke("check_for_update");
    if (!update?.update_available) {
      updateStatus.textContent = "You have the latest stable version.";
      return;
    }
    updateStatus.textContent = "Version " + update.latest_version + " available";
    if (activeRole) { lastChecked = 0; return; }
    showUpdateDialog(update);
    if (!manual && viewSelection.classList.contains("active") && localStorage.getItem("auto-install") === "yes")
      await btnUpdateAccept.onclick();
  } catch {
    updateStatus.textContent = "Could not check for updates. Try again when online.";
  } finally { checking = checkButton.disabled = false; }
}
checkButton.onclick = () => checkForUpdatesSilently(true);
setInterval(() => {
  if (Date.now() - lastChecked >= 6 * 3600000) checkForUpdatesSilently();
}, 60000);
window.addEventListener("online", () => {
  checkForUpdatesSilently();
  if (activeRole === "host" && signalUrl) {
    if (sigWs && !pending) {
      const oldSocket = sigWs;
      sigWs = null;
      oldSocket.close();
    }
    hostOnline();
  }
  if (activeRole === "client" && isReconnecting) attemptReconnection();
});
listen("update-progress", ({payload}) => {
  if (!installing) return;
  if (payload.verifying) {
    updateProgressLabel.textContent = "Verifying signature and installing…";
    updateProgressBar.style.width = "100%";
  } else {
    updateProgressLabel.textContent = "Downloaded " + (payload.received/1048576).toFixed(1) + " MB";
    if (payload.total) updateProgressBar.style.width = Math.min(100,100*payload.received/payload.total) + "%";
  }
}).catch(console.warn);

function showUpdateDialog(update) {
  updateTitle.textContent = "LinkUp v" + update.latest_version;
  updateDetails.textContent = "Installed v" + update.current_version + "\n\n" + (update.notes || "A new version is available.");
  updateProgressContainer.style.display = "none";
  setModal(updateDialog, true);
  btnUpdateDecline.focus();
  btnUpdateDecline.onclick = () => setModal(updateDialog, false);
  btnUpdateAccept.onclick = async () => {
    if (activeRole || installing) return;
    installing = true;
    updateButtonRow.style.display = "none";
    updateProgressContainer.style.display = "block";
    updateProgressBar.style.width = "0%";
    updateProgressLabel.textContent = "Downloading signed update…";
    try {
      await invoke("apply_update", {version:update.latest_version});
    } catch (e) {
      updateProgressLabel.textContent = "Update failed. " + String(e);
      updateButtonRow.style.display = "flex";
      installing = false;
    }
  };
}

// LATENCY & NETWORK HUD DIAGNOSTICS
// ----------------------------------------------------
const qualityMenu = document.getElementById("quality");
const layout = document.getElementById("view-mode");
const viewportBox = document.getElementById("viewport-container");
const secondary = document.getElementById("second-screen");
const shareSecond = document.getElementById("share-second");
const extraSource = document.getElementById("extra-source");
const sourceStatus = document.getElementById("source-status");
const clipButton = document.getElementById("toggle-clipboard");
const shortcutMenu = document.getElementById("shortcuts");
const soundButton = document.getElementById("toggle-sound");
const statsButton = document.getElementById("toggle-stats");
const fullButton = document.getElementById("toggle-fullscreen");
let secondStream, secondSender, primaryReceiver, secondaryReceiver;
let profile = "balanced", requestedLayout = "primary";
let pressure = { level: 0, healthy: 0 };
let feedback = {}, lastMotion = 0, tuning = false, encoderInfo = "";
let lastApplied = new WeakMap();
let lastFileTimer;

function resetStreaming() {
  clearTimeout(lastFileTimer);
  secondStream?.getTracks().forEach(track => track.stop());
  secondary.srcObject = null;
  secondStream = secondSender = primaryReceiver = secondaryReceiver = null;
  extraSource.hidden = secondary.hidden = hudStats.hidden = true;
  statsButton.setAttribute("aria-expanded", "false");
  shareSecond.textContent = "Share a second screen";
  shareSecond.disabled = false;
  sourceStatus.textContent = "View only";
  layout.disabled = soundButton.disabled = shortcutMenu.disabled = clipButton.disabled = true;
  clipButton.setAttribute("aria-pressed", "false");
  soundButton.textContent = "Audio off";
  remoteScreenVideo.muted = true;
  layout.value = requestedLayout = viewportBox.dataset.layout = "primary";
  profile = "balanced";
  pressure = { level: 0, healthy: 0 };
  feedback = {};
  encoderInfo = "";
  lastMotion = 0;
  lastApplied = new WeakMap();
  tuning = false;
  if (document.fullscreenElement === viewRemoteView) document.exitFullscreen().catch(console.warn);
}

function updateLayout() {
  const mode = layout.disabled ? "primary" : layout.value;
  viewportBox.dataset.layout = mode;
  secondary.hidden = mode === "primary";
  remoteHostInfo.textContent = controlAllowed && mode !== "second" ? "Control · 1" : "View only";
  viewRemoteView.classList.toggle("control-enabled", controlAllowed && mode !== "second");
  shortcutMenu.disabled = !controlAllowed || mode === "second";
  clipButton.disabled = !clipboardAllowed;
  clipButton.setAttribute("aria-pressed", String(viewerClipboard.checked && clipboardAllowed));
  clipButton.title = clipboardAllowed ? "Toggle clipboard sync" : "Clipboard disabled by host";
  remoteHostInfo.title = "Control applies to screen 1. Double-click to lock the pointer.";
  if (mode === "second" || !controlAllowed) {
    releaseInputs();
    document.exitPointerLock?.();
  }
  localCursorEcho.style.display = "none";
}

function sendPreferences() {
  sendInput({ type:"preferences", profile:qualityMenu.value, layout:layout.value });
}

layout.onchange = () => { updateLayout(); sendPreferences(); };
qualityMenu.onchange = () => {
  localStorage.setItem("linkup_quality", qualityMenu.value);
  sendPreferences();
};
const savedQuality = localStorage.getItem("linkup_quality");
if (LinkStream.valid(savedQuality)) qualityMenu.value = savedQuality;

statsButton.onclick = () => {
  hudStats.hidden = !hudStats.hidden;
  statsButton.setAttribute("aria-expanded", String(!hudStats.hidden));
};
clipButton.onclick = () => {
  viewerClipboard.checked = !viewerClipboard.checked;
  clipButton.setAttribute("aria-pressed", String(viewerClipboard.checked));
  sendInput({type:"opt-in", clipboard:viewerClipboard.checked});
};
shortcutMenu.onchange = () => {
  const keys = {switch:[18,9], desktop:[91,68], escape:[27], command:[91,9]}[shortcutMenu.value];
  shortcutMenu.value = "";
  if (!canControl() || !keys) return;
  releaseInputs();
  for (const keycode of keys) sendInput({type:"key", keycode, down:true});
  for (const keycode of keys.reverse()) sendInput({type:"key", keycode, down:false});
  remoteScreenVideo.focus();
};
soundButton.onclick = async () => {
  remoteScreenVideo.muted = !remoteScreenVideo.muted;
  try { await remoteScreenVideo.play(); } catch { remoteScreenVideo.muted = true; }
  soundButton.textContent = remoteScreenVideo.muted ? "Audio off" : "Audio on";
};
fullButton.hidden = false;
fullButton.onclick = async () => {
  if (!document.fullscreenEnabled) return invoke("toggle_fullscreen");
  if (document.fullscreenElement) await document.exitFullscreen();
  else await viewRemoteView.requestFullscreen();
};

async function removeSecond() {
  const stream = secondStream;
  if (!stream) return;
  secondStream = null;
  requestedLayout = "primary";
  stream.getTracks().forEach(track => track.stop());
  shareSecond.textContent = "Share a second screen";
  sourceStatus.textContent = "View only";
  sendPermissions();
  const sender = secondSender;
  await sender?.replaceTrack(null).catch(console.warn);
  if (sender === secondSender) tuneSession();
}

shareSecond.onclick = async () => {
  const pc = peerConnection;
  const sender = secondSender;
  if (!pc || !sender || shareSecond.disabled) return;
  shareSecond.disabled = true;
  let stream;
  try {
    if (secondStream) return await removeSecond();
    stream = await navigator.mediaDevices.getDisplayMedia({ video:{ frameRate:{ideal:30,max:60} }, audio:false });
    const track = stream.getVideoTracks()[0];
    if (pc !== peerConnection || !track) return;
    track.enabled = !desktopPaused;
    await sender.replaceTrack(track);
    if (pc !== peerConnection || track.readyState === "ended") return;
    lastApplied.delete(sender);
    secondStream = stream;
    track.onended = () => { if (stream === secondStream) removeSecond(); };
    shareSecond.textContent = "Stop second screen";
    sourceStatus.textContent = "Shared · view only";
    sendPermissions();
    tuneSession();
  } catch (error) {
    if (pc === peerConnection) sourceStatus.textContent = error.name === "NotAllowedError" ? "Sharing cancelled" : "Second screen unavailable";
  } finally {
    if (stream && stream !== secondStream) stream.getTracks().forEach(track => track.stop());
    if (pc === peerConnection) shareSecond.disabled = false;
  }
};

function receiveTrack(event) {
  const { track, transceiver } = event;
  if (event.currentTarget !== peerConnection) return;
  const target = transceiver === secondaryReceiver ? secondary : remoteScreenVideo;
  const stream = target.srcObject || new MediaStream();
  if (!stream.getTracks().includes(track)) stream.addTrack(track);
  target.srcObject = stream;
  if (track.kind === "audio") soundButton.disabled = false;
  target.play().catch(console.warn);
}

function senderOptions(sender, available) {
  const second = sender === secondSender;
  const mode = secondStream ? requestedLayout : "primary";
  const share = mode === "split" ? .5 : mode === "pip" ? (second ? .25 : .75) : 1;
  const active = second ? mode !== "primary" : mode !== "second";
  const idle = feedback.quiet && Date.now() - lastMotion > 8000;
  return { active, ...LinkStream.limits(profile, pressure.level, sender.track.getSettings().height,
    available, share, idle) };
}

async function tuneSession(available = 0) {
  const pc = peerConnection;
  if (!pc || activeRole !== "host" || pc.connectionState !== "connected" || tuning) return;
  tuning = true;
  try {
    for (const sender of pc.getSenders()) {
      if (pc !== peerConnection || sender.track?.kind !== "video") continue;
      const options = senderOptions(sender, available);
      const key = JSON.stringify([profile, options]);
      if (lastApplied.get(sender) === key) continue;
      const params = sender.getParameters();
      if (!params.encodings?.length) continue;
      Object.assign(params.encodings[0], options);
      const hint = LinkStream.profiles[profile].hint;
      if ("contentHint" in sender.track) sender.track.contentHint = hint;
      try {
        await sender.setParameters(params);
        lastApplied.set(sender, key);
      } catch (error) { console.warn("Encoder settings unavailable", error.name); }
      if (localTauriFrameUnlisten && !second) {
        invoke("update_capture_params", { quality:[82,65,48,32][pressure.level], sleepMs:Math.round(1000/options.maxFramerate) }).catch(console.warn);
      }
    }
  } finally { if (pc === peerConnection) tuning = false; }
}

function streamMessage(event) {
  if (event.type === "preferences") {
    if (LinkStream.valid(event.profile)) profile = event.profile;
    if (secondStream && ["second","primary","pip","split"].includes(event.layout)) {
      if (event.layout === "second") releaseInputs();
      requestedLayout = event.layout;
    }
    tuneSession();
    return true;
  }
  if (event.type !== "network") return false;
  const { loss, dropped, jitter, quiet } = event;
  if ([loss,dropped,jitter].every(n => Number.isFinite(n) && n >= 0 && n <= 10000))
    feedback = { loss, dropped, jitter, quiet:quiet === true };
  return true;
}

function startHudDiagnostics() {
  clearInterval(hudInterval);
  const pc = peerConnection;
  let previous = new Map(), quietSamples = 0, polling = false;
  async function poll() {
    if (polling || pc !== peerConnection || pc.connectionState !== "connected") return;
    polling = true;
    try {
      const stats = await pc.getStats();
      if (pc !== peerConnection) return;
      const sample = LinkStream.measure(stats, previous);
      previous = stats;
      if (activeRole === "host") {
        pressure = LinkStream.adapt(pressure, { ...sample, ...feedback });
        // Quantize capacity to avoid rewriting sender parameters on small fluctuations.
        const available = sample.available > 0 ? Math.max(100000, Math.floor(sample.available / 100000) * 100000) : 0;
        await tuneSession(available);
        if (pc === peerConnection) sendInput({ type:"encoder", ms:sample.encode, efficient:sample.hardware });
        return;
      }
      const { loss, dropped, jitter, bitrate } = sample;
      const selected = layout.value === "second" ? secondaryReceiver : primaryReceiver;
      const video = sample.videos.find(v => v.mid === selected?.mid) || sample.videos[0];
      quietSamples = video?.width && bitrate < 110000 ? quietSamples + 1 : 0;
      sendInput({ type:"network", loss, dropped, jitter, quiet:quietSamples >= 4 });
      hudType.textContent = sample.path;
      hudPing.textContent = sample.rtt ? sample.rtt + " ms" : "— ms";
      hudRes.textContent = video?.width ? video.width + "×" + video.height : "—";
      hudFps.textContent = (video?.fps ?? "—") + " fps";
      hudRate.textContent = (bitrate / 1e6).toFixed(2) + " Mbps";
      document.getElementById("hud-codec").textContent = video?.codec || "Codec —";
      document.getElementById("hud-jitter").textContent = jitter + " ms jitter";
      document.getElementById("hud-loss").textContent = loss.toFixed(1) + "% loss";
      document.getElementById("hud-encode").textContent = encoderInfo || "Encode —";
    } catch (err) { console.warn("Stream stats unavailable", err.message); }
    finally { polling = false; }
  }
  poll();
  hudInterval = setInterval(poll, 2000);
}

// ----------------------------------------------------
// WEBRTC FILE TRANSFER CHANNEL
// ----------------------------------------------------
function setupFileChannelHandlers(channel) {
  channel.binaryType = "arraybuffer";
  
  channel.onmessage = (event) => {
    if (desktopPaused || channel !== fileChannel || activeRole !== "host" || !checkFiles.checked) return;
    if (typeof event.data === "string") {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg?.type === "file-meta") {
        if (!Number.isSafeInteger(msg.size) || msg.size < 0 || msg.size > 256 * 1024 * 1024 || typeof msg.name !== "string") return;
        receivedChunks = [];
        clearTimeout(lastFileTimer);
        incomingFileInfo = { name: msg.name, size: msg.size };
        showFileProgressOverlay(msg.name, "Receiving...", 0);
      } else if (msg?.type === "file-eof" && incomingFileInfo && (incomingFileInfo.bytes || 0) === incomingFileInfo.size) {
        const blob = new Blob(receivedChunks);
        const url = URL.createObjectURL(blob);
        
        const a = document.createElement("a");
        a.href = url;
        a.download = incomingFileInfo.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showFileProgressOverlay(incomingFileInfo.name, "Complete", 100);
        lastFileTimer = setTimeout(() => {
          hideFileProgressOverlay();
          incomingFileInfo = null;
          receivedChunks = [];
        }, 1500);
      }
    } else {
      // Binary chunk received
      if (!incomingFileInfo || !event.data.byteLength) return;
      incomingFileInfo.bytes = (incomingFileInfo.bytes || 0) + event.data.byteLength;
      if (incomingFileInfo.bytes > incomingFileInfo.size || receivedChunks.length >= 16384) {
        incomingFileInfo = null;
        receivedChunks = [];
        hideFileProgressOverlay();
        return;
      }
      receivedChunks.push(event.data);
      
      const currentBytes = incomingFileInfo.bytes;
      if (incomingFileInfo) {
        const progress = Math.round((currentBytes / incomingFileInfo.size) * 100);
        updateFileProgressOverlay(progress);
      }
    }
  };
}

function setupClientInputChannelHandlers(channel) {
  channel.onopen = () => {
    channel.send(JSON.stringify({ type:"opt-in", clipboard:viewerClipboard.checked }));
    sendPreferences();
    console.log("Client input channel opened. Starting heartbeat ping loop.");
    lastHeartbeatTime = Date.now();
    isReconnecting = false;
    
    // Hide overlay on open
    const overlay = document.getElementById("reconnection-overlay");
    if (overlay) {
      overlay.style.display = "none";
    }
    
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
    }
    
    heartbeatInterval = setInterval(() => {
      if (channel.readyState === "open") {
        channel.send(JSON.stringify({ type: "ping" }));
      }
      
      const timeSinceLastHeartbeat = Date.now() - lastHeartbeatTime;
      if (timeSinceLastHeartbeat > 6000) { // 6 seconds timeout (3 missed heartbeats)
        console.warn(`Heartbeat timeout. Last received ${timeSinceLastHeartbeat}ms ago.`);
        triggerReconnectionFlow();
      }
    }, 2000);
  };
  
  channel.onmessage = (event) => {
    if (channel !== inputChannel) return;
    try {
      const data = JSON.parse(event.data);
      if (data.type === "pong") {
        lastHeartbeatTime = Date.now();
        if (isReconnecting && peerConnection?.connectionState === "connected") recovered();
      } else if (data.type === "end") {
        resetSession();
      } else if (data.type === "permissions") {
        pausedNotice.hidden = data.paused !== true;
        controlAllowed = data.control === true;
        clipboardAllowed = data.clipboard === true;
        btnTransferFile.disabled = data.files !== true;
        if (btnTransferFile.disabled) {
          clearTimeout(lastFileTimer);
          hideFileProgressOverlay();
        }
        if (!controlAllowed) document.exitPointerLock?.();
        layout.disabled = data.second !== true;
        if (layout.disabled) layout.value = "primary";
        updateLayout();
      } else if (data.type === "encoder" && Number.isFinite(data.ms)) {
        encoderInfo = data.ms + " ms encode" + (data.efficient ? " · efficient" : "");
      } else if (data.type === "clipboard") {
        if (!viewerClipboard.checked || !clipboardAllowed || typeof data.text !== "string" || data.text.length > 12000) return;
        // Sync clipboard from Host to Client natively
        invoke("write_clipboard", { text: data.text }).catch(console.error);
        lastSentClipboardText = data.text; // Prevent echo loop
      }
    } catch (e) {
      console.warn("Error parsing inputChannel message:", e);
    }
  };
  
  channel.onclose = () => {
    if (channel !== inputChannel) return;
    console.log("Client input channel closed.");
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
  };
}

function recovered() {
  clearTimeout(deadline);
  clearTimeout(reconnectTimer);
  isReconnecting = false;
  reconnectAttempts = 0;
  lastHeartbeatTime = Date.now();
  document.getElementById("reconnection-overlay")?.remove();
  if (activeRole === "host") {
    hostStatusText.textContent = "Connected";
    hostStatusDot.className = "status-dot green";
    sendPermissions();
  }
}

function triggerReconnectionFlow() {
  if (isReconnecting || !connectedOnce) return;
  isReconnecting = true;
  releaseInputs();
  deadline = setTimeout(() => {
    if (activeRole === "client") failClient("Session expired. Pair again with a fresh code.");
    else resetSession();
  }, 30000);
  if (activeRole === "host") {
    hostStatusText.textContent = "Connection lost · waiting up to 30 seconds";
    return;
  }
  showReconnectionOverlay();
  reconnectTimer = setTimeout(attemptReconnection, 2000);
}

async function attemptReconnection() {
  if (!isReconnecting || routeBusy || reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) return;
  clearTimeout(reconnectTimer);
  const session = generation;
  routeBusy = true;
  document.getElementById("reconnection-status-text").textContent =
    "Restoring session · " + (++reconnectAttempts) + " of " + MAX_RECONNECT_ATTEMPTS;
  try {
    await negotiate(true);
  } catch (err) { console.warn("ICE restart failed", err.message); }
  finally {
    if (session === generation) {
      routeBusy = false;
      if (isReconnecting) reconnectTimer = setTimeout(attemptReconnection, 3000);
    }
  }
}

function showReconnectionOverlay() {
  let overlay = document.getElementById("reconnection-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "reconnection-overlay";
    overlay.className = "dialog open";
    overlay.innerHTML = `
      <div class="panel">
        <h2>Connection interrupted</h2>
        <p id="reconnection-status-text" role="status"></p>
        <div class="actions">
          <button class="btn secondary" id="btn-reconnect-cancel">Cancel</button>
          <button class="btn" id="btn-reconnect-now">Retry now</button>
        </div>
      </div>
    `;
    viewRemoteView.appendChild(overlay);
    
    document.getElementById("btn-reconnect-cancel").onclick = () => {
      cancelReconnection();
    };
    document.getElementById("btn-reconnect-now").onclick = () => {
      attemptReconnection();
    };
  }
  overlay.style.display = "flex";
  document.getElementById("reconnection-status-text").textContent = "Attempting to restore session...";
}

function cancelReconnection() { resetSession(); }

function triggerFileSend(file) {
  if (btnTransferFile.disabled || fileProgressHud.style.display === "flex") return;
  if (file.size > 256 * 1024 * 1024) return alert("Choose a file up to 256 MB.");
  if (!fileChannel || fileChannel.readyState !== "open") {
    alert("P2P file transfer channel is not open yet.");
    return;
  }
  
  showFileProgressOverlay(file.name, "Sending...", 0);
  
  // Send file metadata
  fileChannel.send(JSON.stringify({
    type: "file-meta",
    name: file.name,
    size: file.size
  }));
  
  const channel = fileChannel;
  const chunkSize = 16384;
  let offset = 0;
  const pump = () => pumpChunk().catch(err => {
    if (fileChannel !== channel) return;
    console.warn("Transfer interrupted", err.message);
    hideFileProgressOverlay();
    alert("Transfer interrupted. Select the file again to retry.");
  });
  const pumpChunk = async () => {
    if (fileChannel === channel && channel.readyState === "open" && !btnTransferFile.disabled) {
      if (isReconnecting || channel.bufferedAmount > 65536 || inputChannel?.bufferedAmount > 2048) {
        lastFileTimer = setTimeout(pump, 60);
        return;
      }
      if (offset === file.size) {
        channel.send(JSON.stringify({type:"file-eof"}));
        showFileProgressOverlay(file.name, "Complete", 100);
        lastFileTimer = setTimeout(hideFileProgressOverlay, 1500);
        return;
      }
      const chunk = await file.slice(offset, offset + chunkSize).arrayBuffer();
      if (fileChannel !== channel || channel.readyState !== "open" || btnTransferFile.disabled) return;
      if (isReconnecting) { lastFileTimer = setTimeout(pump, 100); return; }
      channel.send(chunk);
      offset += chunk.byteLength;
      updateFileProgressOverlay(Math.round(offset * 100 / file.size));
      // Keep large transfers below ~2 Mbps and yield to video and input.
      lastFileTimer = setTimeout(pump, qualityMenu.value === "saver" ? 200 : 70);
      return;
    }
  };
  pump();
}

function showFileProgressOverlay(name, status, percent) {
  if (!fileProgressHud) return;
  fileProgressHud.style.display = "flex";
  fileProgressName.textContent = name;
  fileProgressStatus.textContent = status;
  fileProgressPercent.textContent = `${percent}%`;
  fileProgressBar.style.width = `${percent}%`;
}

function updateFileProgressOverlay(percent) {
  if (!fileProgressPercent || !fileProgressBar) return;
  fileProgressPercent.textContent = `${percent}%`;
  fileProgressBar.style.width = `${percent}%`;
}

function hideFileProgressOverlay() {
  if (fileProgressHud) fileProgressHud.style.display = "none";
}

// ----------------------------------------------------
// WEB VIEW BACKGROUND KEEP ALIVE
// ----------------------------------------------------
let silentAudioInterval = null;
let audioContext = null;

function keepWebviewAlive() {
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const buffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate);
    
    const playSilence = () => {
      if (!audioContext || audioContext.state === "closed") return;
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      source.start();
    };
    
    playSilence();
    silentAudioInterval = setInterval(playSilence, 1500);
    console.log("Silent audio loop started to prevent background throttling.");
  } catch (e) {
    console.warn("Could not start silent audio loop:", e);
  }
}

function stopKeepWebviewAlive() {
  if (silentAudioInterval) {
    clearInterval(silentAudioInterval);
    silentAudioInterval = null;
  }
  if (audioContext) {
    try { audioContext.close(); } catch(e){}
    audioContext = null;
  }
}

// ----------------------------------------------------
// INITIALIZATION
// ----------------------------------------------------
window.addEventListener("DOMContentLoaded", () => {
  loadSettings();

  

  inputHostCode.addEventListener("keydown", e => {
    if (e.key === "Enter") btnClientConnect.click();
  });
  // Hook up file select buttons
  if (btnTransferFile) {
    btnTransferFile.addEventListener("click", () => {
      inputFileSelect.click();
    });
  }
  
  if (inputFileSelect) {
    inputFileSelect.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (file) {
        triggerFileSend(file);
      }
    });
  }

  showScreen(viewSelection);

  // Check for updates silently on startup
  checkForUpdatesSilently();
});
