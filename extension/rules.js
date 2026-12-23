/**
 * Turns the facts from collect() into findings. Pure functions, no browser
 * APIs, so every rule can be tested in Node.
 *
 * Levels: "fix" (would waste ad spend), "check" (needs a human look),
 * "good" (nothing to do). Each finding says what was seen and what to do.
 */
export const GROUPS = ["Tracking", "Speed", "Message", "Trust"];

const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const clip = (s, n = 70) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function evaluate(p, channels = ["google", "meta"]) {
  const out = [];
  const add = (group, level, title, detail, fix = "") => out.push({ group, level, title, detail, fix });
  const t = p.tags;
  const waiting = p.consent.banner || (p.consent.deniedByDefault && !p.consent.updated);
  const hidden = p.shopify || t.gtm.length > 0 || waiting;
  const why = waiting
    ? "This page holds tags back until cookies are accepted. Accept the cookie banner, reload and check again."
    : p.shopify
      ? "Shopify can run tags in a sandbox this check cannot see. Confirm in Shopify admin under Settings, Customer events."
      : "A Tag Manager container is on the page and may load it later. Confirm in Tag Manager's Preview mode.";

  /* ---- Tracking ---- */
  if (channels.includes("meta")) {
    const { ids, events, loaded } = t.meta;
    if (!ids.length && !loaded)
      add("Tracking", hidden ? "check" : "fix", "No Meta Pixel found", "Meta cannot learn who buys or enquires from this page.", hidden ? why : "Install the Meta Pixel from Events Manager, then check this page again.");
    else if (!ids.length)
      add("Tracking", "check", "Meta Pixel script found, but no pixel ID", "The code loads but it does not say which pixel to report to.", "Open Events Manager, copy your pixel ID and check it is in the code.");
    else {
      if (ids.length > 1)
        add("Tracking", "check", `${ids.length} Meta Pixels on one page`, `IDs: ${list(ids)}.`, "Keep only the pixel your ad account uses, unless a partner needs the other one.");
      if (events.length)
        add("Tracking", "good", "Meta Pixel is sending events", `Seen on this page: ${list(events)}. Pixel ${ids[0]}.`);
      else if (t.meta.count)
        add("Tracking", "good", "Meta Pixel is running", `Pixel ${ids[0]} handled ${t.meta.count} event${t.meta.count > 1 ? "s" : ""} on this page.`);
      else
        add("Tracking", "check", "Meta Pixel is installed, but no event was seen", `Pixel ${ids[0]} is in the code. An ad blocker or cookie banner can stop it.`, "Turn off ad blockers for this page, accept cookies, reload and check again.");
    }
  }
  if (channels.includes("google")) {
    if (t.ads.length) {
      add("Tracking", "good", "Google Ads tag found", `${list(t.ads)}. Check in Google Ads that your conversion action is recording.`);
    } else if (t.ga4.length) {
      add("Tracking", "check", "GA4 found, but no Google Ads tag", `${list(t.ga4)} is on the page.`, "Fine if you import GA4 key events into Google Ads. If not, add the Google Ads tag.");
    } else {
      add("Tracking", hidden ? "check" : "fix", "No Google Ads tag found", "Google Ads cannot count conversions from this page.", hidden ? why : "Install the Google tag from Google Ads under Goals, Conversions, then check again.");
    }
    if (t.ga4.length > 1)
      add("Tracking", "check", `${t.ga4.length} GA4 properties on one page`, `IDs: ${list(t.ga4)}.`, "Make sure both are wanted. Two copies of the same setup split or double your numbers.");
    if (t.ua.length && !t.ga4.length)
      add("Tracking", "fix", "Only an old Universal Analytics tag was found", `${t.ua[0]} stopped collecting data in 2023.`, "Set up GA4 and replace the old tag.");
  }
  if (channels.includes("tiktok")) {
    if (t.tiktok.length) add("Tracking", "good", "TikTok Pixel found", `Pixel ${list(t.tiktok)}.`);
    else add("Tracking", hidden ? "check" : "fix", "No TikTok Pixel found", "TikTok cannot count results from this page.", hidden ? why : "Install the pixel from TikTok Events Manager, then check again.");
  }
  if (waiting)
    add("Tracking", "check", "The cookie choice is still open", "Some tags may stay off until the visitor accepts cookies.", "This is normal in the UK and EU. Accept the banner, reload and check again to see the full setup.");

  /* ---- Speed ---- */
  const s = p.speed;
  if (s.lcp) {
    if (s.lcp <= 2500) add("Speed", "good", `Main content appeared in ${secs(s.lcp)}`, "Measured on this computer. Phones on mobile data are slower.");
    else add("Speed", s.lcp > 4000 ? "fix" : "check", `Main content took ${secs(s.lcp)} to appear`, "Google's target is 2.5s or less. Measured on this computer.", s.ttfb > 1200 ? `The server alone took ${secs(s.ttfb)} to answer. Start with hosting or caching.` : "Compress the main image and remove apps or scripts you no longer use.");
  } else add("Speed", "check", "Load time was not recorded", "The tab was probably loaded in the background.", "Reload the page while you are looking at it, then check again.");
  if (s.cls > 0.1)
    add("Speed", s.cls > 0.25 ? "fix" : "check", "The page jumps while it loads", `Layout shift is ${s.cls}. The target is 0.1 or less.`, "Set a width and height on images, and reserve space for banners.");
  if (s.heavy.length)
    add("Speed", "check", `${s.heavy.length} large image${s.heavy.length > 1 ? "s" : ""} (over 400 KB)`, `The biggest is ${s.heavy[0].kb.toLocaleString("en-US")} KB: ${clip(s.heavy[0].url.split("?")[0].split("/").pop() || "image", 44)}`, "Export as WebP or AVIF at the size it is shown.");
  if (!p.viewport)
    add("Speed", "fix", "The page is not set up for phones", "There is no viewport tag, so phones show a tiny desktop page.", 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head.');
  else if (p.overflow > 8)
    add("Speed", "check", "The page scrolls sideways", `Content is ${p.overflow}px wider than the window.`, "Look for an image, table or banner with a fixed width.");

  /* ---- Message ---- */
  if (p.status >= 400) add("Message", "fix", `This page returns an error (${p.status})`, "Ad platforms reject ads that lead to a broken page.", "Fix the address or point the ad to a working page.");
  if (!p.h1s.length)
    add("Message", "fix", "No main headline found", "Visitors decide in seconds whether they are in the right place.", "Add one H1 that repeats the promise made in your ad.");
  else
    add("Message", "good", "Main headline found", `“${clip(p.h1s[0], 90)}” Does it match the words in your ad?`);
  if (p.actions.clear) add("Message", "good", "There is a clear button on the first screen", `Found: ${list(p.actions.first.slice(0, 3).map((a) => `“${clip(a, 28)}”`))}.`);
  else if (p.actions.first.length)
    add("Message", "check", "The first button is not clear", `Found: ${list(p.actions.first.slice(0, 3).map((a) => `“${clip(a, 28)}”`))}.`, "Say what happens next, for example “Book a call” or “Shop the sale”.");
  else
    add("Message", p.forms.length ? "check" : "fix", "No button on the first screen", "People have to scroll before they can act.", "Put one main button beside the headline.");
  const longest = Math.max(0, ...p.forms);
  if (longest > 7) add("Message", "check", `A form asks for ${longest} things`, "Each extra field gives people a reason to leave.", "Keep what you need to reply, and ask the rest later.");
  if (p.brokenImages) add("Message", "fix", `${p.brokenImages} broken image${p.brokenImages > 1 ? "s" : ""}`, "Visitors see an empty box where a picture should be.", "Upload the image again or correct its address.");

  /* ---- Trust ---- */
  if (!p.https) add("Trust", "fix", "The page is not secure", "Browsers show a warning on pages without HTTPS.", "Turn on the SSL certificate in your hosting panel.");
  if (!p.trust.privacy) add("Trust", "check", "No link to a privacy policy was found", "Meta and Google both expect one on pages that collect details.", "Scroll to the footer and look. If it is not there, add a privacy policy and link it.");
  if (!p.trust.contact) add("Trust", "check", "No way to get in touch was found", "A page with no contact route looks risky to new visitors.", "Add an email address, phone number or contact page link.");
  if (p.sells && !p.trust.returns) add("Trust", "check", "No shipping or returns link was found", "Buyers look for this before paying.", "Link your shipping and returns pages near the buy button.");
  if (p.https && p.trust.privacy && p.trust.contact) add("Trust", "good", "Secure, with a privacy policy and contact route", "The basics that ad reviewers and buyers look for are here.");

  return out;
}

export function verdict(findings) {
  const n = (l) => findings.filter((f) => f.level === l).length;
  const fix = n("fix");
  const check = n("check");
  if (fix) return { level: "fix", title: `Fix ${fix} thing${fix > 1 ? "s" : ""} before you spend`, text: check ? `Then look at ${check} more.` : "The rest looks fine." };
  if (check) return { level: "check", title: "Nearly ready", text: `Nothing is broken. Look at ${check} thing${check > 1 ? "s" : ""} first.` };
  return { level: "good", title: "Ready for ads", text: "No problems found in these checks." };
}

export function report(p, findings, date = new Date()) {
  const v = verdict(findings);
  const word = { fix: "FIX", check: "CHECK", good: "OK" };
  const lines = [`Landing page check: ${p.url.split("?")[0]}`, date.toISOString().slice(0, 10), "", `${v.title}. ${v.text}`];
  for (const g of GROUPS) {
    const rows = findings.filter((f) => f.group === g);
    if (!rows.length) continue;
    lines.push("", g.toUpperCase());
    for (const f of rows) {
      lines.push(`[${word[f.level]}] ${f.title}`, `  ${f.detail}`);
      if (f.fix) lines.push(`  To do: ${f.fix}`);
    }
  }
  lines.push("", "Checked with Landing Page Checker by Rankital: https://rankital.co/resources/landing-page-checker");
  return lines.join("\n");
}

/* ---- Click test: do ad parameters survive the trip? ---- */
export const TEST = { utm_source: "adpagecheck", utm_medium: "test", utm_campaign: "click-test", gclid: "adpagecheck-test", fbclid: "adpagecheck-test" };

export function testUrl(url) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(TEST)) u.searchParams.set(k, v);
  return u.toString();
}

export function clickResult(url) {
  const q = new URL(url).searchParams;
  const lost = Object.keys(TEST).filter((k) => q.get(k) !== TEST[k]);
  return { ok: lost.length === 0, lost };
}

/* ---- Tagged links ---- */
export const PRESETS = {
  meta: { utm_source: "facebook", utm_medium: "paid_social", utm_campaign: "{{campaign.name}}", utm_term: "{{adset.name}}", utm_content: "{{ad.name}}" },
  google: { utm_source: "google", utm_medium: "cpc", utm_campaign: "{campaignid}", utm_term: "{keyword}", utm_content: "{creative}" },
  tiktok: { utm_source: "tiktok", utm_medium: "paid_social", utm_campaign: "__CAMPAIGN_NAME__", utm_term: "__AID_NAME__", utm_content: "__CID_NAME__" },
};

/** Builds the link by hand so platform placeholders like {{ad.name}} stay readable. */
export function tagLink(url, fields) {
  const u = new URL(url);
  const drop = /^(utm_\w+|gclid|gbraid|wbraid|fbclid|ttclid|msclkid)$/i;
  for (const k of [...u.searchParams.keys()]) if (drop.test(k)) u.searchParams.delete(k);
  const placeholder = /^(\{\{[\w.]+\}\}|\{\w+\}|__\w+__)$/;
  const extra = Object.entries(fields)
    .map(([k, v]) => [k, String(v).trim()])
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${placeholder.test(v) ? v : encodeURIComponent(v.replace(/\s+/g, "_"))}`)
    .join("&");
  const base = `${u.origin}${u.pathname}`;
  const q = [u.search.slice(1), extra].filter(Boolean).join("&");
  return `${base}${q ? `?${q}` : ""}${u.hash}`;
}
