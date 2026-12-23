import assert from "node:assert/strict";
import { test } from "node:test";
import { PRESETS, clickResult, evaluate, report, tagLink, testUrl, verdict } from "../extension/rules.js";

const good = () => ({
  url: "https://shop.test/offer?x=1", host: "shop.test", https: true, status: 200, title: "Offer", h1s: ["Dry floors in a week"],
  viewport: "width=device-width", overflow: 0, shopify: false,
  tags: { meta: { ids: ["1234567890"], events: ["PageView"], count: 1, loaded: true }, ga4: ["G-ABC1234"], ads: ["AW-123456789"], gtm: [], tiktok: [], ua: [] },
  consent: { deniedByDefault: false, updated: false },
  speed: { lcp: 1800, cls: 0.02, ttfb: 200, requests: 40, heavy: [] },
  actions: { first: ["Shop the sale"], clear: true, total: 3 }, forms: [], brokenImages: 0,
  trust: { privacy: true, contact: true, returns: true }, sells: false,
});
const titles = (p, c) => evaluate(p, c).filter((f) => f.level !== "good").map((f) => f.title);

test("a healthy page is ready", () => {
  const f = evaluate(good());
  assert.equal(verdict(f).level, "good");
  assert.deepEqual(titles(good()), []);
});
test("missing pixel is a fix, but only a check behind Tag Manager, Shopify or consent", () => {
  const p = good();
  p.tags.meta = { ids: [], events: [], loaded: false };
  assert.equal(evaluate(p).find((f) => /No Meta/.test(f.title)).level, "fix");
  for (const change of [(q) => (q.tags.gtm = ["GTM-ABCD"]), (q) => (q.shopify = true), (q) => (q.consent.deniedByDefault = true), (q) => (q.consent.banner = true)]) {
    const q = structuredClone(p);
    change(q);
    assert.equal(evaluate(q).find((f) => /No Meta/.test(f.title)).level, "check");
  }
});
test("a pixel that handled events counts as running", () => {
  const p = good();
  p.tags.meta.events = [];
  assert.deepEqual(titles(p), []);
  p.tags.meta.count = 0;
  assert.match(titles(p)[0], /no event was seen/);
});
test("only chosen platforms are checked", () => {
  const p = good();
  p.tags.meta = { ids: [], events: [], loaded: false };
  assert.deepEqual(titles(p, ["google"]), []);
  assert.deepEqual(titles(p, []), []);
  assert.deepEqual(titles(good(), ["tiktok"]), ["No TikTok Pixel found"]);
});
test("page problems are reported", () => {
  const p = good();
  Object.assign(p, { https: false, status: 404, h1s: [], viewport: "", brokenImages: 2, forms: [9], sells: true });
  p.speed = { lcp: 5200, cls: 0.3, ttfb: 1500, requests: 9, heavy: [{ url: "https://x.test/a/hero.png?v=1", kb: 2100 }] };
  p.actions = { first: [], clear: false, total: 0 };
  p.trust = { privacy: false, contact: false, returns: false };
  const t = titles(p).join("|");
  for (const w of ["not secure", "404", "headline", "phones", "2 broken", "9 things", "5.2s", "jumps", "large image", "No button", "privacy", "touch", "returns"]) assert.match(t, new RegExp(w));
  assert.equal(verdict(evaluate(p)).level, "fix");
  assert.match(report(p, evaluate(p)), /TRUST[\s\S]*To do:/);
});
test("report leaves the query string out", () => assert.doesNotMatch(report(good(), evaluate(good())), /x=1/));
test("click test", () => {
  const u = testUrl("https://shop.test/a?size=2#top");
  assert.match(u, /size=2/);
  assert.equal(clickResult(u).ok, true);
  assert.deepEqual(clickResult("https://shop.test/a?utm_source=adpagecheck").lost, ["utm_medium", "utm_campaign", "gclid", "fbclid"]);
});
test("tagged links keep placeholders, own parameters and the anchor", () => {
  assert.equal(
    tagLink("https://shop.test/a?size=2&utm_source=old&fbclid=z#top", PRESETS.meta),
    "https://shop.test/a?size=2&utm_source=facebook&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}#top",
  );
  assert.equal(tagLink("https://shop.test/", { utm_source: "news letter", utm_term: "a&b", utm_medium: "" }), "https://shop.test/?utm_source=news_letter&utm_term=a%26b");
  assert.throws(() => tagLink("", {}));
});
