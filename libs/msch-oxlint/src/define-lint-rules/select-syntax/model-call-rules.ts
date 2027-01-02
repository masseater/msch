import { String as Str, pipe } from "effect";

import { settingTrue } from "#/define-lint-rules/autofix.ts";

import type { Restriction } from "./selector-rule.ts";

/** @hime5 msch.model-call-rules.ungated-message */
const UNGATED =
  "モデルの呼び出しは AI Gateway を通す。通らない呼び出しには日ごとの費用の上限が掛からず、無料枠を超えた分がそのまま請求される";

/** @hime5 msch.model-call-rules.binding */
const BINDING = "AI";

/** @hime5 msch.model-call-rules.runner */
const RUNNER = "runWorkersAi";

/** @hime5 msch.model-call-rules.gateway-header */
const GATEWAY_HEADER = "cf-aig-gateway-id";

/** @hime5 msch.model-call-rules.request-path */
const REQUEST_PATH = "ai/run";

/** @hime5 msch.model-call-rules.on-binding-selector */
const ON_BINDING = `:matches([callee.object.name="${BINDING}"], [callee.object.property.name="${BINDING}"])`;

/** @hime5 msch.model-call-rules.model-run-selector */
const MODEL_RUN = `CallExpression[callee.property.name="run"]${ON_BINDING}`;

/** @hime5 msch.model-call-rules.request-pattern */
const REQUEST_PATTERN = `/${pipe(REQUEST_PATH, Str.replaceAll("/", String.raw`\u002F`))}/`;

/** @hime5 msch.model-call-rules.ai-run-url-selector */
const AI_RUN_URL = `:matches(Literal[value=${REQUEST_PATTERN}], TemplateLiteral:has(TemplateElement[value.raw=${REQUEST_PATTERN}]))`;

/** @hime5 msch.model-call-rules.ai-run-request-selector */
const AI_RUN_REQUEST = `CallExpression:has(> ${AI_RUN_URL})`;

/** @hime5 msch.model-call-rules.gateway-selector */
const GATEWAY = `CallExpression[callee.property.name="Gateway"]${ON_BINDING}`;

/** @hime5 msch.model-call-rules.openrouter */
const OPENROUTER = "openrouter";

/** @hime5 msch.model-call-rules.openrouter-module-pattern */
const OPENROUTER_MODULE = String.raw`/^@openrouter\u002F|\u002Fai-openrouter(\u002F|$)/`;

/** @hime5 msch.model-call-rules.openrouter-endpoint-pattern */
const OPENROUTER_ENDPOINT = String.raw`/^https:\u002F\u002Fopenrouter\.ai\u002Fapi(\u002F|$)/`;

/** @hime5 msch.model-call-rules.rules */
export const MODEL_CALL_RULES: Readonly<Record<string, Restriction>> = {
  "attributed-model-call": {
    message:
      "モデルの呼び出しは AI Gateway を通し、呼び出し元を metadata に載せる。載せないと、費用やエラーを後から呼び出し元で引けない",
    mentions: [BINDING, RUNNER, GATEWAY_HEADER],
    selectors: [
      `${MODEL_RUN}[arguments.length<3]`,
      `CallExpression[callee.name="${RUNNER}"] > ObjectExpression > Property[key.name="call"] > ArrowFunctionExpression[params.length=0]`,
      'CallExpression[callee.name="createAI"] > ObjectExpression.arguments:not(:has(Property[key.name="metadata"]))',
      `ObjectExpression:has(Property[key.value="${GATEWAY_HEADER}"]):not(:has(Property[key.value="cf-aig-metadata"]))`,
    ],
  },
  "gated-model-call": {
    message: `${UNGATED}。AI.run の第 3 引数には、runWorkersAi の call が受け取る options をそのまま渡す`,
    mentions: [BINDING],
    selectors: [`${MODEL_RUN} > .arguments:nth-child(3):not(Identifier[name="options"])`],
  },
  "gated-model-request": {
    message: `${UNGATED}。REST の /ai/run を呼ぶときは、headers に cf-aig-gateway-id を付ける`,
    mentions: [REQUEST_PATH],
    selectors: [
      `${AI_RUN_REQUEST} > ObjectExpression.arguments:not(:has(Property[key.name="headers"]))`,
      `${AI_RUN_REQUEST} > ObjectExpression.arguments > Property[key.name="headers"] > ObjectExpression:not(:has(Property[key.value="${GATEWAY_HEADER}"]))`,
    ],
  },
  "no-direct-openrouter": {
    message: `${UNGATED}。OpenRouter の SDK とエンドポイントは直接使わない`,
    mentions: [OPENROUTER],
    selectors: [
      `:matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)[source.value=${OPENROUTER_MODULE}]`,
      `Literal[value=${OPENROUTER_ENDPOINT}]`,
      `TemplateLiteral[quasis.0.value.raw=${OPENROUTER_ENDPOINT}]`,
    ],
  },
  "workers-ai-through-runner": {
    message:
      "Workers AI は @r_masseater/workers-otel/workers-tracing/workers-ai の runWorkersAi の中で呼ぶ。外で呼ぶと、容量不足のエラーが再試行されず、途中で切れた答えもログに残らない",
    mentions: [BINDING],
    selectors: [`${MODEL_RUN}:not(CallExpression[callee.name="${RUNNER}"] *)`],
  },
  "ai-gateway-logs": {
    repair: settingTrue("collectLogs"),
    message:
      "AI Gateway には collectLogs: true を付ける。付けないと、モデルの呼び出しが後から引けない",
    mentions: [BINDING],
    selectors: [
      `${GATEWAY} > ObjectExpression.arguments:not(:has(Property[key.name="collectLogs"][value.value=true]))`,
    ],
  },
  "ai-gateway-spend-limit": {
    message:
      "AI Gateway には spendLimits を enabled: true で付け、日ごとの費用の上限を掛ける。付けないと、従量課金のモデルの呼び出しが上限なく請求される",
    mentions: [BINDING],
    selectors: [
      `${GATEWAY} > ObjectExpression.arguments:not(:has(Property[key.name="spendLimits"] > ObjectExpression > Property[key.name="enabled"][value.value=true]))`,
    ],
  },
  "ai-gateway-cache": {
    message:
      "AI Gateway には cacheTtl を付け、同じ問いの答えをキャッシュする。付けないと、同じ問いにも毎回課金される",
    mentions: [BINDING],
    selectors: [`${GATEWAY} > ObjectExpression.arguments:not(:has(Property[key.name="cacheTtl"]))`],
  },
};
