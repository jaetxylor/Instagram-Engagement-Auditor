# Engagement Auditor Privacy Notice

**Effective 20 December 2026 · Engagement Auditor browser extension v4.0.0**

Engagement Auditor helps users examine follower relationships and post engagement for their own Instagram account. It also allows users to open and compare previously exported reports. The tool is independently developed and is not affiliated with Meta or Instagram.

## Information processed

When you start an audit, the extension uses the signed-in Instagram website session to identify your account and make read-only requests to Instagram. The browser sends normal session credentials to Instagram; the extension reads the account identifier and CSRF token when available to keep requests associated with the signed-in session. The extension does not ask for your Instagram password.

Depending on audit options and Instagram responses, information processed includes account IDs, usernames, display names, profile image URLs, private/verified indicators, follower and following relationships and counts, post identifiers and dates, like and comment counts, engagement observations, and text and timestamps of comments and replies. The tool does not request direct messages or perform follow, unfollow, like, comment or messaging actions.

## Purpose and use

The extension uses this information to run the requested audit, display engagement estimates and coverage, allow a scan to resume, and compare past reports. It uses Instagram's website endpoints, whose behavior can change. Results can be incomplete and should not be treated as conclusive evidence of another person's behavior.

The extension processes data in your browser. It has no developer-operated account database, third-party analytics or advertising integration. Information is not sold, provided to advertisers or used to build advertising profiles. Normal audit requests are sent to Instagram through your current browser session. Instagram's own policies govern its website. If you export or share a report, the destination is chosen by you and is governed by that destination's policies.

## Storage and deletion

Audit checkpoints and profile count cache entries may be retained in browser site storage on Instagram's origin. Cached profile counts are designed to expire after seven days; other saved progress can remain until cleared or replaced. Site storage is subject to the browser's own controls and may be accessible to the website origin. Saved report imports in the separate viewer are processed in memory.

To remove saved scanner data, use Clear local history in the scanner or clear website data in your browser. Closing or disabling the extension alone does not necessarily delete stored site data. In the saved report viewer, use Clear reports & show sample or reload to discard open reports. Exported JSON and CSV files remain in their selected locations until you delete them. Treat reports as sensitive, since they can contain information about other accounts.

## Chrome Web Store Limited Use

For the Chrome extension, information handled by Engagement Auditor is used to provide its stated user-facing functionality, and its use adheres to the Chrome Web Store User Data Policy, including its [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). It is not used to determine creditworthiness or for lending.

## Contact and changes

For product or privacy questions, contact independent developer Jeremiah Leow at [jeremiah.leow@insourceai.sg](mailto:jeremiah.leow@insourceai.sg). Engagement Auditor is a personal project. For general product issues, use the project's [GitHub issue page](https://github.com/jaetxylor/Instagram-Engagement-Auditor/issues). Do not include cookies, raw audit files, private account information or credentials in a public issue. This notice should be updated before any material change to the extension's data handling.
