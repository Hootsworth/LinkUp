// Two isolated browser peers, synthetic capture and no native input injection.
const { chromium } = require("playwright-core");
const { start } = require("../signaling-server/server");
const assert = require("node:assert/strict");
const path = require("node:path");

async function test() {
  const localRelay = !!process.env.TEST_TURN_URL;
  const provider = process.env.TEST_PROVIDER;
  if (provider && provider !== "turnix") throw Error("Expected turnix");
  const forced = localRelay || !!process.env.TEST_FORCE_RELAY || !!provider;
  if (localRelay && (process.env.TEST_PUBLIC || process.env.TEST_SIGNAL_URL || process.env.TEST_LAN))
    throw Error("Use TEST_FORCE_RELAY for a hosted Worker, or TEST_TURN_URL for local signaling.");
  let issued = 0;
  const server = await start(0, "127.0.0.1", localRelay ? () => {
    issued++;
    return [{ urls: process.env.TEST_TURN_URL, username: process.env.TEST_TURN_USER,
      credential: process.env.TEST_TURN_PASSWORD }];
  } : null);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args:["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  try {
    const lan = !!process.env.TEST_LAN;
    const viewport = process.env.TEST_COMPACT ? {width:540,height:520} : {width:900,height:700};
    const open = async () => {
      const page = await browser.newPage({viewport});
      page.setDefaultTimeout(forced || process.env.TEST_PUBLIC ? 30000 : 12000);
      page.on("pageerror", error => console.error(error.message));
      page.on("dialog", async dialog => { console.error(dialog.message()); await dialog.dismiss(); });
      await page.route("https://**/*", route => route.abort());
      await page.addInitScript(url => {
        window.calls = [];
        window.__TAURI__ = {
          event:{ listen:async () => () => {} },
          core:{invoke:async (cmd,args) => {
            if (cmd === "desktop_state") return window.desktopState || "local";
            if (cmd === "pair_lan") return window.lanExchange(args.offer);
            if (cmd === "discover_hosts" && window.lanExchange) return ["127.0.0.1"];
            if (cmd.startsWith("send_")) calls.push([cmd,args]);
            if (cmd === "get_local_ip") return "127.0.0.1";
            if (cmd === "start_lan") return true;
            if (cmd === "get_displays" || cmd === "discover_hosts") return [];
            return null;
          }}
        };
        if (url !== null) localStorage.setItem("linkup_sig_url",url);
        navigator.mediaDevices.getDisplayMedia = async () => {
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 360;
          setInterval(() => canvas.getContext("2d").fillRect(0,0,640,360),100);
          return canvas.captureStream(10);
        };
      },process.env.TEST_PUBLIC ? null : process.env.TEST_SIGNAL_URL || "ws://127.0.0.1:" + server.address().port);
      await page.goto("file://" + path.resolve("src/index.html"));
      if (forced || !process.env.TEST_PUBLIC) await page.evaluate(forced => {
        getIceConfiguration = () => ({iceServers:[], iceTransportPolicy:forced ? "relay" : "all"});
      }, forced);
      if (provider) {
        page.on("console", msg => {
          if (msg.text().startsWith("Relay test:")) console.log(msg.text());
        });
        await page.evaluate(provider => {
          const parse = LinkProtocol.relayServers;
          const domain = ".turnix.io:";
          LinkProtocol.relayServers = raw => {
            const servers = parse(raw).map(s => ({...s, urls:s.urls.filter(u => u.includes(domain))}))
              .filter(s => s.urls.length);
            console.log("Relay test:", provider, servers.length, "of", parse(raw).length);
            return servers;
          };
          const watch = watchPeer;
          watchPeer = pc => {
            watch(pc);
            pc.onicecandidateerror = e => console.log("Relay test: ICE error", e.errorCode, e.errorText);
            pc.onicecandidate = e => {
              if (e.candidate?.type === "relay") console.log("Relay test: allocated",e.candidate.relayProtocol);
            };
          };
        },provider);
      }
      return page;
    };
    const host = await open(), viewer = await open();
    if (process.env.TEST_PUBLIC) {
      await viewer.evaluate(() => {
        localStorage.setItem("linkup_sig_url", "");
        loadSettings();
        if (pairingServer() !== window.LINKUP_SIGNAL_URL) throw Error("Upgrade lost the default server");
      });
    }
    if (lan) {
      await host.selectOption("#pair-style", "phrase", {force:true});
      await host.evaluate(() => {
        lanOnly.checked = true;
        saveSettings();
        loadSettings();
        if (pairingServer()) throw Error("Local-only mode registered online");
      });
      await viewer.exposeFunction("lanExchange", offer => host.evaluate(offer =>
        new Promise(resolve => handleOffer(offer.clientId, offer, "LAN 127.0.0.1", resolve)), offer));

    }
    async function checkLayout(page, name) {
      await page.evaluate(() => document.fonts.ready);
      const clipped = await page.evaluate(() => [...document.querySelectorAll("button,select")].filter(el => {
        const box = el.getBoundingClientRect();
        return box.width && (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight);
      }).map(el => el.id));
      assert.deepEqual(clipped, [], name + " clipped controls: " + clipped.join(", "));
      if (process.env.PREVIEW) await page.screenshot({path:"/private/tmp/linkup-"+name+".png"});
    }
    await checkLayout(host, "home");
    await host.click("#btn-mode-host");
    await host.waitForFunction(lan => hostStatusText.textContent.includes(lan ? "local network" : "internet"), lan);
    const code = (await host.textContent("#local-connection-code")).replace(" ","");
    await checkLayout(host, "host");
    await host.click("#copy-code");
    await host.waitForFunction(() => codeHelp.textContent === "Code copied");
    await viewer.click("#btn-mode-client");
    if (lan) await viewer.selectOption("#nearby","127.0.0.1");
    await viewer.fill("#input-host-code",code);
    await checkLayout(viewer, "client");
    await viewer.click("#btn-client-connect");
    await host.waitForSelector("#security-dialog.open");
    assert.ok((await host.textContent("#security-request-message")).includes((await viewer.textContent("#verification")).split(" · ")[1]));
    await checkLayout(host, "consent");
    if (localRelay) assert.equal(issued, 1);
    await host.click("#btn-security-accept");
    await viewer.waitForFunction(() => inputChannel?.readyState === "open" && remoteScreenVideo.videoWidth);
    if (process.env.TEST_PUBLIC) {
      for (const page of [viewer, host]) {
        const route = await page.evaluate(async () => {
          const stats = await peerConnection.getStats();
          const sample = LinkStream.measure(stats);
          const candidate = stats.get(stats.get(sample.pairId)?.localCandidateId);
          return {path:sample.path, transport:candidate?.relayProtocol, rtt:sample.rtt,
            servers:peerConnection.getConfiguration().iceServers.filter(s=>s.username).length};
        });
        console.log("Selected path",route);
      }
    }
    if (forced) {
      if (localRelay) assert.equal(issued, 2);
      for (const page of [host, viewer])
        assert.equal(await page.evaluate(async () => LinkStream.measure(await peerConnection.getStats()).path), "Relay");
    }
    assert.equal(await viewer.evaluate(() => controlAllowed),false);
    await viewer.evaluate(() => sendInput({type:"key",keycode:65,down:true}));
    await viewer.selectOption("#quality","saver");
    await host.waitForFunction(() => peerConnection.getSenders().some(s =>
      s.track?.kind === "video" && s.getParameters().encodings[0].maxFramerate <= 18));
    await viewer.selectOption("#quality","smooth");
    await host.waitForFunction(() => profile === "smooth");
    await host.check("#check-allow-clipboard");
    await viewer.click("#toggle-clipboard");
    await host.waitForFunction(() => viewerOptIn);
    await viewer.click("#toggle-clipboard");
    await host.waitForFunction(() => !viewerOptIn);
    await host.click("#share-second");
    await viewer.waitForFunction(() => !layout.disabled);
    await viewer.selectOption("#view-mode","split");
    await viewer.waitForFunction(() => secondary.videoWidth === 640);
    await viewer.click("#toggle-stats");
    await viewer.waitForFunction(() => hudRes.textContent === "640×360");
    await checkLayout(viewer, "view");
    assert.ok(await viewer.evaluate(() =>
      document.querySelector(".floating-controls").getBoundingClientRect().bottom <=
      viewportBox.getBoundingClientRect().top));
    await viewer.selectOption("#view-mode","pip");
    await host.waitForFunction(() => requestedLayout === "pip");
    await viewer.selectOption("#view-mode","second");
    await host.waitForFunction(() => requestedLayout === "second");
    await host.click("#share-second");
    await viewer.waitForFunction(() => layout.disabled && layout.value === "primary");
    await viewer.click("#toggle-stats");
    await host.check("#check-files");
    await viewer.waitForFunction(() => !btnTransferFile.disabled);
    await host.evaluate(() => {
      HTMLAnchorElement.prototype.click = function() {
        window.fileReceived = [this.download, incomingFileInfo.bytes];
      };
    });
    await viewer.evaluate(() => triggerFileSend(new File([new Uint8Array(80000)], "sample.bin")));
    await host.waitForFunction(() => window.fileReceived);
    assert.deepEqual(await host.evaluate(() => window.fileReceived), ["sample.bin",80000]);
    await host.check("#check-allow-input");
    await viewer.waitForFunction(() => controlAllowed);
    assert.equal(await host.evaluate(() => calls.length),0);
    await host.evaluate(() => { window.desktopState = "disconnected"; });
    await viewer.waitForFunction(() => !controlAllowed && !pausedNotice.hidden && btnTransferFile.disabled);
    assert.equal(await host.evaluate(() => localScreenStream.getVideoTracks()[0].enabled),false);
    await host.evaluate(() => {
      applyControl({type:"key",keycode:65,down:true});
      window.desktopState = "rdp";
    });
    await viewer.waitForFunction(() => controlAllowed && pausedNotice.hidden);
    assert.equal(await host.evaluate(() => calls.length),0);
    assert.ok(await host.evaluate(() => !desktopWarning.hidden && localScreenStream.getVideoTracks()[0].enabled));
    await viewer.selectOption("#shortcuts","escape");
    await host.waitForFunction(() => calls.some(([cmd,args]) => cmd === "send_key_event" && args.keycode === 27 && !args.down));
    await viewer.click("#remote-screen-video");
    await viewer.keyboard.down("a");
    await viewer.mouse.wheel(0,120);
    await host.waitForFunction(() => calls.some(([cmd])=>cmd==="send_wheel"));
    await host.uncheck("#check-allow-input");
    await host.waitForFunction(() => calls.some(([cmd,arg])=>cmd==="send_key_event" && arg.keycode === 65 && !arg.down));
    assert.equal(await host.evaluate(() => calls.filter(([cmd])=>cmd==="send_mouse_click").length),2);
    await viewer.evaluate(async () => {
      const before = peerConnection.localDescription.sdp.match(/a=ice-ufrag:.+/)[0];
      triggerReconnectionFlow();
      await attemptReconnection();
      if (peerConnection.localDescription.sdp.includes(before)) throw Error("ICE credentials unchanged");
    });
    await viewer.waitForFunction(() => !isReconnecting && peerConnection.connectionState==="connected");
    if (localRelay) assert.equal(issued, 4);
    assert.equal(await host.locator("#security-dialog.open").count(),0);
    await viewer.evaluate(() => resetSession());
    await host.waitForFunction(() => activeRole === null);
    await viewer.evaluate(() => showUpdateDialog({latest_version:"1.0.1",current_version:"1.0.0",notes:"<b>Example</b>"}));
    assert.equal(await viewer.locator("#update-details b").count(),0);
    await viewer.click("#btn-update-decline");
    await viewer.click("#btn-toggle-settings");
    await checkLayout(viewer, "settings");
    await viewer.selectOption("#relay-style","custom");
    await viewer.locator("#input-turn-pass").scrollIntoViewIfNeeded();
    assert.ok(await viewer.evaluate(() => btnSaveSettings.getBoundingClientRect().bottom <= innerHeight));
    await viewer.click("#check-updates");
    await viewer.waitForFunction(() => updateStatus.textContent.includes("latest stable"));
    await viewer.click("#btn-settings-back");
    console.log("PASS pairing, consent, input, clipboard opt-in, file, encoder, dual screens, stats, ICE restart and disconnect");
  } finally { await browser.close(); server.close(); }
}
test().catch(error => { console.error(error); process.exit(1); });
