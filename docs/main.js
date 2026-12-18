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
      button.textContent = "Choose a Mac download";
      caption.textContent = "Check About This Mac for Apple silicon or Intel.";
      return;
    }
  } else if (ua.includes("windows") && architecture === "x86") [platform,name] = ["windows","Windows x64"];
  else if (ua.includes("linux") && architecture === "x86") [platform,name] = ["appimage","Linux x64"];
  if (!platform) return;
  button.href = RELEASE_PAGE + "/download/" + FILES[platform];
  button.textContent = "Download for " + name;
  caption.textContent = "Latest stable release";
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
    document.getElementById("stable-label").textContent = "Latest stable · " + tag;
    if (document.getElementById("release-" + tag)) return;
    const item = document.createElement("article");
    item.id = "release-" + tag;
    item.className = "release-summary";
    const title = document.createElement("h3");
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

// Single Page View Router
function handleRouting() {
  const hash = window.location.hash || '#home';
  
  const screens = {
    '#home': { screen: document.getElementById("screen-home"), nav: document.getElementById("nav-home") },
    '#features': { screen: document.getElementById("screen-features"), nav: document.getElementById("nav-features") },
    '#releases': { screen: document.getElementById("screen-releases"), nav: document.getElementById("nav-releases") }
  };

  const hasRoutingScreens = Object.values(screens).some(item => item.screen !== null);
  if (!hasRoutingScreens) return;
  
  Object.values(screens).forEach(item => {
    if (item.screen) item.screen.classList.remove("active");
    if (item.nav) item.nav.classList.remove("active");
  });
  
  const activeItem = screens[hash] || screens['#home'];
  if (hash === "#platforms") requestAnimationFrame(() => document.getElementById("platforms")?.scrollIntoView());
  if (activeItem) {
    if (activeItem.screen) activeItem.screen.classList.add("active");
    if (activeItem.nav) activeItem.nav.classList.add("active");
  }
}

// Tabs Switcher for Documentation Page
function switchTab(tabId) {
  document.querySelectorAll('.docs-tab-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  document.querySelectorAll('.docs-tab-pane').forEach(pane => {
    pane.classList.remove('active');
  });

  const targetBtn = Array.from(document.querySelectorAll('.docs-tab-btn')).find(btn => {
    const clickAttr = btn.getAttribute('onclick') || '';
    return clickAttr.includes(tabId);
  });
  const targetPane = document.getElementById('pane-' + tabId);

  if (targetBtn) targetBtn.classList.add('active');
  if (targetPane) targetPane.classList.add('active');
}
window.switchTab = switchTab;

// Sticky Header Scroll Effect
function handleHeaderScroll() {
  const header = document.querySelector(".landing-header");
  if (header) {
    if (window.scrollY > 10) {
      header.classList.add("scrolled");
    } else {
      header.classList.remove("scrolled");
    }
  }
}

window.addEventListener("scroll", handleHeaderScroll);
window.addEventListener("hashchange", handleRouting);
window.addEventListener("DOMContentLoaded", () => {
  detectOS();
  refreshRelease();
  handleRouting();
  handleHeaderScroll();
});
