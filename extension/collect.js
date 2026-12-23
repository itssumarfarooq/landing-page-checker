/**
 * Runs inside the page being checked and returns plain facts about it.
 * It reads only. Nothing is sent anywhere. Must stay self-contained, because
 * chrome.scripting serialises the function on its own.
 */
export async function collect() {
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const safe = (fn, fallback) => {
    try {
      return fn();
    } catch {
      return fallback;
    }
  };
  const meta = (sel) => document.querySelector(sel)?.getAttribute("content")?.trim() || "";
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
  };

  /* Largest paint and layout shift, from what the browser already recorded. */
  const observed = (type) =>
    new Promise((resolve) => {
      const list = [];
      let po;
      try {
        po = new PerformanceObserver((l) => list.push(...l.getEntries()));
        po.observe({ type, buffered: true });
      } catch {
        return resolve(list);
      }
      setTimeout(() => {
        list.push(...po.takeRecords());
        po.disconnect();
        resolve(list);
      }, 150);
    });
  const [lcpEntries, shifts] = await Promise.all([
    observed("largest-contentful-paint"),
    observed("layout-shift"),
  ]);

  const res = performance.getEntriesByType("resource");
  const urls = uniq([
    ...res.map((r) => r.name),
    ...[...document.querySelectorAll("script[src],iframe[src],noscript")].map((s) => s.src || s.textContent),
  ]);
  const inline = [...document.scripts]
    .filter((s) => !s.src && s.textContent.length < 200000)
    .map((s) => s.textContent)
    .join("\n");
  const ids = (re, where) => uniq([...where.matchAll(re)].map((m) => m[1]));
  const joined = urls.join("\n");
  const has = (re) => urls.some((u) => re.test(u));

  /* Meta: the pixel's own state first, then its network calls, then the code. */
  const fbState = safe(() => window.fbq.getState().pixels.map((p) => String(p.id)), []);
  const fbHits = urls.filter((u) => /facebook\.com\/(tr|privacy_sandbox\/pixel)/.test(u));
  const metaIds = uniq([
    ...fbState,
    ...ids(/signals\/config\/(\d{8,20})/g, joined),
    ...ids(/facebook\.com\/tr\/?\?(?:[^"'\s]*&(?:amp;)?)?id=(\d{8,20})/g, joined),
    ...ids(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,20})/g, inline),
  ]);
  const metaEvents = uniq(fbHits.map((u) => safe(() => new URL(u).searchParams.get("ev"), "")));

  /* How many events the pixel has handled, even if the browser log is full. */
  const metaCount = safe(() => window.fbq.getState().pixels.reduce((n, p) => n + (p.eventCount || 0), 0), 0);

  const layer = safe(
    () => (Array.isArray(window.dataLayer) ? window.dataLayer : []).slice(0, 300),
    [],
  );
  const consentDefault = layer
    .filter((e) => e && e[0] === "consent" && e[1] === "default")
    .map((e) => safe(() => ({ ad: e[2].ad_storage, analytics: e[2].analytics_storage }), null))
    .find(Boolean);
  const consentUpdated = layer.some((e) => e && e[0] === "consent" && e[1] === "update");

  const gScripts = `${joined}\n${inline}`;
  const nav = performance.getEntriesByType("navigation")[0];
  const cls = (() => {
    let best = 0;
    let cur = 0;
    let first = 0;
    let last = 0;
    for (const s of shifts) {
      if (s.hadRecentInput) continue;
      if (cur && s.startTime - last < 1000 && s.startTime - first < 5000) cur += s.value;
      else {
        cur = s.value;
        first = s.startTime;
      }
      last = s.startTime;
      best = Math.max(best, cur);
    }
    return best;
  })();

  const heavy = res
    .filter((r) => r.initiatorType === "img" || /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(r.name))
    .map((r) => ({ url: r.name, kb: Math.round((r.encodedBodySize || 0) / 1024) }))
    .filter((r) => r.kb > 400)
    .sort((a, b) => b.kb - a.kb)
    .slice(0, 5);

  /* A cookie banner that is still open: tags may be waiting behind it. */
  const banners = [...document.querySelectorAll("div,section,aside,dialog,form")].filter((el) => {
    if (el.getAttribute("role") !== "dialog" && el.tagName !== "DIALOG" && !/^(fixed|sticky)$/.test(getComputedStyle(el).position)) return false;
    const text = el.textContent;
    if (text.length > 6000 || !/cookie|consent/i.test(text)) return false;
    return visible(el) && /accept|agree|allow|decline|reject|got it|akzeptieren|accepter|aceptar/i.test(text);
  });
  const inBanner = (el) => banners.some((b) => b.contains(el));

  const clickables = [...document.querySelectorAll("a[href],button,input[type=submit],[role=button]")].filter(visible);
  const inMain = (el) => !inBanner(el) && !el.closest("header,nav,footer,[role=dialog],[role=navigation],[aria-modal=true]");
  const label = (el) => (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
  const ACTION =
    /\b(buy|shop|add to (cart|bag|basket)|order|get|start|book|call|try|find|sign ?up|join|contact|request|subscribe|download|learn|claim|schedule|enquire|inquire|quote|apply|donate|register|checkout|view|see|choose|select)\b/i;
  const looksLikeButton = (el) => {
    if (el.tagName !== "A") return true;
    const s = getComputedStyle(el);
    const filled = s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent";
    return filled || parseFloat(s.borderTopWidth) > 0 || s.backgroundImage !== "none";
  };
  const fold = innerHeight;
  const actions = clickables
    .filter((el) => inMain(el) && looksLikeButton(el))
    .map((el) => ({ text: label(el), top: el.getBoundingClientRect().top + scrollY }))
    .filter((a) => a.text.length > 1 && a.text.length < 60 && !/^(skip to|close|open|slide \d|go to slide|previous|next|menu|search|play|pause|accessibility)/i.test(a.text));
  const firstScreen = actions.filter((a) => a.top < fold);

  const forms = [...document.forms]
    .filter((f) => visible(f) && inMain(f))
    .map(
      (f) =>
        [...f.elements].filter(
          (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(hidden|submit|button|image|reset)$/.test(e.type) && visible(e),
        ).length,
    )
    .filter(Boolean);

  const links = [...document.querySelectorAll("a[href]")].map((a) => ({ t: (a.innerText || a.textContent || "").toLowerCase(), h: a.href }));
  const link = (re) => links.some((l) => re.test(l.t) || re.test(l.h));
  const h1s = [...document.querySelectorAll("h1")].map((h) => h.innerText.trim().replace(/\s+/g, " ")).filter(Boolean);
  const types = uniq(
    [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) =>
      ids(/"@type"\s*:\s*"([A-Za-z]+)"/g, s.textContent),
    ),
  );

  return {
    url: location.href,
    host: location.hostname,
    https: location.protocol === "https:",
    query: location.search,
    status: nav?.responseStatus || 0,
    title: document.title.trim(),
    description: meta('meta[name="description" i]'),
    h1s,
    viewport: meta('meta[name="viewport" i]'),
    noindex: /noindex/i.test(meta('meta[name="robots" i]')),
    ogImage: meta('meta[property="og:image"]'),
    schema: types,
    overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    shopify: Boolean(window.Shopify?.shop || has(/cdn\.shopify\.com|\/cdn\/shopifycloud\//)),
    tags: {
      meta: { ids: metaIds, events: metaEvents, count: metaCount, loaded: typeof window.fbq === "function" || has(/connect\.facebook\.net\/[^/]+\/fbevents/) },
      ga4: uniq([...ids(/[?&]id=(G-[A-Z0-9]{6,12})\b/g, joined), ...ids(/[?&]tid=(G-[A-Z0-9]{6,12})\b/g, joined), ...ids(/gtag\(\s*['"]config['"]\s*,\s*['"](G-[A-Z0-9]{6,12})/g, inline)]),
      ads: uniq([...ids(/[?&]id=(AW-\d{8,12})\b/g, joined), ...ids(/gtag\(\s*['"]config['"]\s*,\s*['"](AW-\d{8,12})/g, inline), ...ids(/(?:viewthroughconversion|pagead\/conversion)\/(\d{8,12})/g, joined).map((x) => `AW-${x}`)]),
      gtm: uniq([...ids(/gtm\.js\?id=(GTM-[A-Z0-9]{4,10})/g, joined), ...ids(/['"](GTM-[A-Z0-9]{4,10})['"]/g, inline), ...ids(/ns\.html\?id=(GTM-[A-Z0-9]{4,10})/g, joined)]),
      tiktok: uniq([...ids(/analytics\.tiktok\.com\/[^?]*\?(?:[^"'\s]*&)?sdkid=([A-Z0-9]{10,30})/g, joined), ...ids(/ttq\.load\(\s*['"]([A-Z0-9]{10,30})/g, inline)]),
      ua: ids(/['"=](UA-\d{4,10}-\d{1,3})\b/g, gScripts),
    },
    consent: { deniedByDefault: consentDefault?.ad === "denied" || consentDefault?.analytics === "denied", updated: consentUpdated, banner: banners.length > 0 },
    speed: {
      lcp: lcpEntries.length ? Math.round(lcpEntries[lcpEntries.length - 1].startTime) : 0,
      cls: Math.round(cls * 1000) / 1000,
      ttfb: nav ? Math.round(nav.responseStart) : 0,
      requests: res.length,
      heavy,
    },
    actions: {
      first: uniq(firstScreen.map((a) => a.text)).slice(0, 6),
      clear: firstScreen.some((a) => ACTION.test(a.text)),
      total: actions.length,
    },
    forms,
    brokenImages: [...document.images].filter((i) => i.complete && i.currentSrc && !i.naturalWidth && visible(i)).length,
    trust: {
      privacy: link(/privacy|datenschutz|privacidad|confidentialit|privacybeleid/),
      contact: link(/contact|kontakt|contacto|support|help/) || links.some((l) => /^(tel|mailto):/.test(l.h)) || link(/wa\.me|api\.whatsapp/),
      returns: link(/refund|return|shipping|delivery|versand|livraison|env[ií]o/),
    },
    sells: Boolean(document.querySelector('form[action*="/cart/add"],[name="add-to-cart"],.add_to_cart_button')) || types.includes("Product"),
  };
}
