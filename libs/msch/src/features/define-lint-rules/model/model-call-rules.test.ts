import { MODEL_CALL_RULES } from "./model-call-rules.ts";
import { testNamedRule } from "./selector-rule.test.support.ts";

/**
 * Workers AI call made through the shared runner with the options it supplies, which every model
 * call rule accepts.
 * @hime5 msch.test.model-call-rules.runner-call
 */
const RUNNER_CALL = "runWorkersAi({ call: (options) => env.AI.run(MODEL, input, options) });\n";

/**
 * Direct REST request to Workers AI carrying both gateway headers, which the request rules accept.
 * @hime5 msch.test.model-call-rules.gateway-headers
 */
const GATEWAY_HEADERS =
  'fetch(`BASE/accounts/account/ai/run/MODEL`, { headers: { "cf-aig-gateway-id": gateway, "cf-aig-metadata": metadata } });\n';

/**
 * AI Gateway declaration with logs, a spend limit and a cache TTL, which every gateway setting rule
 * accepts.
 * @hime5 msch.test.model-call-rules.full-gateway
 */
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
  ],
  flaggedOnce: [
    "client.post(`/accounts/account/ai/run/MODEL`, { body });\n",
    'fetch("BASE/ai/run/MODEL", { headers: { authorization: "Bearer x" } });\n',
    'client.post("/ai/run/@cf/baai/bge-m3", { headers: { "cf-aig-metadata": "{}" } });\n',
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
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "ai-gateway-spend-limit",
  valid: [FULL_GATEWAY],
  flaggedOnce: [
    'AI.Gateway("gateway", { collectLogs: true, cacheTtl: 3600 });\n',
    'AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: false }, cacheTtl: 3600 });\n',
  ],
});

testNamedRule({
  rules: MODEL_CALL_RULES,
  name: "ai-gateway-cache",
  valid: [FULL_GATEWAY],
  flaggedOnce: ['AI.Gateway("gateway", { collectLogs: true, spendLimits: { enabled: true } });\n'],
});
