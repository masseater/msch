import { RESOURCE_RULES } from "./resource-rules.ts";
import { testNamedRule } from "./selector-rule.test.support.ts";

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
