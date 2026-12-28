import { Array as Arr, Option, Record, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { mschLintPlugin } from "./plugin.ts";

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

/** @hime5 msch.test.autofix.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.autofix.one-error */
const ONE_ERROR = 1;

/** @hime5 msch.test.autofix.fixed */
type Fixed = Readonly<Record<string, { readonly output: string }>>;

/** @hime5 msch.test.autofix.cases */
interface Cases {
  readonly fixed: Fixed;
  readonly left?: readonly string[];
}

const caseIn =
  (fixed: Fixed) =>
  (code: string): RuleTester.InvalidTestCase => ({
    code,
    ...fixed[code],
    errors: ONE_ERROR,
  });

const fixing = (name: string, { fixed, left = [] }: Cases): void => {
  const rule = pipe(
    Record.get(mschLintPlugin.rules, name),
    Option.getOrThrowWith(() => new Error(`rule ${name} is missing`)),
  );
  const toCase = caseIn(fixed);
  const codes = [...Record.keys(fixed), ...left];
  tester.run(name, rule, {
    valid: [],
    invalid: pipe(codes, Arr.map(toCase)),
  });
};

fixing("inline-exports", {
  fixed: {
    "const a = 1;\nfunction b() {}\nexport { a, b };\n": {
      output: "export const a = 1;\nexport function b() {}\n\n",
    },
    "type A = string;\nexport type { A };\n": { output: "export type A = string;\n\n" },
  },
  left: [
    "const a = 1;\nexport { a as b };\n",
    'import { a } from "./a.ts";\nexport { a };\n',
    "const a = 1, c = 2;\nexport { a };\n",
  ],
});

fixing("array-from-async", {
  fixed: {
    "const found: string[] = [];\nfor await (const line of lines) {\n  found.push(line);\n}\n": {
      output: "const found: string[] = await Array.fromAsync(lines);\n",
    },
  },
  left: ["const found = [];\nfor await (const line of lines) found.push(parse(line));\n"],
});

fixing("namespace-as-value", {
  fixed: {
    'import * as path from "node:path";\npath.join(path.sep, "a");\n': {
      output: 'import { join, sep } from "node:path";\njoin(sep, "a");\n',
    },
    'import type * as ast from "./ast.ts";\nexport const node: ast.Node = make();\n': {
      output: 'import type { Node } from "./ast.ts";\nexport const node: Node = make();\n',
    },
  },
  left: ['import * as path from "node:path";\nconst join = 1;\npath.join("a");\n'],
});

fixing("no-boilerplate-regex", {
  fixed: {
    'text.replace(/a\\.b/g, "c");\n': { output: 'text.replaceAll("a.b", "c");\n' },
    'text.replace(/ab/, "c");\n': { output: 'text.replace("ab", "c");\n' },
    "text.split(/,/u);\n": { output: 'text.split(",");\n' },
  },
  left: ["/ab/.test(text);\n"],
});

fixing("traced-elysia", {
  fixed: {
    'import { Elysia } from "elysia";\n': {
      output: 'import { Elysia } from "@r_masseater/workers-otel/workers-tracing/elysia";\n',
    },
    'import { Elysia, t } from "elysia";\n': {
      output:
        'import { Elysia } from "@r_masseater/workers-otel/workers-tracing/elysia";\nimport { t } from "elysia";\n',
    },
  },
});

fixing("platform-node-by-module", {
  fixed: {
    'import { NodeRuntime, NodeServices } from "@effect/platform-node";\n': {
      output:
        'import * as NodeRuntime from "@effect/platform-node/NodeRuntime";\nimport * as NodeServices from "@effect/platform-node/NodeServices";\n',
    },
  },
});

fixing("worker-logpush", {
  fixed: {
    'import { Workers } from "@alchemy.run/cloudflare";\nWorkers.Worker("a", { main: "m.ts" });\n':
      {
        output:
          'import { Workers } from "@alchemy.run/cloudflare";\nWorkers.Worker("a", { logpush: true, main: "m.ts" });\n',
      },
    'import { Workers } from "@alchemy.run/cloudflare";\nWorkers.Worker("a", { logpush: false });\n':
      {
        output:
          'import { Workers } from "@alchemy.run/cloudflare";\nWorkers.Worker("a", { logpush: true });\n',
      },
  },
});

fixing("ai-gateway-logs", {
  fixed: {
    'AI.Gateway("g", {});\n': { output: 'AI.Gateway("g", { collectLogs: true });\n' },
  },
});

fixing("protected-storage", {
  fixed: {
    'import { D1 } from "@alchemy.run/cloudflare";\nimport { RemovalPolicy } from "alchemy";\nD1.Database("d");\n':
      {
        output:
          'import { D1 } from "@alchemy.run/cloudflare";\nimport { RemovalPolicy } from "alchemy";\nD1.Database("d").pipe(RemovalPolicy.protect());\n',
      },
  },
  left: ['import { D1 } from "@alchemy.run/cloudflare";\nD1.Database("d");\n'],
});

fixing("effect-fn-unnamed", {
  fixed: {
    'const a = Effect.fn("placeOrder", function* placeOrder() {});\n': {
      output: "const a = Effect.fn(function* placeOrder() {});\n",
    },
  },
});

fixing("effect-fn-named-generator", {
  fixed: {
    "const placeOrder = Effect.fn(function* () {});\n": {
      output: "const placeOrder = Effect.fn(function* placeOrder() {});\n",
    },
  },
  left: ["const retry = Effect.fn(function* () {\n  yield* retry();\n});\n"],
});
