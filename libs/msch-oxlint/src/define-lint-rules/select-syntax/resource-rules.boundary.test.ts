import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { RESOURCE_RULES } from "./resource-rules.ts";
import { selectorRule } from "./selector-rule.ts";
import type { ImportedRestriction } from "./selector-rule.ts";

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.resource-rules.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.resource-rules.once */
const ONCE = 1;

/** @hime5 msch.test.resource-rules.twice */
const TWICE = 2;

/** @hime5 msch.test.resource-rules.flagged */
interface Flagged {
  readonly code: string;
  readonly output?: string;
  readonly errors: { readonly message: string }[];
}

/** @hime5 msch.test.resource-rules.named-rule-cases */
interface NamedRuleCases {
  readonly rules: Readonly<Record<string, ImportedRestriction>>;
  readonly name: string;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

/** @hime5 msch.test.resource-rules.fixed */
const FIXED: Readonly<Record<string, { readonly output: string }>> = {
  'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nWorkers.Worker("api", { main, limits: { cpuMs: 50 } });\n':
    {
      output:
        'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nWorkers.Worker("api", { logpush: true, main, limits: { cpuMs: 50 } });\n',
    },
  'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nWorkers.Worker("api", { main, logpush: false });\n':
    {
      output:
        'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nWorkers.Worker("api", { main, logpush: true });\n',
    },
  'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nWebsite.StaticSite("site", { assets });\n':
    {
      output:
        'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nWebsite.StaticSite("site", { logpush: true, assets });\n',
    },
  'import { Workers as Edge } from "@alchemy.run/cloudflare";\nEdge.Worker("api", { main, limits: { cpuMs: 50 } });\n':
    {
      output:
        'import { Workers as Edge } from "@alchemy.run/cloudflare";\nEdge.Worker("api", { logpush: true, main, limits: { cpuMs: 50 } });\n',
    },
  'import * as Cloudflare from "@alchemy.run/cloudflare";\nCloudflare.Workers.Worker("api", { main, limits: { cpuMs: 50 } });\n':
    {
      output:
        'import * as Cloudflare from "@alchemy.run/cloudflare";\nCloudflare.Workers.Worker("api", { logpush: true, main, limits: { cpuMs: 50 } });\n',
    },
  'import * as Cloudflare from "@alchemy.run/cloudflare";\nCloudflare.Website.StaticSite("site", { assets });\n':
    {
      output:
        'import * as Cloudflare from "@alchemy.run/cloudflare";\nCloudflare.Website.StaticSite("site", { logpush: true, assets });\n',
    },
  'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nimport { RemovalPolicy, Stack } from "alchemy";\nD1.Database("db", {});\n':
    {
      output:
        'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nimport { RemovalPolicy, Stack } from "alchemy";\nD1.Database("db", {}).pipe(RemovalPolicy.protect());\n',
    },
  'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nimport { RemovalPolicy, Stack } from "alchemy";\nR2.Bucket("files").pipe(RemovalPolicy.destroy);\n':
    {
      output:
        'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\nimport { RemovalPolicy, Stack } from "alchemy";\nR2.Bucket("files").pipe(RemovalPolicy.protect()).pipe(RemovalPolicy.destroy);\n',
    },
};

const expecting =
  (message: string, times: number) =>
  (code: string): Flagged => ({
    code,
    ...FIXED[code],
    errors: Arr.replicate({ message }, times),
  });

const testNamedRule = (cases: NamedRuleCases): void => {
  const restriction = pipe(
    Rec.get(cases.rules, cases.name),
    Option.getOrThrowWith(() => new Error(`rule ${cases.name} is missing`)),
  );
  const { message } = restriction;
  const once = pipe(cases.flaggedOnce, Arr.map(expecting(message, ONCE)));
  const twice = pipe(cases.flaggedTwice ?? [], Arr.map(expecting(message, TWICE)));
  tester.run(cases.name, selectorRule(restriction), {
    valid: [...cases.valid],
    invalid: [...once, ...twice],
  });
};

/** @hime5 msch.test.resource-rules.cloudflare-import */
const CLOUDFLARE = 'import { Workers, Website, D1, R2 } from "@alchemy.run/cloudflare";\n';

/** @hime5 msch.test.resource-rules.alchemy-import */
const ALCHEMY = 'import { RemovalPolicy, Stack } from "alchemy";\n';

/** @hime5 msch.test.resource-rules.aliased-cloudflare-import */
const ALIASED_CLOUDFLARE = 'import { Workers as Edge } from "@alchemy.run/cloudflare";\n';

/** @hime5 msch.test.resource-rules.namespace-cloudflare-import */
const NAMESPACE_CLOUDFLARE = 'import * as Cloudflare from "@alchemy.run/cloudflare";\n';

/** @hime5 msch.test.resource-rules.namespace-alchemy-import */
const NAMESPACE_ALCHEMY = 'import * as Alchemy from "alchemy";\n';

/** @hime5 msch.test.resource-rules.aliased-alchemy-import */
const ALIASED_ALCHEMY = 'import { Stack as defineStack } from "alchemy";\n';

/** @hime5 msch.test.resource-rules.ui-import */
const UI_STACK = 'import { Stack } from "@example-org/ui";\n';

testNamedRule({
  rules: RESOURCE_RULES,
  name: "worker-logpush",
  valid: [
    `${CLOUDFLARE}Workers.Worker("api", { main, logpush: true, limits: { cpuMs: 50 } });\n`,
    `${CLOUDFLARE}Website.StaticSite("site", { assets, logpush: true });\n`,
    `${CLOUDFLARE}Queues.Queue("jobs", { name });\n`,
    'Workers.Worker("api", { main });\n',
    `${UI_STACK}Workers.Worker("api", { main });\n`,
    `${ALIASED_CLOUDFLARE}Workers.Worker("api", { main });\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.Workers.Worker("api", { main, logpush: true, limits: { cpuMs: 50 } });\n`,
  ],
  flaggedOnce: [
    `${CLOUDFLARE}Workers.Worker("api", { main, limits: { cpuMs: 50 } });\n`,
    `${CLOUDFLARE}Workers.Worker("api", { main, logpush: false });\n`,
    `${CLOUDFLARE}Website.StaticSite("site", { assets });\n`,
    `${ALIASED_CLOUDFLARE}Edge.Worker("api", { main, limits: { cpuMs: 50 } });\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.Workers.Worker("api", { main, limits: { cpuMs: 50 } });\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.Website.StaticSite("site", { assets });\n`,
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "worker-cpu-limit",
  valid: [
    `${CLOUDFLARE}Workers.Worker("api", { main, limits: { cpuMs: 50 } });\n`,
    `${CLOUDFLARE}Workers.Worker("proxy", { name });\n`,
    `${CLOUDFLARE}Website.StaticSite("site", { assets });\n`,
    'Workers.Worker("api", { main });\n',
  ],
  flaggedOnce: [
    `${CLOUDFLARE}Workers.Worker("api", { main });\n`,
    `${CLOUDFLARE}Workers.Worker("api", { main, limits: { subrequests: 10 } });\n`,
    `${CLOUDFLARE}Website.Vite("web", { assets });\n`,
    `${ALIASED_CLOUDFLARE}Edge.Worker("api", { main });\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.Workers.Worker("api", { main });\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.Website.Vite("web", { assets });\n`,
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "protected-storage",
  valid: [
    `${CLOUDFLARE}${ALCHEMY}D1.Database("db", {}).pipe(RemovalPolicy.protect());\n`,
    `${CLOUDFLARE}${ALCHEMY}R2.Bucket("files").pipe(RemovalPolicy.protect());\n`,
    `${CLOUDFLARE}KV.Namespace("cache", {});\n`,
    'D1.Database("db", {});\n',
    `${NAMESPACE_CLOUDFLARE}${NAMESPACE_ALCHEMY}Cloudflare.D1.Database("db", {}).pipe(Alchemy.RemovalPolicy.protect());\n`,
  ],
  flaggedOnce: [
    `${CLOUDFLARE}${ALCHEMY}D1.Database("db", {});\n`,
    `${CLOUDFLARE}${ALCHEMY}R2.Bucket("files").pipe(RemovalPolicy.destroy);\n`,
    `${CLOUDFLARE}R2.Bucket("files").pipe(retry());\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.R2.Bucket("files");\n`,
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "japan-storage",
  valid: [
    `${CLOUDFLARE}D1.Database("db", { primaryLocationHint: "apac" });\n`,
    `${CLOUDFLARE}D1.Database("db", { primaryLocationHint: japanDatabaseHint() });\n`,
    `${CLOUDFLARE}R2.Bucket("files", { name: "files", locationHint: "apac" }).pipe(retry());\n`,
    `${CLOUDFLARE}R2.Bucket("files", props);\n`,
    `${CLOUDFLARE}R2.Bucket("files", { ...props, name: "files" });\n`,
    `${CLOUDFLARE}KV.Namespace("cache", {});\n`,
    'D1.Database("db", {});\n',
    `${NAMESPACE_CLOUDFLARE}Cloudflare.R2.Bucket("files", { locationHint: "apac" });\n`,
  ],
  flaggedOnce: [
    `${CLOUDFLARE}D1.Database("db");\n`,
    `${CLOUDFLARE}D1.Database("db", { primaryLocationHint: "wnam" });\n`,
    `${CLOUDFLARE}D1.Database("db", { locationHint: "apac" });\n`,
    `${CLOUDFLARE}R2.Bucket("files", { name: "files" }).pipe(retry());\n`,
    `${CLOUDFLARE}R2.Bucket("files", { rules: [{ locationHint: "apac" }] });\n`,
    `${NAMESPACE_CLOUDFLARE}Cloudflare.D1.Database("db", {});\n`,
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "stack-named-by-app",
  valid: [
    `${ALCHEMY}Stack(APP_NAME, { providers }, function* () {});\n`,
    `${ALCHEMY}Stack(\`\${PREFIX}gateway\`, { providers }, function* () {});\n`,
    `${UI_STACK}Stack("web", { gap: 2 });\n`,
    'Stack("web", { providers }, function* () {});\n',
    `${NAMESPACE_ALCHEMY}Alchemy.Stack(APP_NAME, { providers }, function* () {});\n`,
  ],
  flaggedOnce: [
    `${ALCHEMY}Stack("web", { providers }, function* () {});\n`,
    `${ALCHEMY}Stack(name, { providers }, function* () {});\n`,
    `${ALCHEMY}Stack(\`\${OTHER}gateway\`, { providers }, function* () {});\n`,
    `${ALIASED_ALCHEMY}defineStack("web", { providers }, function* () {});\n`,
    `${NAMESPACE_ALCHEMY}Alchemy.Stack("web", { providers }, function* () {});\n`,
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "stack-checks-app-prefix",
  valid: [
    `${ALCHEMY}Stack(APP_NAME, { providers }, function* () {\n  const web = yield* website;\n  yield* requireAppPrefix;\n  return { url: web.url };\n});\n`,
    `${UI_STACK}Stack("web", { gap: 2 });\n`,
    "const value = 1;\n",
    `${ALIASED_ALCHEMY}defineStack(APP_NAME, { providers }, function* () {\n  const web = yield* website;\n  yield* requireAppPrefix;\n  return { url: web.url };\n});\n`,
    `${NAMESPACE_ALCHEMY}Alchemy.Stack(APP_NAME, { providers }, function* () {\n  const web = yield* website;\n  yield* requireAppPrefix;\n  return { url: web.url };\n});\n`,
  ],
  flaggedOnce: [
    `${ALCHEMY}Stack(APP_NAME, { providers }, function* () {\n  yield* requireAppPrefix;\n  const web = yield* website;\n  return { url: web.url };\n});\n`,
  ],
  flaggedTwice: [
    `${ALCHEMY}Stack(APP_NAME, { providers }, function* () {\n  return { url: '' };\n});\n`,
    `${ALIASED_ALCHEMY}defineStack(APP_NAME, { providers }, function* () {\n  return {};\n});\n`,
    `${NAMESPACE_ALCHEMY}Alchemy.Stack(APP_NAME, { providers }, function* () {\n  return {};\n});\n`,
  ],
});
