# Instagram Engagement Auditor

<p align="center">
  <a href="https://jaetxylor.github.io/Instagram-Engagement-Auditor/"><strong>Open dashboard and scanner</strong></a>
</p>

A read-only browser-based Instagram audit tool for analyzing follower relationships, post engagement, inactivity confidence, profile engagement-rate estimates, and follower/following ratios.

Created by [@jaetxylor](https://github.com/jaetxylor).

## Safari extension beta for iPhone and iPad

This branch packages Engagement Auditor 4.0.0 for Safari with the V3.1 scanner improvements and an offline report viewer. After installing a signed build, enable the extension, open Instagram in Safari and choose **Run Engagement Audit**. No userscript manager is needed. Start with Quick, keep the tab visible and review the coverage notes. Saved progress uses browser site storage. Export JSON to Files for comparisons.

See the [TestFlight preparation and device checklist](docs/TESTFLIGHT.md) and [mobile guide](docs/MOBILE_AND_EXTENSIONS.md). The unsigned resources ZIP requires Apple packaging before it can be installed.

## Review a saved audit

Use **Open saved reports** in the extension for V3.0, V3.1 and V4 JSON files. For the public V3 scanner, open the [dashboard](https://jaetxylor.github.io/Instagram-Engagement-Auditor/) on a desktop, iPad or phone. The first screen uses fictional sample data. You can explore it without signing in.

1. Choose **Open audit** to read a full V3.0 or V3.1 JSON export (up to 50 MiB per file). CSV and Instagram's own data downloads use different formats.
2. Switch between engagement rate, likes and comments for up to 24 recent posts. A gap means a count was unavailable. **Posts** includes all scanned posts.
3. Select a group in the engagement chart to explore followers. Search by name or handle, sort results and export the full filtered list as CSV.
4. Choose **Compare** to add a report exported earlier for the same account. You can also open two reports together from the sample dashboard. V3.1 checks the account IDs. V3.0 lacks this identifier, so confirm the accounts match before proceeding.
5. Select **Newly listed**, **No longer listed** or **In both audits** to see the corresponding accounts. The comparison matches follower IDs across handle changes. The missing group shows the earlier audit's data. An absent ID alone cannot establish that someone chose to unfollow you.

The viewer processes files in memory and ignores imported avatar URLs. Reload the page or choose **Clear reports & show sample** to discard the open reports. Your downloaded files stay on your device. Changes in engagement rate use percentage points. Compare similar scan settings and review coverage before interpreting a change.

## Scanner features

- Scan followers and following
- Identify accounts you follow that do not follow you back
- Scan likes and comments on your own posts
- Cross-check post engagement against your followers
- Separate accounts into high-confidence inactive, likely inactive, uncertain, low observed engagement, and active groups
- Measure identity-response coverage so incomplete Instagram responses are not treated as proof of inactivity
- Calculate a profile engagement-rate estimate from recent post likes/comments and follower count
- Optional follower/following profile-ratio analysis
- Find followed accounts whose **following count is higher than their follower count**
- Export audit data to CSV and JSON
- Local browser-session processing; no external account database
- No automated follow, unfollow, like, comment, or DM actions

## Run a new audit

### Open Developer Tools

Use **Chrome or Edge on desktop** for the easiest Snippets workflow.

| System | Open Developer Tools | Open Console directly |
|---|---|---|
| **Windows** | `Ctrl + Shift + I` or `F12` | `Ctrl + Shift + J` |
| **macOS / Mac** | `⌘ Command + ⌥ Option + I` | `⌘ Command + ⌥ Option + J` |

After Developer Tools opens, select **Sources → Snippets**. If the left sidebar is hidden, click the `>>` overflow menu in DevTools and choose **Sources**.

> **Safari users:** Safari does not provide the same Chrome/Edge Snippets workflow. Chrome or Edge on macOS is recommended for this tool.

### Option A — Copy from the dashboard

1. Open the **[dashboard](https://jaetxylor.github.io/Instagram-Engagement-Auditor/)**.
2. Select **Get scanner**. Review the source, then choose **Copy auditor code**. Only run code you trust.
3. Open [Instagram](https://www.instagram.com/) on desktop and log in.
4. Open Developer Tools using the shortcut above:
   - **Windows:** `Ctrl + Shift + I` or `F12`
   - **Mac:** `⌘ Command + ⌥ Option + I`
5. Go to **Sources → Snippets**.
6. Click **+ New snippet**.
7. Paste the copied code into the snippet.
8. Run the snippet with the **▶ Run** button or `Ctrl + Enter` / `⌘ Command + Enter`.
9. Start the audit. By default it scans 12 posts to keep the request count down. You can select 24, 50, 100 or all returned posts.
10. Choose **Export JSON** and open the saved file in the dashboard. Keep it private. It includes the account ID, scan settings, usernames, follower IDs and engagement history.

Using a DevTools Snippet is recommended over repeatedly pasting code directly into the Console.

### Option B — Copy the JavaScript file directly

1. Open [`instagram-engagement-auditor.js`](./instagram-engagement-auditor.js).
2. Copy the entire file.
3. Open Instagram in your desktop browser and log in.
4. Open Developer Tools:
   - **Windows:** `Ctrl + Shift + I` or `F12`
   - **Mac:** `⌘ Command + ⌥ Option + I`
5. Open **Sources → Snippets**.
6. Create a new snippet and paste the code.
7. Run the snippet.

## Core audit workflow

The scanner runs through five phases:

1. **Followers** — loads the accounts following you.
2. **Following** — loads the accounts you follow.
3. **Posts** — loads your profile posts.
4. **Engagement** — reads liker/commenter identities returned to your logged-in browser session.
5. **Scoring** — calculates engagement classifications, confidence, coverage, and profile-level metrics.

During relationship pagination, Instagram does not always expose the total number of pages in advance. The interface therefore shows the current phase and loaded-account count rather than pretending it knows an exact relationship-pagination percentage.

## Engagement classifications

A major goal of the auditor is to distinguish **absence of observed engagement** from **proof of inactivity**.

Depending on the interaction identity coverage returned by Instagram, followers may be classified as:

- **High-confidence inactive** — no observed likes/comments and strong identity coverage
- **Likely inactive** — no observed likes/comments with medium confidence
- **Uncertain** — no observed likes/comments, but coverage is too incomplete to make a strong negative claim
- **Low observed engagement** — some engagement exists, but it falls below the configured participation threshold
- **Active** — engagement exceeds the low-engagement threshold

The scanner counts identifiable comments and unique likers. The overall coverage percentage only includes known totals. Unknown posts still count against confidence. V3.1 requires both channels and positive interaction totals for an inactivity estimate. One skipped channel or no interactions across the entire sample leaves unobserved followers uncertain.

High confidence requires known coverage on every post, at least 95% overall coverage and at least 90% of posts with combined coverage of 90% or more. Medium confidence requires at least 80% overall and 70% of posts meeting that per-post threshold. Older exports retain their original labels and may overstate confidence.

Pause suspends further reads. Stop cancels the current wait or request. A rate limit, a login challenge or a session change interrupts the scan. Start a new audit after resolving the issue. A failed interaction page can still contribute observed activity, but its coverage remains unknown.

## Profile engagement rate

The profile analytics section includes a transparent engagement-rate estimate.

```text
ER per post = (likes + comments) / followers × 100
```

The auditor uses up to the 12 most recent usable posts, removes statistical outliers with the standard **1.5×IQR** rule, and reports the median of the remaining per-post engagement rates.

It also reports average likes, average comments, an all-scanned-post engagement-rate estimate, and the number of statistical outliers removed.

## Follow-ratio analysis

After the main audit completes, you can optionally enrich followed accounts with profile follower/following counts. The scanner reuses counts for up to seven days in the browser's Instagram storage. Use **Clear 7-day ratio cache** to remove them. The scanner still works when storage is unavailable.

The ratio scanner can be scoped to groups such as:

- current filtered results
- high-confidence inactive accounts you follow
- likely inactive accounts you follow
- uncertain accounts you follow
- low-engagement accounts you follow
- accounts not following you back
- all accounts you follow

For enriched profiles, the auditor calculates:

```text
Following / Followers ratio
Following - Followers delta
```

and provides a dedicated view for followed accounts where:

```text
Following > Followers
```

Profile enrichment is optional because checking every followed account can require many additional authenticated requests.

## Exports

The auditor can export:

- follower engagement classifications
- observed likes/comments
- engagement participation rate
- confidence and coverage data
- relationship state
- profile follower/following counts when enriched
- following/follower ratio and delta
- profile-level engagement-rate metrics
- per-post coverage diagnostics

The scanner's **Export CSV** includes the entire filtered account list across pages. **Export JSON** includes all followers, the current filtered view, profile metrics, posts, coverage and scan settings. Use JSON for dashboard comparisons. The scanner displays 50 rows at a time and the dashboard displays 25.

## Privacy and safety

The project is designed as a read-only audit tool.

It does **not** intentionally:

- unfollow accounts
- follow accounts
- like posts
- comment on posts
- send DMs
- upload your follower data to an external server
- ask you to enter your Instagram password into the tool

The script operates inside your existing logged-in Instagram browser session and reads data available to that session.

## Important limitations

Instagram's private web endpoints are undocumented and can change without notice. Responses may also be incomplete, rate-limited, or unavailable for some accounts/posts.

Because of that:

- treat low-confidence negative results as unknown rather than definitive inactivity
- review coverage diagnostics before making decisions based on the results
- avoid repeatedly running large scans in a short period
- use the tool at your own risk

This project is independent and is not affiliated with, endorsed by, sponsored by, or officially connected with Instagram or Meta.

## Development

The V3.1 desktop scanner is a standalone JavaScript snippet. The GitHub Pages dashboard uses `index.html`, `dashboard.css`, `dashboard.mjs` and `report.mjs`. Serve the repository root over HTTP so the browser can load the modules and fetch the scanner from the same origin. No build step or third-party dependencies are needed.

Run the full checks with Node.js 22.2 or newer using `npm run validate`. Build the upload ZIP with `npm run package:safari` and Python 3. For just the desktop scanner and viewer, run the following checks.

```bash
node --check instagram-engagement-auditor.js
node --check dashboard.mjs
node --check report.mjs
node --test test/*.test.mjs
```

For a local preview, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/). Check the sample, select a follower group, test pagination and CSV export, then open **Get scanner** and verify the source matches the root JavaScript file. Keep real audit exports out of the repository.

## License

Licensed under the **Apache License 2.0**. See [`LICENSE`](./LICENSE).

Copyright 2026 @jaetxylor.
