import { Record as Rec } from "effect";
import { expect, it } from "vite-plus/test";

import {
  advisoriesIn,
  judge,
  overrideKeysOf,
  peerIssuesIn,
  resolutionOf,
  withBaselineProbe,
  withoutOverride,
} from "./override-resolution.ts";

/**
 * Workspace file whose overrides section holds a version override and a removal, for reading key
 * positions.
 * @hime5 msch.test.override-resolution.manifest
 */
const MANIFEST = `packages:
  - apps/*
overrides:
  sharp@<0.35.5: ^0.35.5
  "steiger>@feature-sliced/steiger-plugin": "-"
catalog:
  zod: 4.6.7
`;

/**
 * Overrides of the fixture workspace as pnpm reads them.
 * @hime5 msch.test.override-resolution.overrides
 */
const OVERRIDES = {
  "sharp@<0.35.5": "^0.35.5",
  "steiger>@feature-sliced/steiger-plugin": "-",
};

/** Builds lockfile lines with a given sharp version and another snapshot. */
const lockfileWith = (sharp: string, snapshot: string): readonly string[] => [
  `@img/sharp-linux-x64@${sharp}`,
  snapshot,
];

/** Builds a pnpm peer dependency issue log line with the given parents. */
const peerLog = (parents: string): string =>
  `{"name":"pnpm:peer-dependency-issues","issuesByProjects":{"apps/web":{"bad":{"typescript":[{"parents":[${parents}],"wantedRange":"^5","foundVersion":"7.1.0"}]},"missing":{},"conflicts":[]}}}`;

/**
 * Manifest of a package that appears as a parent in peer issue logs.
 * @hime5 msch.test.override-resolution.elysia
 */
const ELYSIA = '{"name":"elysia","version":"1.0.0"}';

/**
 * Manifest of a second package that appears as a parent in peer issue logs.
 * @hime5 msch.test.override-resolution.eden
 */
const EDEN = '{"name":"eden","version":"1.0.0"}';

/**
 * Audit report with one sharp advisory, which an override can keep away.
 * @hime5 msch.test.override-resolution.audit
 */
const AUDIT =
  '{"advisories":{"1":{"module_name":"sharp","github_advisory_id":"GHSA-rgj7-g3m4-5g8c"}}}';

/**
 * Resolution findings with no peer issues and no advisories.
 * @hime5 msch.test.override-resolution.no-findings
 */
const NO_FINDINGS = { peerIssues: [], advisories: [] };

it("reads the override keys and edits only the named one", () => {
  expect(overrideKeysOf(MANIFEST)(OVERRIDES)).toStrictEqual([
    { key: "sharp@<0.35.5", line: 4, column: 3 },
    { key: "steiger>@feature-sliced/steiger-plugin", line: 5, column: 3 },
  ]);
  expect(withoutOverride("sharp@<0.35.5")(OVERRIDES)).toStrictEqual({
    "steiger>@feature-sliced/steiger-plugin": "-",
  });
  expect(Rec.keys(withBaselineProbe(OVERRIDES))).toContain("msch-baseline-probe");
});

it("calls an override unused when nothing resolves differently without it", () => {
  const lockfile = lockfileWith("0.35.5", "zod@4.6.7");
  const baseline = resolutionOf(NO_FINDINGS)(lockfile);
  const report = judge(baseline)("zod@<4.6.6", resolutionOf(NO_FINDINGS)(lockfile));

  expect(report.verdict).toBe("unused");
});

it("keeps an override whose removal brings back an advisory", () => {
  const baseline = resolutionOf(NO_FINDINGS)(lockfileWith("0.35.5", "zod@4.6.7"));
  const candidate = resolutionOf({ peerIssues: [], advisories: advisoriesIn(AUDIT) })(
    lockfileWith("0.35.2", "zod@4.6.7"),
  );
  const report = judge(baseline)("sharp@<0.35.5", candidate);

  expect(report).toStrictEqual({
    key: "sharp@<0.35.5",
    verdict: "keep",
    changes: [{ name: "@img/sharp-linux-x64", before: ["0.35.5"], after: ["0.35.2"] }],
    peerContextsChanged: true,
    peerIssues: [],
    advisories: ["sharp GHSA-rgj7-g3m4-5g8c"],
  });
});

it("keeps an override whose removal installs more versions of a package", () => {
  const baseline = resolutionOf(NO_FINDINGS)(lockfileWith("0.35.5", "zod@4.6.7"));
  const candidate = resolutionOf(NO_FINDINGS)([
    ...lockfileWith("0.35.5", "zod@4.6.7"),
    "zod@3.25.0",
  ]);
  const report = judge(baseline)("zod@<4", candidate);

  expect([report.verdict, report.changes]).toStrictEqual([
    "keep",
    [{ name: "zod", before: ["4.6.7"], after: ["3.25.0", "4.6.7"] }],
  ]);
});

it("leaves a change in peer contexts alone to verify", () => {
  const baseline = resolutionOf(NO_FINDINGS)(lockfileWith("0.35.5", "zod@4.6.7"));
  const candidate = resolutionOf(NO_FINDINGS)(
    lockfileWith("0.35.5", "zod@4.6.7(typescript@7.1.0)"),
  );
  const report = judge(baseline)("vite@*", candidate);

  expect([report.verdict, report.changes, report.peerContextsChanged]).toStrictEqual([
    "verify",
    [],
    true,
  ]);
});

it("names a peer issue by the package that asks for the peer, not the path to it", () => {
  const viaApp = peerIssuesIn(`${peerLog(`${EDEN},${ELYSIA}`)}\nnot json\n`);
  const direct = peerIssuesIn(peerLog(ELYSIA));

  expect(viaApp).toStrictEqual(direct);
  expect(direct).toStrictEqual(["apps/web: unmet peer typescript@^5 of elysia@1.0.0, found 7.1.0"]);
});

it("finds nothing in output that is not an audit report", () => {
  expect(advisoriesIn("Done in 1s")).toStrictEqual([]);
});
