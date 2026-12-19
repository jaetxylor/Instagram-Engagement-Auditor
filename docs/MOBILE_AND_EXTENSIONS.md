# Safari on iPhone and iPad

See the [TestFlight packaging and device guide](TESTFLIGHT.md) for the unsigned 4.0.0 candidate. The Safari extension is independent of the V3.1 desktop snippet. No userscript manager or console is required.

## Use the extension

1. Install the signed containing app and enable Engagement Auditor in Safari. Use the Instagram website in Safari, signed in to your own account.
2. Allow access on Instagram, reload the page if needed and open the extension from the page menu. Select **Run Engagement Audit**.
3. Select Quick for up to 12 recent posts or Custom for a smaller run. Deep scans can make many requests. Keep Safari visible and check the saved progress message before leaving.
4. Review engagement and coverage. Incomplete lists and missing totals affect confidence. Profile counts require an optional additional lookup.
5. Export JSON to Files. Use **Open saved reports** in the popup to review or compare exports without a connection to the hosted dashboard. The viewer starts with fictional data and reads only files you choose.

## Extension boundaries

The manifest requests activeTab and limits the content script to the top-level HTTPS documents for instagram.com, www.instagram.com and m.instagram.com. The script registers a message listener at document idle. The toolbar opens the interface on demand. The scanner and report viewer use packaged code. No remote code, arbitrary request forwarding or account mutation actions are needed.

The shared scanner handles touch controls, safe areas, scroll restoration and pause on document visibility changes. Browser storage may be unavailable, cleared or evicted. Read the storage warning and export before closing Safari. See the [data handling notes](TESTFLIGHT.md#data-handling).

## Test the package

```sh
npm run validate
npm run package:safari
npm install --no-save --package-lock=false playwright@1.56.1
npx playwright install --with-deps webkit chromium
PLAYWRIGHT_BROWSER=webkit npm run test:browser
PLAYWRIGHT_BROWSER=chromium npm run test:browser
```

The automated tests use fictional responses. The production package contains no login, test account or test harness. The unpacked `dist/web-extension` folder can also be loaded for development in a desktop Manifest V3 browser. The signed iOS package targets Safari on iPhone and iPad.
