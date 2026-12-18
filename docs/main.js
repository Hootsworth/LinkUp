const RELEASE_PAGE = "https://github.com/Hootsworth/LinkUp/releases/latest";
const FILES = {
  apple: "LinkUp_aarch64.dmg",
  intel: "LinkUp_x64.dmg",
  windows: "LinkUp_x64-setup.exe",
  linux: "LinkUp_amd64.deb",
  appimage: "LinkUp_amd64.AppImage"
};

async function detectOS() {
  const button = document.getElementById("btn-primary-download");
  const caption = document.getElementById("detected-os-label");
  const label = button?.querySelector?.("span") || button;
  const allDownloads = document.querySelector?.(".actions .text-link");
  if (allDownloads) allDownloads.hidden = true;
  if (!button || !caption) return;
  const ua = navigator.userAgent.toLowerCase();
  if (/android|iphone|ipad|cros/.test(ua) || (ua.includes("mac") && navigator.maxTouchPoints > 1)) return;
  let architecture;
  try {
    const info = await navigator.userAgentData?.getHighEntropyValues(["architecture","bitness"]);
    if (info?.bitness === "64") architecture = info.architecture;
  } catch { /* Some browsers intentionally hide the processor. */ }
  if (!architecture && /x86_64|x64|win64/.test(ua)) architecture = "x86";
  let platform, name;
  if (ua.includes("macintosh")) {
    if (architecture === "arm") [platform,name] = ["apple","Mac (Apple silicon)"];
    else if (architecture === "x86") [platform,name] = ["intel","Mac (Intel)"];
    else {
      button.href = "#platforms";
      label.textContent = "Choose Mac installer";
      caption.textContent = "Check About This Mac for Apple silicon or Intel.";
      return;
    }
  } else if (ua.includes("windows") && architecture === "x86") [platform,name] = ["windows","Windows x64"];
  else if (ua.includes("linux") && architecture === "x86") [platform,name] = ["appimage","Linux x64"];
  if (!platform) return;
  if (allDownloads) allDownloads.hidden = false;
  button.href = RELEASE_PAGE + "/download/" + FILES[platform];
  label.textContent = "Download for " + name;
}

// Download links work without API access. New releases also appear in the
// changelog without requiring a separate Pages deployment.
async function refreshRelease() {
  const list = document.querySelector(".release-changelog");
  if (!list) return;
  try {
    const response = await fetch("https://api.github.com/repos/Hootsworth/LinkUp/releases/latest", {cache:"no-store"});
    if (!response.ok) return;
    const release = await response.json();
    if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) return;
    const tag = release.tag_name;
    const current = document.getElementById("stable-label");
    if (tag.localeCompare(current.textContent, "en", {numeric:true}) <= 0) return;
    current.textContent = tag;
    document.getElementById("news").textContent = "See what’s new";
    if (document.getElementById("release-" + tag)) return;
    const item = document.createElement("article");
    item.id = "release-" + tag;
    item.className = "release-summary";
    const title = document.createElement("h2");
    title.textContent = "LinkUp " + tag;
    const body = document.createElement("p");
    body.style.whiteSpace = "pre-wrap";
    body.textContent = (release.body || "").replace(/^### /gm, "").replaceAll("**","");
    const link = document.createElement("a");
    link.href = RELEASE_PAGE;
    link.textContent = "Release files on GitHub →";
    item.append(title,body,link);
    list.prepend(item);
  } catch { /* Keep the built-in release notes available offline. */ }
}

function routePage() {
  const hash = location.hash.slice(1);
  const screens = document.querySelectorAll(".screen-view");
  if (screens.length) {
    const page = ["features", "releases"].includes(hash) ? hash : "home";
    for (const screen of screens) {
      const selected = screen.id === "screen-" + page;
      screen.classList.toggle("active", selected);
      const link = document.getElementById(screen.id.replace("screen-", "nav-"));
      if (selected) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (hash === "platforms") document.getElementById("platforms").scrollIntoView();
    else window.scrollTo(0, 0);
    return;
  }

  const topic = ["stream", "ldsh"].includes(hash) ? hash : "p2p";
  for (const link of document.querySelectorAll(".topics a")) {
    const selected = link.hash === "#" + topic;
    document.getElementById("pane-" + link.hash.slice(1)).hidden = !selected;
    if (selected) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
  if (hash) document.querySelector(".topics").scrollIntoView({block:"nearest"});
}

window.addEventListener("DOMContentLoaded", () => {
  const menu = document.querySelector(".menu");
  const nav = document.getElementById("navigation");
  function toggleMenu(open) {
    nav.classList.toggle("open", open);
    menu.setAttribute("aria-expanded", String(open));
  }
  menu.onclick = () => toggleMenu(!nav.classList.contains("open"));
  document.addEventListener("click", event => {
    if (!menu.contains(event.target)) toggleMenu(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav.classList.contains("open")) {
      toggleMenu(false);
      menu.focus();
    }
  });
  const copy = document.getElementById("copy");
  if (copy) {
    const label = copy.querySelector("span");
    const command = document.querySelector(".brew code");
    let resetLabel;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(command.textContent);
        label.textContent = "Copied";
      } catch {
        window.getSelection().selectAllChildren(command);
        label.textContent = "Select and copy";
      }
      clearTimeout(resetLabel);
      resetLabel = setTimeout(() => { label.textContent = "Copy"; }, 2500);
    };
  }
  window.addEventListener("hashchange", routePage);
  routePage();
  detectOS();
  refreshRelease();
});
