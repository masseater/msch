import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { MODEL_CALL_RULES } from "./model-call-rules.ts";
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

/** @hime5 msch.test.model-call-rules.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.model-call-rules.once */
const ONCE = 1;

/** @hime5 msch.test.model-call-rules.twice */
const TWICE = 2;

/** @hime5 msch.test.model-call-rules.flagged */
interface Flagged {
  readonly code: string;
  readonly output?: string;
  readonly errors: { readonly message: string }[];
}

/** @hime5 msch.test.model-call-rules.named-rule-cases */
interface NamedRuleCases {
  readonly rules: Readonly<Record<string, Restriction>>;
  readonly name: string;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

/** @hime5 msch.test.model-call-rules.fixed */
const FIXED: Readonly<Record<string, { readonly output: string }>> = {
  'AI.Gateway("gateway", { spendLimits: { enabled: true }, cacheTtl: 3600 });\n': {
    output:
      'AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: true }, cacheTtl: 3600 });\n',
  },
  'AI.Gateway("gateway", { collectLogs: false, spendLimits: { enabled: true }, cacheTtl: 3600 });\n':
    {
      output:
        'AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: true }, cacheTtl: 3600 });\n',
    },
  'Cloudflare.AI.Gateway("gateway", { cacheTtl: 3600 });\n': {
    output: 'Cloudflare.AI.Gateway("gateway", { collectLogs: true, cacheTtl: 3600 });\n',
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

/** @hime5 msch.test.model-call-rules.runner-call */
const RUNNER_CALL = "runWorkersAi({ call: (options) => env.AI.run(MODEL, input, options) });\n";

/** @hime5 msch.test.model-call-rules.gateway-headers */
const GATEWAY_HEADERS =
  'fetch(`BASE/accounts/account/ai/run/MODEL`, { headers: { "cf-aig-gateway-id": gateway, "cf-aig-metadata": metadata } });\n';

/** @hime5 msch.test.model-call-rules.full-gateway */
const FULL_GATEWAY =
  'AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: true }, cacheTtl: 3600 });\n';

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "attributed-model-call",
  valid: [
    RUNNER_CALL,
    GATEWAY_HEADERS,
    "createAI({ binding: env.AI, metadata });\n",
    "items.run(MODEL);\n",
  ],
  flaggedOnce: [
    "env.AI.run(MODEL, input);\n",
    "AI.run(MODEL, input);\n",
    "runWorkersAi({ call: () => env.AI.run(MODEL, input, options) });\n",
    "createAI({ binding: env.AI });\n",
    "createAI({ binding });\n",
    'const headers = { "cf-aig-gateway-id": gateway };\n',
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "gated-model-call",
  valid: [RUNNER_CALL, "env.AI.run(MODEL, input);\n", "items.run(MODEL, input, {});\n"],
  flaggedOnce: [
    "env.AI.run(MODEL, input, {});\n",
    "env.AI.run(MODEL, input, { ...options });\n",
    "AI.run(MODEL, input, { gateway: { id: GATEWAY, metadata: {} } });\n",
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "gated-model-request",
  valid: [
    GATEWAY_HEADERS,
    "client.post(`/accounts/account/ai/run/MODEL`, { body, headers });\n",
    'HttpRouter.add("POST", "/client/v4/accounts/:account/ai/run/*", handler);\n',
    'client.post("/accounts/account/kv/namespaces", { body });\n',
    'client.post("/accounts/account/ai-runs", { body });\n',
  ],
  flaggedOnce: [
    "client.post(`/accounts/account/ai/run/MODEL`, { body });\n",
    'fetch("BASE/ai/run/MODEL", { headers: { authorization: "Bearer x" } });\n',
    'client.post("/ai/run/@cf/baai/bge-m3", { headers: { "cf-aig-metadata": "{}" } });\n',
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "no-direct-openrouter",
  valid: [
    'import { createAI } from "@cloudflare/ai";\n',
    'import { judge } from "./judge/openrouter.ts";\n',
    'const docs = "https://openrouter.ai/docs/quickstart";\n',
    'const note = "see https://openrouter.ai/api/v1";\n',
    'const provider = "openrouter";\n',
  ],
  flaggedOnce: [
    'import { OpenRouter } from "@openrouter/sdk";\n',
    'import { OpenRouterClient } from "@effect/ai-openrouter";\n',
    'import { chat } from "@effect/ai-openrouter/chat";\n',
    'export { OpenRouter } from "@openrouter/sdk";\n',
    'export * from "@openrouter/sdk";\n',
    'const sdk = import("@openrouter/sdk");\n',
    'fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST" });\n',
    "fetch(`https://openrouter.ai/api/v1/models`);\n",
    'const BASE = "https://openrouter.ai/api";\n',
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "workers-ai-through-runner",
  valid: [RUNNER_CALL, "runWorkersAi({ call: (options) => AI.run(MODEL, input, options) });\n"],
  flaggedOnce: [
    "env.AI.run(MODEL, input, options);\n",
    "const answer = await AI.run(MODEL, input, options);\n",
    "retry({ call: (options) => env.AI.run(MODEL, input, options) });\n",
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "ai-gateway-logs",
  valid: [FULL_GATEWAY],
  flaggedOnce: [
    'AI.Gateway("gateway", { spendLimits: { enabled: true }, cacheTtl: 3600 });\n',
    'AI.Gateway("gateway", { collectLogs: false, spendLimits: { enabled: true }, cacheTtl: 3600 });\n',
    'Cloudflare.AI.Gateway("gateway", { cacheTtl: 3600 });\n',
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "ai-gateway-spend-limit",
  valid: [FULL_GATEWAY],
  flaggedOnce: [
    'AI.Gateway("gateway", { collectLogs: true, cacheTtl: 3600 });\n',
    'AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: false }, cacheTtl: 3600 });\n',
    'Cloudflare.AI.Gateway("gateway", { collectLogs: true, cacheTtl: 3600 });\n',
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "ai-gateway-cache",
  valid: [FULL_GATEWAY],
  flaggedOnce: [
    'AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: true } });\n',
    'Cloudflare.AI.Gateway("gateway", { collectLogs: true });\n',
  ],
});
