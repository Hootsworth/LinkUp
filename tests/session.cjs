// Two isolated browser peers, synthetic capture and no native input injection.
const { chromium } = require("playwright-core");
const { start } = require("../signaling-server/server");
const assert = require("node:assert/strict");
const path = require("node:path");

async function test() {
  const server = await start(0);
  const browser = await chromium.launch({ channel: "chrome", headless: true, args:["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  try {
    const lan = !!process.env.TEST_LAN;
    const open = async () => {
      const page = await browser.newPage({viewport:{width:900,height:700}});
      page.setDefaultTimeout(12000);
      page.on("pageerror", error => console.error(error.message));
      page.on("dialog", async dialog => { console.error(dialog.message()); await dialog.dismiss(); });
      await page.route("https://**/*", route => route.abort());
      await page.addInitScript(url => {
        window.calls = [];
        window.__TAURI__ = {
          event:{ listen:async () => () => {} },
          core:{invoke:async (cmd,args) => {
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
      if (!process.env.TEST_PUBLIC) await page.evaluate(() => { getIceConfiguration = () => ({iceServers:[]}); });
      return page;
    };
    if (process.env.TEST_REMOTE_ROLE) {
      const page = await open();
      const code = String(100000 + Number(process.env.GITHUB_RUN_ID) % 900000);
      page.setDefaultTimeout(80000);
      if (process.env.TEST_REMOTE_ROLE === "host") {
        await page.evaluate(code => { LinkProtocol.code = () => code; }, code);
        await page.click("#btn-mode-host");
        await page.waitForFunction(() => hostStatusText.textContent.includes("internet"));
        console.log("Host registered");
        await page.waitForSelector("#security-dialog.open");
        await page.click("#btn-security-accept");
        console.log("Synthetic offer approved");
        await page.waitForFunction(() => connectedOnce);
        console.log("Host connected");
        await page.waitForFunction(() => activeRole === null);
      } else {
        await page.click("#btn-mode-client");
        await page.fill("#input-host-code",code);
        for (let i = 0; i < 6; i++) {
          await page.waitForTimeout(5000);
          await page.click("#btn-client-connect");
          await page.waitForFunction(() => connectedOnce || clientError.style.display === "block");
          if (await page.evaluate(() => connectedOnce)) break;
          const error = await page.evaluate(() => clientError.textContent);
          if (!error.includes("Device unavailable")) throw Error(error);
        }
        await page.waitForFunction(() => inputChannel?.readyState === "open" && remoteScreenVideo.videoWidth);
        await page.click("#toggle-stats");
        await page.waitForFunction(() => hudRes.textContent === "640×360");
        console.log("Connected, synthetic video and input channel active",await page.evaluate(() => hudType.textContent));
        await page.evaluate(() => resetSession());
      }
      return;
    }
    const host = await open(), viewer = await open();
    if (lan) {
      await host.selectOption("#pair-style", "phrase", {force:true});
      await host.evaluate(() => { lanOnly.checked = true; });
      await viewer.exposeFunction("lanExchange", offer => host.evaluate(offer =>
        new Promise(resolve => handleOffer(offer.clientId, offer, "LAN 127.0.0.1", resolve)), offer));

    }
    if (process.env.PREVIEW) await host.screenshot({path:"/private/tmp/linkup-home.png"});
    await host.click("#btn-mode-host");
    await host.waitForFunction(lan => hostStatusText.textContent.includes(lan ? "local network" : "internet"), lan);
    const code = (await host.textContent("#local-connection-code")).replace(" ","");
    if (process.env.PREVIEW) await host.screenshot({path:"/private/tmp/linkup-host.png"});
    await viewer.click("#btn-mode-client");
    if (lan) await viewer.selectOption("#nearby","127.0.0.1");
    await viewer.fill("#input-host-code",code);
    if (process.env.PREVIEW) await viewer.screenshot({path:"/private/tmp/linkup-client.png"});
    await viewer.click("#btn-client-connect");
    await host.waitForSelector("#security-dialog.open");
    assert.ok((await host.textContent("#security-request-message")).includes((await viewer.textContent("#verification")).split(" · ")[1]));
    if (process.env.PREVIEW) await host.screenshot({path:"/private/tmp/linkup-consent.png"});
    await host.click("#btn-security-accept");
    await viewer.waitForFunction(() => inputChannel?.readyState === "open" && remoteScreenVideo.videoWidth);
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
    if (process.env.PREVIEW) await viewer.screenshot({path:"/private/tmp/linkup-view.png"});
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
    assert.equal(await host.locator("#security-dialog.open").count(),0);
    await viewer.evaluate(() => resetSession());
    await host.waitForFunction(() => activeRole === null);
    await viewer.evaluate(() => showUpdateDialog({latest_version:"1.0.1",current_version:"1.0.0",notes:"<b>Example</b>"}));
    assert.equal(await viewer.locator("#update-details b").count(),0);
    await viewer.click("#btn-update-decline");
    await viewer.click("#btn-toggle-settings");
    await viewer.click("#check-updates");
    await viewer.waitForFunction(() => updateStatus.textContent.includes("latest stable"));
    await viewer.click("#btn-settings-back");
    console.log("PASS pairing, consent, input, clipboard opt-in, file, encoder, dual screens, stats, ICE restart and disconnect");
  } finally { await browser.close(); server.close(); }
}
test().catch(error => { console.error(error); process.exit(1); });
