import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import { createHash, createPublicKey, verify } from "node:crypto";
import { join } from "node:path";
import assert from "node:assert/strict";

const read = file => readFileSync(file,"utf8").trim();
const version = JSON.parse(read("package.json")).version;
const tag = "v" + version;
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)[1], version);
if (process.env.GITHUB_REF_TYPE === "tag") assert.equal(process.env.GITHUB_REF_NAME,tag);
const notes = read("releases/" + tag + ".md");
const pubkey = JSON.parse(read("src-tauri/tauri.conf.json")).plugins.updater.pubkey;
const key = Buffer.from(Buffer.from(pubkey,"base64").toString().split("\n")[1],"base64");
const publicKey = createPublicKey({type:"spki",format:"der",key:Buffer.concat([
  Buffer.from("302a300506032b6570032100","hex"), key.subarray(10)
])});

function verifyPackage(data, signature) {
  const lines = Buffer.from(signature,"base64").toString().split(/\r?\n/);
  const sig = Buffer.from(lines[1],"base64");
  assert.ok(sig.subarray(2,10).equals(key.subarray(2,10)), "Unexpected signing key");
  const message = sig.subarray(0,2).toString() === "ED" ? createHash("blake2b512").update(data).digest() : data;
  assert.ok(verify(null,message,publicKey,sig.subarray(10)),"Invalid package signature");
  assert.ok(lines[2].startsWith("trusted comment: "));
  const comment = lines[2].slice("trusted comment: ".length);
  assert.ok(verify(null,Buffer.concat([sig.subarray(10),Buffer.from(comment)]),publicKey,Buffer.from(lines[3],"base64")),"Invalid trusted comment");
}

if (process.argv[2] === "--verify") {
  const file = process.argv[3];
  verifyPackage(readFileSync(file),read(file+".sig"));
  console.log("Verified " + file);
  process.exit(0);
}
const dir = process.argv[2] || "dist";
const entries = readdirSync(dir);
const platforms = {};
const targets = {
  "darwin-aarch64":"LinkUp_aarch64.app.tar.gz",
  "darwin-x86_64":"LinkUp_x64.app.tar.gz",
  "windows-x86_64":"LinkUp_x64-setup.exe",
  "linux-x86_64":"LinkUp_amd64.AppImage",
  "linux-x86_64-deb":"LinkUp_amd64.deb"
};
for (const file of ["LinkUp_aarch64.dmg","LinkUp_x64.dmg", ...Object.values(targets)]) {
  assert.ok(entries.includes(file) && statSync(join(dir,file)).size > 1000000, "Missing installer " + file);
}
for (const [target,file] of Object.entries(targets)) {
  const signature = read(join(dir,file+".sig"));
  verifyPackage(readFileSync(join(dir,file)), signature);
  platforms[target] = {url:"https://github.com/Hootsworth/LinkUp/releases/download/"+tag+"/"+file, signature};
}
writeFileSync(join(dir,"latest.json"),JSON.stringify({version,notes,pub_date:new Date().toISOString(),platforms},null,2)+"\n");
const sums = readdirSync(dir).filter(f => f !== "SHA256SUMS").sort().map(f =>
  createHash("sha256").update(readFileSync(join(dir,f))).digest("hex")+"  "+f);
writeFileSync(join(dir,"SHA256SUMS"),sums.join("\n")+"\n");
