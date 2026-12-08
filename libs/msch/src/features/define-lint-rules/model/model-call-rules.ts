import type { Restriction } from "./selector-rule.ts";

/**
 * Shared reason, in Japanese, why a model call must pass through AI Gateway: otherwise no daily
 * spend limit applies.
 * @hime5 msch.model-call-rules.ungated-message
 */
const UNGATED =
  "モデルの呼び出しは AI Gateway を通す。通らない呼び出しには日ごとの費用の上限が掛からず、無料枠を超えた分がそのまま請求される";

/**
 * Selector for a call to AI.run, directly or on an env binding, that every model-call rule starts
 * from.
 * @hime5 msch.model-call-rules.model-run-selector
 */
const MODEL_RUN =
  'CallExpression[callee.property.name="run"]:matches([callee.object.name="AI"], [callee.object.property.name="AI"])';

/**
 * Selector for a string or template literal holding the Workers AI REST path /ai/run.
 * @hime5 msch.model-call-rules.ai-run-url-selector
 */
const AI_RUN_URL =
  ":matches(Literal[value=/ai.run/], TemplateLiteral:has(TemplateElement[value.raw=/ai.run/]))";

/**
 * Selector for a fetch-like call whose argument is the Workers AI REST URL, so its headers can be
 * checked for a gateway id.
 * @hime5 msch.model-call-rules.ai-run-request-selector
 */
const AI_RUN_REQUEST = `CallExpression:has(> ${AI_RUN_URL})`;

/**
 * Selector for an AI.Gateway resource declaration in an Alchemy stack, whose options the gateway
 * rules inspect.
 * @hime5 msch.model-call-rules.gateway-selector
 */
const GATEWAY = 'CallExpression[callee.object.name="AI"][callee.property.name="Gateway"]';

/**
 * Selector rules that make every Workers AI call go through a logged, cached and spend-limited AI
 * Gateway and carry its caller in metadata.
 * @hime5 msch.model-call-rules.rules
 */
export const MODEL_CALL_RULES: Readonly<Record<string, Restriction>> = {
  "attributed-model-call": {
    message:
      "モデルの呼び出しは AI Gateway を通し、呼び出し元を metadata に載せる。載せないと、費用やエラーを後から呼び出し元で引けない",
    selectors: [
      `${MODEL_RUN}[arguments.length<3]`,
      'CallExpression[callee.name="runWorkersAi"] > ObjectExpression > Property[key.name="call"] > ArrowFunctionExpression[params.length=0]',
      'CallExpression[callee.name="createAI"] > ObjectExpression.arguments:not(:has(Property[key.name="metadata"]))',
      'ObjectExpression:has(Property[key.value="cf-aig-gateway-id"]):not(:has(Property[key.value="cf-aig-metadata"]))',
    ],
  },
  "gated-model-call": {
    message: `${UNGATED}。AI.run の第 3 引数には、runWorkersAi の call が受け取る options をそのまま渡す`,
    selectors: [`${MODEL_RUN} > .arguments:nth-child(3):not(Identifier[name="options"])`],
  },
  "gated-model-request": {
    message: `${UNGATED}。REST の /ai/run を呼ぶときは、headers に cf-aig-gateway-id を付ける`,
    selectors: [
      `${AI_RUN_REQUEST} > ObjectExpression.arguments:not(:has(Property[key.name="headers"]))`,
      `${AI_RUN_REQUEST} > ObjectExpression.arguments > Property[key.name="headers"] > ObjectExpression:not(:has(Property[key.value="cf-aig-gateway-id"]))`,
    ],
  },
  "workers-ai-through-runner": {
    message:
      "Workers AI は @r_masseater/workers-otel/workers-tracing/workers-ai の runWorkersAi の中で呼ぶ。外で呼ぶと、容量不足のエラーが再試行されず、途中で切れた答えもログに残らない",
    selectors: [`${MODEL_RUN}:not(CallExpression[callee.name="runWorkersAi"] *)`],
  },
  "ai-gateway-logs": {
    message:
      "AI Gateway には collectLogs: true を付ける。付けないと、モデルの呼び出しが後から引けない",
    selectors: [
      `${GATEWAY} > ObjectExpression.arguments:not(:has(Property[key.name="collectLogs"][value.value=true]))`,
    ],
  },
  "ai-gateway-spend-limit": {
    message:
      "AI Gateway には spendLimits を enabled: true で付け、日ごとの費用の上限を掛ける。付けないと、従量課金のモデルの呼び出しが上限なく請求される",
    selectors: [
      `${GATEWAY} > ObjectExpression.arguments:not(:has(Property[key.name="spendLimits"] > ObjectExpression > Property[key.name="enabled"][value.value=true]))`,
    ],
  },
  "ai-gateway-cache": {
    message:
      "AI Gateway には cacheTtl を付け、同じ問いの答えをキャッシュする。付けないと、同じ問いにも毎回課金される",
    selectors: [`${GATEWAY} > ObjectExpression.arguments:not(:has(Property[key.name="cacheTtl"]))`],
  },
};
