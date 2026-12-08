import type { Restriction } from "./selector-rule.ts";

/**
 * Selector for a logpush property that is not set to false on a Worker declaration.
 * @hime5 msch.resource-rules.logpush-selector
 */
const LOGPUSH = 'Property[key.name="logpush"]:not([value.value=false])';

/**
 * Selector for a limits property that sets cpuMs, capping the CPU time a Worker may bill.
 * @hime5 msch.resource-rules.cpu-limit-selector
 */
const CPU_LIMIT = 'Property[key.name="limits"]:has(Property[key.name="cpuMs"])';

/**
 * Selector rules for Alchemy stacks: Workers ship logs and cap CPU, D1 and R2 are protected from
 * removal, and stacks are named and checked by the app prefix.
 * @hime5 msch.resource-rules.rules
 */
export const RESOURCE_RULES: Readonly<Record<string, Restriction>> = {
  "worker-logpush": {
    message:
      "Worker には logpush: true を付ける。付けないと、その Worker のログが Logpush に流れない",
    selectors: [
      `CallExpression[callee.object.name="Workers"][callee.property.name="Worker"] > ObjectExpression.arguments:not(:has(${LOGPUSH}))`,
      `CallExpression[callee.object.name="Website"] > ObjectExpression.arguments:not(:has(${LOGPUSH}))`,
    ],
  },
  "worker-cpu-limit": {
    message:
      "コードを動かす Worker には limits.cpuMs を付け、本番の CPU 時間の最大値をわずかに上回る値にする。付けないと、1 回の暴走が上限の CPU 時間まで請求される",
    selectors: [
      `CallExpression[callee.object.name=/^(Workers|Website)$/] > ObjectExpression.arguments:has(Property[key.name="main"]):not(:has(${CPU_LIMIT}))`,
      `CallExpression[callee.object.name="Website"]:not([callee.property.name="StaticSite"]) > ObjectExpression.arguments:not(:has(${CPU_LIMIT}))`,
    ],
  },
  "protected-storage": {
    message:
      "D1 と R2 は作り直すと中身が消えるので、alchemy の RemovalPolicy.protect() を .pipe で付けて置き換えと削除を止める",
    selectors: [
      'CallExpression[callee.object.name=/^(D1|R2)$/][callee.property.name=/^(Database|Bucket)$/]:not(CallExpression[callee.property.name="pipe"][arguments.0.callee.object.name="RemovalPolicy"] > MemberExpression.callee > CallExpression.object)',
    ],
  },
  "stack-named-by-app": {
    message: "スタック名には app-name.ts の APP_NAME か、PREFIX で始まるテンプレートリテラルを渡す",
    selectors: [
      'CallExpression[callee.name="Stack"]:not([arguments.0.name="APP_NAME"]):not([arguments.0.type="TemplateLiteral"][arguments.0.quasis.0.value.raw=""][arguments.0.expressions.0.name="PREFIX"])',
    ],
  },
  "stack-checks-app-prefix": {
    message:
      "スタックの最後で app-name.ts の requireAppPrefix を yield* して、リソース名の prefix を検査する",
    selectors: [
      'Program:not(:has(YieldExpression[delegate=true] > Identifier.argument[name="requireAppPrefix"]))',
      'CallExpression[callee.name="Stack"] > .arguments:nth-child(3):not(:has(FunctionExpression > BlockStatement > ExpressionStatement:nth-last-child(2) > YieldExpression[delegate=true] > Identifier.argument[name="requireAppPrefix"]))',
    ],
  },
};
