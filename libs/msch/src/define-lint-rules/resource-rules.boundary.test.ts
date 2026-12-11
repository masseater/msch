import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { RESOURCE_RULES } from "./resource-rules.ts";
import { selectorRule } from "./selector-rule.ts";
import type { Restriction } from "./selector-rule.ts";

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
  readonly errors: { readonly message: string }[];
}

/** @hime5 msch.test.resource-rules.named-rule-cases */
interface NamedRuleCases {
  readonly rules: Readonly<Record<string, Restriction>>;
  readonly name: string;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

const expecting =
  (message: string, times: number) =>
  (code: string): Flagged => ({
    code,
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

testNamedRule({
  rules: RESOURCE_RULES,
  name: "worker-logpush",
  valid: [
    'Workers.Worker("api", { main, logpush: true, limits: { cpuMs: 50 } });\n',
    'Website.StaticSite("site", { assets, logpush: true });\n',
    'Queues.Queue("jobs", { name });\n',
  ],
  flaggedOnce: [
    'Workers.Worker("api", { main, limits: { cpuMs: 50 } });\n',
    'Workers.Worker("api", { main, logpush: false });\n',
    'Website.StaticSite("site", { assets });\n',
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "worker-cpu-limit",
  valid: [
    'Workers.Worker("api", { main, limits: { cpuMs: 50 } });\n',
    'Workers.Worker("proxy", { name });\n',
    'Website.StaticSite("site", { assets });\n',
  ],
  flaggedOnce: [
    'Workers.Worker("api", { main });\n',
    'Workers.Worker("api", { main, limits: { subrequests: 10 } });\n',
    'Website.Vite("web", { assets });\n',
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "protected-storage",
  valid: [
    'D1.Database("db", {}).pipe(RemovalPolicy.protect());\n',
    'R2.Bucket("files").pipe(RemovalPolicy.protect());\n',
    'KV.Namespace("cache", {});\n',
  ],
  flaggedOnce: [
    'D1.Database("db", {});\n',
    'R2.Bucket("files").pipe(RemovalPolicy.destroy);\n',
    'R2.Bucket("files").pipe(retry());\n',
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "stack-named-by-app",
  valid: [
    "Stack(APP_NAME, { providers }, function* () {});\n",
    `Stack(\`\${PREFIX}gateway\`, { providers }, function* () {});\n`,
  ],
  flaggedOnce: [
    'Stack("web", { providers }, function* () {});\n',
    "Stack(name, { providers }, function* () {});\n",
    `Stack(\`\${OTHER}gateway\`, { providers }, function* () {});\n`,
  ],
});

testNamedRule({
  rules: RESOURCE_RULES,
  name: "stack-checks-app-prefix",
  valid: [
    "Stack(APP_NAME, { providers }, function* () {\n  const web = yield* website;\n  yield* requireAppPrefix;\n  return { url: web.url };\n});\n",
  ],
  flaggedOnce: [
    "Stack(APP_NAME, { providers }, function* () {\n  yield* requireAppPrefix;\n  const web = yield* website;\n  return { url: web.url };\n});\n",
  ],
  flaggedTwice: ["Stack(APP_NAME, { providers }, function* () {\n  return { url: '' };\n});\n"],
});
