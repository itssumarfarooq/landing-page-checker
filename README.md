# Landing Page Checker

A free Chrome extension that tells you if a landing page is ready for paid ads. Open the page, click the icon, and get a clear list of what to fix.

Made by [Rankital](https://rankital.co), a performance marketing and SEO agency. Full guide: [Landing Page Checker](https://rankital.co/resources/landing-page-checker).

![Landing Page Checker showing two problems to fix](docs/screenshot.png)

## What it checks

| Area | Checks |
| --- | --- |
| Tracking | Meta Pixel, GA4, Google Ads tag, Google Tag Manager, TikTok Pixel, duplicate pixels, cookie consent |
| Speed | Largest Contentful Paint, layout shift, server response, heavy images |
| Message | Main headline, first-screen button, long forms, broken images |
| Trust | HTTPS, privacy policy, contact route, shipping and returns pages on stores |

It also has:

- **A click tracking test.** It reloads the page with test UTM, `gclid` and `fbclid` values and tells you if the site drops them.
- **A UTM builder** with dynamic values for Meta, Google and TikTok ads.
- **A report you can copy** and send to a client or developer.

## Install from this repository

1. Download the code (Code, then Download ZIP) and unzip it.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose **Load unpacked** and select the `extension` folder.

## Limits

- Speed is measured on your computer, for one visit. For real visitor data, use PageSpeed Insights.
- Shopify can run tags in a sandbox that a page checker cannot read. The extension tells you when this may apply.
- It confirms that a tag is on the page. It cannot confirm that your ad account records the conversion.

## Privacy

Nothing leaves your browser. There is no account, server or analytics. The extension uses two permissions, `activeTab` and `scripting`, and reads a page only when you click the icon. See [PRIVACY.md](PRIVACY.md).

## Development

There is no build step and there are no dependencies. Run the tests with Node:

```
node --test test/
```

`collect.js` reads the page, `rules.js` turns the facts into findings, and `popup.js` shows them. To add a check, collect the fact, add a rule and add a test.

## License

MIT
