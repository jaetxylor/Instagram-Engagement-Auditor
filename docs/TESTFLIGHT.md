# Engagement Auditor 4.0.0 for iPhone and iPad

The release file is `Engagement-Auditor-Safari-4.0.0.zip`. It contains the WebExtension resources for Apple's packager. Installation on an iPhone or iPad requires the signed app that Apple produces. The GitHub check builds unsigned targets and cannot enroll a team, reserve names, sign a release or invite testers.

## Package from an iPad

1. Use an enrolled Apple Developer team with access to [App Store Connect](https://appstoreconnect.apple.com/). Check for an existing iOS app record before creating one. Confirm the intended team, app name and identifier. The proposed name is **Engagement Auditor**, the proposed ID is `com.jaetxylor.engagementauditor` and the suggested internal SKU is `EA-SAFARI-IOS-4`. Availability has not been checked. The iOS platform covers iPadOS too.
2. In **Users and Access → Xcode Cloud → Safari Web Extension Packager**, choose **Upload**. Select the iOS record and the release ZIP from Files. If downloading from GitHub Actions, extract its outer artifact once. The upload ZIP must have `manifest.json` at its root. Packaging uses the team's Xcode Cloud allowance.
3. Check the packaging report for compatibility or icon warnings. Verify the app icon, bundle ID, version, build number and device families before distribution. For a repeat upload choose a new build number. The project generated on macOS in CI uses `com.jaetxylor.engagementauditor.Extension` for the embedded extension.
4. After processing, open **TestFlight**, complete the required contact and compliance information with the team owner, and select the processed build for internal testing. Run the device checklist below before wider distribution. Keep review credentials, private reports, cookies and signing material out of GitHub.

See [Apple's instructions for packaging in a browser](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect) and the [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/).

## Suggested beta description

Review follower relationships and engagement on your own Instagram posts in Safari. See where missing data limits confidence, explore individual accounts, export a report and compare two saved audits. The extension uses your signed-in Instagram website session. It runs on demand and cannot follow, unfollow, like, comment or send messages for you.

## What to test

Install from TestFlight. Enable Engagement Auditor in Safari's extensions settings. Sign in on instagram.com in Safari and allow access to that site. Open the extension from the page menu, tap **Run Engagement Audit** and choose **Quick audit**. Keep the tab visible. Try pausing and resuming, then review the coverage notes and filter accounts. Save a JSON report to Files and reopen it from **Open saved reports**. Include your device, OS version, orientation and steps in feedback. Omit account names, cookies and unredacted reports.

## Signed device checklist

Record results separately on a physical iPhone and iPad. A simulator pass does not verify Safari's extension settings, permission prompts, Apple signing or a live account.

| Check | Expected result |
| --- | --- |
| Install, deny access, then grant access and reload | The popup explains the next step. No requests run until a scan is started. |
| Use the Instagram website in Safari | The extension opens once. A second tap preserves progress. A signed-out tab shows login guidance. |
| Quick, custom and interrupted runs | One active scan. Pausing stops reads. Resume uses the saved settings and same account. Cancel leaves no active requests. |
| Background Safari, switch tabs, lock and reopen | The scan pauses when Safari reports a hidden tab. Recover from the last saved checkpoint after tab eviction. Check the storage warning if persistence is unavailable. |
| Rotate, resize iPad windows and show the keyboard | Search, filters, buttons, account details and the last row remain reachable. Check safe areas and text size. |
| Optional profile counts and audit quality | Review partial coverage and missing values. Pause profile lookups and confirm completed counts survive reloading when stored. |
| Files and Share | Save CSV and JSON. Cancel Share without retrying or duplicating files. Check that the filtered CSV includes rows beyond the first page. |
| Open saved reports | Load a V3.1 export and a V4 export for the same account, check charts and changes, and reject a mismatched account. |
| Clear local history and close the overlay | Verify saved checkpoints and counts are removed, and scrolling returns to the Instagram page. Files saved separately remain in Files. |

Use a permitted test account and small scans. Stop if Instagram returns a challenge, login error or rate limit. Avoid repeated scans. Undocumented web endpoints can change or return incomplete data. Confirm any required platform permissions and review the team's privacy disclosures before external testing.

## Data handling

The extension reads the signed-in account identifier and sends read requests to Instagram through the current browser session. The scanner has no developer analytics backend. Browser site storage can retain checkpoints, identifiers, usernames, relationship lists, engagement observations, comment text, profile image URLs and cached profile counts. Treat this as site data accessible in the page's origin. Disabling the extension is not a data deletion step. Clear local history using the scanner, clear the report viewer separately and delete exported files where you saved or shared them.

## Rebuild and verify

Use Node 22.2 or newer and Python 3. Run these commands in the repository root.

```sh
npm run validate
npm run package:safari
```

The build generates the icons from the dashboard mark and includes the offline viewer. The packaging step verifies the allowed file list, checks ZIP integrity, compares each member with the build output and prints the SHA-256 digest. No Apple signing material is required to create this file.

The Validate workflow also runs Playwright with WebKit and Chromium. The Safari Package Check workflow builds a simulator app and unsigned iOS Release, then runs a separate XCUITest host with the same bundled content script in an isolated WKWebView. It uses simulated responses and saves per-device result bundles and screenshots. To repeat on a Mac with Xcode, XcodeGen and both iOS simulator families installed, run `python3 scripts/simulator/run.py` after building. See [mobile testing](MOBILE_AND_EXTENSIONS.md).
