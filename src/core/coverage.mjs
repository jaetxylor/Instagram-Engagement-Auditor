import { average, clamp, countOrNull } from "./statistics.mjs";

export const DEFAULT_CONFIDENCE_THRESHOLDS = Object.freeze({
  highOverall: 95,
  highPosts: 90,
  highPostCoverage: 90,
  mediumOverall: 80,
  mediumPosts: 70
});

export function makeCoverageUnit({ expected, returned, known = true, modality = "unknown" } = {}) {
  const expectedNumber = countOrNull(expected);
  const returnedNumber = countOrNull(returned);

  if (!known || expectedNumber == null || returnedNumber == null) {
    return {
      modality,
      known: false,
      expected: expectedNumber,
      returned: returnedNumber,
      matched: null,
      missing: null,
      percent: null
    };
  }

  const matched = Math.min(expectedNumber, returnedNumber);
  const percent = expectedNumber === 0
    ? 100
    : clamp((matched / expectedNumber) * 100, 0, 100);

  return {
    modality,
    known: true,
    expected: expectedNumber,
    returned: returnedNumber,
    matched,
    missing: Math.max(0, expectedNumber - returnedNumber),
    percent
  };
}

export function combinePostCoverage(modalities = {}) {
  const entries = Object.entries(modalities)
    .map(([name, value]) => ({ name, ...(value ?? makeCoverageUnit({ modality: name })) }));
  const evaluable = entries.filter(entry => entry.known && Number.isFinite(entry.percent));

  return {
    modalities: entries,
    evaluableModalities: evaluable.length,
    totalModalities: entries.length,
    complete: entries.length > 0 && evaluable.length === entries.length,
    percent: entries.length > 0 && evaluable.length === entries.length
      ? average(evaluable.map(entry => entry.percent))
      : null
  };
}

export function confidenceFromCoverage(summary, thresholds = DEFAULT_CONFIDENCE_THRESHOLDS) {
  const overall = summary?.overallPercent;
  const highPostPercent = summary?.highCoveragePostPercent;
  const reasons = [];
  const modalities = summary?.enabledModalities ?? ["likes", "comments"];
  const bothChannels = modalities.includes("likes") && modalities.includes("comments");
  if (!bothChannels) reasons.push("Assessing inactivity requires scanning both likes and comments.");
  if (summary?.unknownPosts) reasons.push(`${summary.unknownPosts} posts have unknown identity coverage.`);

  let level = "low";
  if (!Number.isFinite(overall) || !Number.isFinite(highPostPercent)) {
    reasons.push("Too few known interactions to assess inactivity.");
  } else {
    reasons.push(`Identity coverage across known counts is ${overall.toFixed(1)}%.`);
    reasons.push(`${highPostPercent.toFixed(1)}% of all scanned posts meet the high-coverage threshold.`);
    if (bothChannels && overall >= thresholds.mediumOverall && highPostPercent >= thresholds.mediumPosts) {
      level = !summary.unknownPosts && overall >= thresholds.highOverall && highPostPercent >= thresholds.highPosts
        ? "high" : "medium";
    }
  }

  return { level, percent: Number.isFinite(overall) ? overall : null, reasons };
}

export function summarizeAuditCoverage(posts, {
  enabledModalities = ["likes", "comments"],
  thresholds = DEFAULT_CONFIDENCE_THRESHOLDS
} = {}) {
  let expected = 0;
  let matched = 0;
  let evaluableUnits = 0;
  let incompletePosts = 0;
  let highCoveragePosts = 0;
  let evaluablePosts = 0;

  const diagnostics = Array.from(posts ?? []).map((post, index) => {
    const selected = {};

    for (const modality of enabledModalities) {
      selected[modality] = post?.coverage?.[modality];
    }

    const combined = combinePostCoverage(selected);

    for (const unit of combined.modalities) {
      if (!unit.known || !Number.isFinite(unit.expected) || !Number.isFinite(unit.matched)) continue;
      expected += unit.expected;
      matched += unit.matched;
      evaluableUnits += 1;
    }

    if (combined.complete && Number.isFinite(combined.percent)) {
      evaluablePosts += 1;
      if (combined.percent >= thresholds.highPostCoverage) highCoveragePosts += 1;
      if (combined.percent < 100) incompletePosts += 1;
    }

    return {
      index,
      postId: String(post?.id ?? post?.pk ?? ""),
      shortcode: post?.shortcode ?? post?.code ?? "",
      ...combined
    };
  });

  // Coverage uses known totals only. Unknown posts still lower confidence.
  const overallPercent = expected > 0 ? clamp((matched / expected) * 100, 0, 100) : null;
  const highCoveragePostPercent = diagnostics.length ? (highCoveragePosts / diagnostics.length) * 100 : null;

  const summary = {
    enabledModalities: [...enabledModalities],
    unknownPosts: diagnostics.length - evaluablePosts,
    expected,
    matched,
    evaluableUnits,
    evaluablePosts,
    highCoveragePosts,
    highCoveragePostPercent,
    incompletePosts,
    overallPercent,
    diagnostics
  };

  return {
    ...summary,
    confidence: confidenceFromCoverage(summary, thresholds)
  };
}
