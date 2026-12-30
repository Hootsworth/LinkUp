const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("docs/main.js", "utf8");
const html = fs.readFileSync("docs/index.html", "utf8");
const root = "https://github.com/Hootsworth/LinkUp/releases/latest/download/";

function page(userAgent, architecture) {
  const elements = {"btn-primary-download": {}, "detected-os-label": {}};
  const context = {
    navigator:{userAgent, userAgentData:{getHighEntropyValues:async () => ({architecture,bitness:"64"})}},
    document:{getElementById:id => elements[id]},
    window:{addEventListener(){}}
  };
  vm.runInNewContext(source, context);
  return {context, elements};
}
test("all installer links use the latest stable assets", () => {
  const {context} = page("");
  const files = vm.runInNewContext("Object.values(FILES)", context);
  assert.equal(files.length,5);
  for (const name of files) assert.ok(html.includes('href="'+ root + name + '"'));
  assert.doesNotMatch(html, /releases\/download\/v/);
  const tag = "v" + require("../package.json").version;
  assert.ok(html.includes('id="stable-label">' + tag + '</span>'));
  assert.ok(html.includes('id="release-' + tag + '"'));
  assert.ok(html.includes('/releases/tag/' + tag + '"'));
  assert.ok(fs.existsSync("releases/" + tag + ".md"));
});
test("downloads distinguish processor architectures without assuming Mac Intel",async () => {
  for (const [ua, arch, file] of [
    ["Macintosh", "arm", "LinkUp_aarch64.dmg"],
    ["Macintosh", "x86", "LinkUp_x64.dmg"],
    ["Windows NT x64", "x86", "LinkUp_x64-setup.exe"],
    ["Linux x86_64", "x86", "LinkUp_amd64.AppImage"],
    ["Macintosh", "", null]
  ]) {
    const {context, elements} = page(ua,arch);
    await context.detectOS();
    assert.equal(elements["btn-primary-download"].href,file ? root+file : "#platforms");
  }
});
