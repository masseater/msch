import { Array as Arr, Option, pipe } from "effect";

import { settingTrue } from "#/define-lint-rules/autofix.ts";

import { bindingsOf, boundOf, matchingAt } from "./selector-rule.ts";
import type { Binding, Bound, ImportedRestriction } from "./selector-rule.ts";

/** @hime5 msch.resource-rules.logpush-selector */
const LOGPUSH = 'Property[key.name="logpush"]:not([value.value=false])';

/** @hime5 msch.resource-rules.cpu-limit-selector */
const CPU_LIMIT = 'Property[key.name="limits"]:has(Property[key.name="cpuMs"])';

/** @hime5 msch.resource-rules.japan-hint */
const JAPAN_HINT = "apac";

/** @hime5 msch.resource-rules.cloudflare-module */
const CLOUDFLARE = "@alchemy.run/cloudflare";

/** @hime5 msch.resource-rules.alchemy-module */
const ALCHEMY = "alchemy";

/** @hime5 msch.resource-rules.requires-prefix */
const REQUIRE_PREFIX =
  'YieldExpression[delegate=true] > Identifier.argument[name="requireAppPrefix"]';

const bindings =
  (bound: Bound) =>
  (...names: readonly string[]): readonly Binding[] =>
    pipe(
      names,
      Arr.flatMap((name) => bindingsOf(bound, name)),
    );

const calleeObjects = (found: readonly Binding[], suffix: string): readonly string[] =>
  pipe(
    found,
    Arr.map((binding) => `CallExpression${matchingAt(binding, "callee.object")}${suffix}`),
  );

const japanHint = (key: string): string =>
  `Property[key.name="${key}"]:not([value.type="Literal"][value.value!="${JAPAN_HINT}"])`;

const outsideJapan = (
  found: readonly Binding[],
  resource: string,
  key: string,
): readonly string[] =>
  pipe(
    calleeObjects(found, `[callee.property.name="${resource}"]`),
    Arr.flatMap((call) => [
      `${call}[arguments.length<2]`,
      `${call} > ObjectExpression.arguments:not(:has(> SpreadElement)):not(:has(> ${japanHint(key)}))`,
    ]),
  );

const stackCalls = (bound: Bound): readonly string[] =>
  pipe(
    bindingsOf(bound, "Stack"),
    Arr.map((binding) => `CallExpression${matchingAt(binding, "callee")}`),
  );

const unprotected = (bound: Bound): string =>
  pipe(
    bindingsOf(bound, "RemovalPolicy"),
    Arr.map(
      (binding) =>
        `:not(CallExpression[callee.property.name="pipe"]${matchingAt(binding, "arguments.0.callee.object")} > MemberExpression.callee > CallExpression.object)`,
    ),
    Arr.join(""),
  );

const policyText = (binding: Binding): string => {
  if (binding.kind === "named") {
    return binding.local;
  }
  return `${binding.object}.${binding.property}`;
};

/** @hime5 msch.resource-rules.rules */
export const RESOURCE_RULES: Readonly<Record<string, ImportedRestriction>> = {
  "worker-logpush": {
    repair: settingTrue("logpush"),
    message:
      "Worker には logpush: true を付ける。付けないと、その Worker のログが Logpush に流れない",
    imports: [{ module: CLOUDFLARE, names: ["Workers", "Website"] }],
    selectors: (bound) => [
      ...calleeObjects(
        bindings(bound)("Workers"),
        `[callee.property.name="Worker"] > ObjectExpression.arguments:not(:has(${LOGPUSH}))`,
      ),
      ...calleeObjects(
        bindings(bound)("Website"),
        ` > ObjectExpression.arguments:not(:has(${LOGPUSH}))`,
      ),
    ],
  },
  "worker-cpu-limit": {
    message:
      "コードを動かす Worker には limits.cpuMs を付け、本番の CPU 時間の最大値をわずかに上回る値にする。付けないと、1 回の暴走が上限の CPU 時間まで請求される",
    imports: [{ module: CLOUDFLARE, names: ["Workers", "Website"] }],
    selectors: (bound) => [
      ...calleeObjects(
        bindings(bound)("Workers", "Website"),
        ` > ObjectExpression.arguments:has(Property[key.name="main"]):not(:has(${CPU_LIMIT}))`,
      ),
      ...calleeObjects(
        bindings(bound)("Website"),
        `:not([callee.property.name="StaticSite"]) > ObjectExpression.arguments:not(:has(${CPU_LIMIT}))`,
      ),
    ],
  },
  "protected-storage": {
    repair: (context, node) => {
      const imported = boundOf(context.sourceCode.ast, [
        { module: ALCHEMY, names: ["RemovalPolicy"] },
      ]);
      return pipe(
        Arr.head(bindingsOf(imported, "RemovalPolicy")),
        Option.map(policyText),
        Option.map(
          (policy) => (fixer) => fixer.insertTextAfter(node, `.pipe(${policy}.protect())`),
        ),
      );
    },
    message:
      "D1 と R2 は作り直すと中身が消えるので、alchemy の RemovalPolicy.protect() を .pipe で付けて置き換えと削除を止める",
    imports: [
      { module: CLOUDFLARE, names: ["D1", "R2"] },
      { module: ALCHEMY, names: ["RemovalPolicy"] },
    ],
    selectors: (bound) =>
      calleeObjects(
        bindings(bound)("D1", "R2"),
        `[callee.property.name=/^(Database|Bucket)$/]${unprotected(bound)}`,
      ),
  },
  "japan-storage": {
    message:
      'D1 には primaryLocationHint: "apac"、R2 には locationHint: "apac" を付けて日本の近くに作る。場所は作るときにしか決められず、後から付けると作り直しになって中身が消える。すでに動いているものは、別の名前で作ってデータを写す',
    imports: [{ module: CLOUDFLARE, names: ["D1", "R2"] }],
    selectors: (bound) => [
      ...outsideJapan(bindings(bound)("D1"), "Database", "primaryLocationHint"),
      ...outsideJapan(bindings(bound)("R2"), "Bucket", "locationHint"),
    ],
  },
  "stack-named-by-app": {
    message: "スタック名には app-name.ts の APP_NAME か、PREFIX で始まるテンプレートリテラルを渡す",
    imports: [{ module: ALCHEMY, names: ["Stack"] }],
    selectors: (bound) =>
      pipe(
        stackCalls(bound),
        Arr.map(
          (call) =>
            `${call}:not([arguments.0.name="APP_NAME"]):not([arguments.0.type="TemplateLiteral"][arguments.0.quasis.0.value.raw=""][arguments.0.expressions.0.name="PREFIX"])`,
        ),
      ),
  },
  "stack-checks-app-prefix": {
    message:
      "スタックの最後で app-name.ts の requireAppPrefix を yield* して、リソース名の prefix を検査する",
    imports: [{ module: ALCHEMY, names: ["Stack"] }],
    selectors: (bound) =>
      pipe(
        stackCalls(bound),
        Arr.flatMap((call) => [
          `Program:has(${call}):not(:has(${REQUIRE_PREFIX}))`,
          `${call} > .arguments:nth-child(3):not(:has(FunctionExpression > BlockStatement > ExpressionStatement:nth-last-child(2) > ${REQUIRE_PREFIX}))`,
        ]),
      ),
  },
};
