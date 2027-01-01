import test from "node:test";
import assert from "node:assert/strict";
import {
  combinePostCoverage,
  confidenceFromCoverage,
  makeCoverageUnit,
  summarizeAuditCoverage
} from "../src/core/coverage.mjs";

test("coverage unit never exceeds 100 percent", () => {
  const unit = makeCoverageUnit({ expected: 10, returned: 12, modality: "likes" });
  assert.equal(unit.matched, 10);
  assert.equal(unit.missing, 0);
  assert.equal(unit.percent, 100);
});

test("unknown coverage stays explicitly unknown", () => {
  const unit = makeCoverageUnit({ expected: null, returned: 5, known: false, modality: "comments" });
  assert.equal(unit.known, false);
  assert.equal(unit.percent, null);
  assert.equal(unit.missing, null);
});

test("post coverage requires every selected modality to be evaluable", () => {
  const combined = combinePostCoverage({
    likes: makeCoverageUnit({ expected: 100, returned: 95, modality: "likes" }),
    comments: makeCoverageUnit({ expected: null, returned: 2, known: false, modality: "comments" })
  });

  assert.equal(combined.complete, false);
  assert.equal(combined.percent, null);
});

test("strong audit coverage produces high confidence", () => {
  const posts = Array.from({ length: 10 }, (_, index) => ({
    id: `p${index}`,
    coverage: {
      likes: makeCoverageUnit({ expected: 100, returned: 98, modality: "likes" }),
      comments: makeCoverageUnit({ expected: 20, returned: 20, modality: "comments" })
    }
  }));

  const summary = summarizeAuditCoverage(posts);
  assert.equal(summary.evaluablePosts, 10);
  assert.equal(summary.highCoveragePosts, 10);
  assert.equal(summary.confidence.level, "high");
  assert.ok(summary.overallPercent > 95);
});

test("weak coverage prevents zero observations from being treated as strong evidence", () => {
  const posts = Array.from({ length: 4 }, (_, index) => ({
    id: `p${index}`,
    coverage: {
      likes: makeCoverageUnit({ expected: 100, returned: 50, modality: "likes" }),
      comments: makeCoverageUnit({ expected: 20, returned: 10, modality: "comments" })
    }
  }));

  const summary = summarizeAuditCoverage(posts);
  assert.equal(summary.confidence.level, "low");
  assert.equal(summary.overallPercent, 50);
});

test("confidenceFromCoverage explains why data is not evaluable", () => {
  const result = confidenceFromCoverage({ overallPercent: null, highCoveragePostPercent: null });
  assert.equal(result.level, "low");
  assert.ok(result.reasons.length > 0);
});

test("missing counts stay unknown and observed zeros remain evaluable", () => {
  for (const invalid of [null, undefined, "", "   ", false, [], {}, -1, 1.5, Infinity]) {
    const missing = makeCoverageUnit({ expected: invalid, returned: 0 });
    assert.equal(missing.expected, null);
    assert.equal(missing.known, false);
    assert.equal(makeCoverageUnit({ expected: 2, returned: invalid }).percent, null);
  }
  assert.equal(makeCoverageUnit({ expected: "0", returned: 0 }).percent, 100);
  const unit = makeCoverageUnit({ expected: 0, returned: 0 });
  const summary = summarizeAuditCoverage([{ coverage: { likes: unit, comments: unit } }]);
  assert.equal(summary.evaluablePosts, 1);
  assert.equal(summary.overallPercent, null);
  assert.equal(summary.confidence.level, "low");
});

test("unknown posts reduce confidence even when every known count matches", () => {
  const likes = makeCoverageUnit({ expected: 8, returned: 8 });
  const comments = makeCoverageUnit({ expected: 2, returned: 2 });
  const posts = Array.from({ length: 10 }, () => ({ coverage: { likes, comments } }));
  delete posts[0].coverage.comments;
  const oneMissing = summarizeAuditCoverage(posts);
  assert.equal(oneMissing.unknownPosts, 1);
  assert.equal(oneMissing.overallPercent, 100);
  assert.equal(oneMissing.highCoveragePostPercent, 90);
  assert.equal(oneMissing.confidence.level, "medium");
  assert.equal(oneMissing.diagnostics[0].percent, null);

  for (const post of posts.slice(1, 9)) post.coverage.comments = makeCoverageUnit({ expected: 2, returned: 1, known: false });
  const partial = summarizeAuditCoverage(posts);
  assert.equal(partial.unknownPosts, 9);
  assert.equal(partial.highCoveragePostPercent, 10);
  assert.equal(partial.confidence.level, "low");

  for (const modality of ["likes", "comments"]) {
    const single = summarizeAuditCoverage(posts.slice(-1), { enabledModalities: [modality] });
    assert.equal(single.overallPercent, 100);
    assert.equal(single.confidence.level, "low");
  }
});
