import { Record as Rec, pipe } from "effect";

import { anyOwner, oracles, publishedLibrary, usageReport } from "./chosen/index.ts";
import {
  clientServerSplit,
  decisionRules,
  honestTests,
  noComments,
  onePlace,
  plainTypescript,
  shortCode,
  thinEntries,
  typescript7,
} from "./code/index.ts";
import {
  actionScripts,
  checkedDocuments,
  conventionalCommits,
  entryPoints,
  japaneseProse,
  noSecrets,
  packageTypes,
  safeWorkflows,
  uncheckedFiles,
  verifyBeforePush,
} from "./repository/index.ts";
import {
  alchemy,
  baselineWeb,
  drizzle,
  effect,
  effectTracing,
  effectUi,
  noPython,
  podman,
  requiredStack,
  vitePlus,
} from "./stack/index.ts";

/** @hime5 msch.presets.catalog.everywhere */
const EVERYWHERE = {
  "action-scripts": actionScripts,
  alchemy,
  "baseline-web": baselineWeb,
  "checked-documents": checkedDocuments,
  "client-server-split": clientServerSplit,
  "conventional-commits": conventionalCommits,
  "decision-rules": decisionRules,
  drizzle,
  effect,
  "effect-tracing": effectTracing,
  "effect-ui": effectUi,
  "entry-points": entryPoints,
  "honest-tests": honestTests,
  "japanese-prose": japaneseProse,
  "no-comments": noComments,
  "no-python": noPython,
  "no-secrets": noSecrets,
  "one-place": onePlace,
  "package-types": packageTypes,
  "plain-typescript": plainTypescript,
  podman,
  "required-stack": requiredStack,
  "safe-workflows": safeWorkflows,
  "short-code": shortCode,
  "thin-entries": thinEntries,
  "typescript-7": typescript7,
  "unchecked-files": uncheckedFiles,
  "verify-before-push": verifyBeforePush,
  "vite-plus": vitePlus,
} as const;

/** @hime5 msch.presets.catalog.chosen */
const CHOSEN = {
  "any-owner": anyOwner,
  oracles,
  "published-library": publishedLibrary,
  "usage-report": usageReport,
} as const;

/** @hime5 msch.presets.catalog */
export const CATALOG = { ...EVERYWHERE, ...CHOSEN };

/** @hime5 msch.presets.catalog.switched-on */
export const SWITCHED_ON = {
  ...pipe(
    EVERYWHERE,
    Rec.map(() => true as const),
  ),
  "better-auth": true,
  "effect-csv": true,
  "effect-tar": true,
  "named-exports": true,
  "nothing-unused": true,
  openfeature: true,
  "simple-code": true,
  stripe: true,
  vitest: true,
  "vp-fmt": true,
  "vp-lint": true,
  "vp-run": true,
  "vpa-git-hooks": true,
  "vpa-skills": true,
} as const;
