import { collect } from "./collect.js";
import { GROUPS, PRESETS, clickResult, evaluate, report, tagLink, testUrl, verdict } from "./rules.js";

const $ = (id) => document.getElementById(id);
const WORD = { fix: "Fix", check: "Check", good: "Good" };
const ORDER = { fix: 0, check: 1, good: 2 };
const HINTS = {
  meta: "Meta fills in the names inside {{ }} for you. Put this link in the ad's Website URL box.",
  google: "Keep auto-tagging on in Google Ads. The parts inside { } fill themselves in.",
  tiktok: "TikTok fills in the parts between the underscores for you.",
};

let tab;
let page;
let findings = [];
let channels = read("channels", ["google", "meta"]);

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

function say(level, title, text) {
  $("verdict").dataset.level = level;
  $("v-title").textContent = title;
  $("v-text").textContent = text;
}

function render() {
  findings = evaluate(page, channels);
  const v = verdict(findings);
  say(v.level, v.title, v.text);
  const box = $("results");
  box.replaceChildren();
  for (const g of GROUPS) {
    const rows = findings.filter((f) => f.group === g).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
    if (!rows.length) continue;
    const sec = el("section", "group");
    const ul = el("ul");
    for (const f of rows) {
      const li = el("li");
      const d = el("details");
      d.open = f.level === "fix";
      const s = el("summary");
      s.append(el("span", `tag ${f.level}`, WORD[f.level]), el("span", "name", f.title));
      const more = el("div", "more");
      more.append(el("p", "", f.detail));
      if (f.fix) more.append(el("p", "do", f.fix));
      d.append(s, more);
      li.append(d);
      ul.append(li);
    }
    sec.append(el("h2", "", g), ul);
    box.append(sec);
  }
}

function blocked() {
  say("", "This page cannot be checked", "Open the landing page in a normal tab and click the icon again. Chrome does not let extensions read its own pages or the Web Store.");
  for (const id of ["channels", "click", "copy", "again"]) $(id).hidden = true;
}

async function check() {
  $("results").replaceChildren();
  say("", "Checking this page", "This takes a second.");
  const run = (injectImmediately) =>
    chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collect, world: "MAIN", injectImmediately });
  /* Some pages never finish loading. After four seconds, check what is there. */
  let slow;
  const late = new Promise((resolve, reject) => {
    slow = setTimeout(() => run(true).then(resolve, reject), 4000);
  });
  try {
    const [r] = await Promise.race([run(false), late]);
    if (!r?.result) throw new Error("no result");
    page = r.result;
    $("host").textContent = page.host;
    render();
    return true;
  } catch {
    blocked();
    return false;
  } finally {
    clearTimeout(slow);
  }
}

/** Waits for the tab to finish the test visit, giving up after 20 seconds. */
function settled() {
  return new Promise((resolve) => {
    const done = (ok) => {
      chrome.tabs.onUpdated.removeListener(on);
      clearTimeout(timer);
      resolve(ok);
    };
    const on = (id, info) => {
      if (id === tab.id && info.status === "complete") setTimeout(() => done(true), 1200);
    };
    const timer = setTimeout(() => done(false), 20000);
    chrome.tabs.onUpdated.addListener(on);
  });
}

async function clickTest() {
  const btn = $("run-click");
  const before = page.host;
  btn.disabled = true;
  btn.textContent = "Testing";
  try {
    const wait = settled();
    await chrome.tabs.update(tab.id, { url: testUrl(page.url) });
    const loaded = await wait;
    const ok = loaded && (await check());
    if (!ok) throw new Error("left the site");
    const r = clickResult(page.url);
    $("click-text").textContent = r.ok
      ? `Passed. All the tracking details were still in the address${page.host === before ? "" : ` after a redirect to ${page.host}`}.`
      : `Lost on the way: ${r.lost.join(", ")}. Something on the site removes them, usually a redirect. Point your ads at the final address, or ask your developer to keep the parameters.`;
    btn.textContent = "Run again";
  } catch {
    $("click-text").textContent = "The test could not finish. The page may have moved to another website. Click the extension icon on the page you ended up on.";
    btn.textContent = "Run again";
  }
  btn.disabled = false;
}

async function copy(btn, text) {
  const was = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = "Copied";
  } catch {
    btn.textContent = "Could not copy";
  }
  setTimeout(() => (btn.textContent = was), 1500);
}

/* ---- Ad link ---- */
const inputs = [...document.querySelectorAll("[data-k]")];

function buildLink() {
  let url = $("l-url").value.trim();
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    $("l-out").textContent = tagLink(url, Object.fromEntries(inputs.map((i) => [i.dataset.k, i.value])));
    $("l-copy").disabled = false;
  } catch {
    $("l-out").textContent = "Enter the address of your landing page.";
    $("l-copy").disabled = true;
  }
}

function preset(p) {
  for (const b of document.querySelectorAll("[data-p]")) b.setAttribute("aria-pressed", String(b.dataset.p === p));
  for (const i of inputs) i.value = PRESETS[p][i.dataset.k] ?? "";
  $("l-hint").textContent = HINTS[p];
  buildLink();
}

function show(name) {
  for (const n of ["check", "link"]) {
    const on = n === name;
    $(`t-${n}`).setAttribute("aria-selected", String(on));
    $(`t-${n}`).tabIndex = on ? 0 : -1;
    $(`p-${n}`).hidden = !on;
  }
}

/* ---- Start ---- */
for (const n of ["check", "link"]) {
  $(`t-${n}`).addEventListener("click", () => show(n));
  $(`t-${n}`).addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const other = n === "check" ? "link" : "check";
    show(other);
    $(`t-${other}`).focus();
  });
}
for (const box of document.querySelectorAll("#channels input")) {
  box.checked = channels.includes(box.value);
  box.addEventListener("change", () => {
    channels = [...document.querySelectorAll("#channels input:checked")].map((b) => b.value);
    localStorage.setItem("channels", JSON.stringify(channels));
    if (page) render();
  });
}
for (const b of document.querySelectorAll("[data-p]")) b.addEventListener("click", () => preset(b.dataset.p));
for (const i of [$("l-url"), ...inputs]) i.addEventListener("input", buildLink);
$("l-copy").addEventListener("click", () => copy($("l-copy"), $("l-out").textContent));
$("copy").addEventListener("click", () => copy($("copy"), report(page, findings)));
$("again").addEventListener("click", check);
$("run-click").addEventListener("click", clickTest);

[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
$("l-url").value = /^https?:/.test(tab?.url ?? "") ? tab.url.split("#")[0] : "";
preset("meta");
await check();
