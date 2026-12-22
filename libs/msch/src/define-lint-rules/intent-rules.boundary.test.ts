import { Option, Record, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { INTENTS } from "./intents.ts";
import { mschLintPlugin } from "./plugin.ts";

const ruleNamed = (name: string): Rule =>
  pipe(
    Record.get(mschLintPlugin.rules, name),
    Option.getOrThrowWith(() => new Error(`rule ${name} is missing`)),
  );

const messageOf = (name: string): string =>
  pipe(
    Record.get(INTENTS, name),
    Option.getOrThrowWith(() => new Error(`intent ${name} is missing`)),
  ).message;

/** @hime5 msch.test.intent-rules.fixed */
const FIXED: Readonly<Record<string, { readonly output: string }>> = {
  'import { Elysia } from "elysia";\n': {
    output: 'import { Elysia } from "@r_masseater/workers-otel/workers-tracing/elysia";\n',
  },
  'import { NodeServices } from "@effect/platform-node";\n': {
    output: 'import * as NodeServices from "@effect/platform-node/NodeServices";\n',
  },
};

const failing = (
  name: string,
  code: string,
): {
  readonly code: string;
  readonly output?: string;
  readonly errors: [{ readonly message: string }];
} => ({
  code,
  ...FIXED[code],
  errors: [{ message: messageOf(name) }],
});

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

/** @hime5 msch.test.intent-rules.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

tester.run("ui-state-in-atoms", ruleNamed("ui-state-in-atoms"), {
  valid: [
    'import { useEffect, useRef } from "react";\n',
    'import { useAtom } from "@effect/atom-react";\n',
  ],
  invalid: [
    failing("ui-state-in-atoms", 'import { useState } from "react";\n'),
    failing("ui-state-in-atoms", 'import { useEffect, createContext } from "react";\n'),
    failing("ui-state-in-atoms", 'import * as React from "react";\n'),
  ],
});

tester.run("no-hand-written-sql", ruleNamed("no-hand-written-sql"), {
  valid: ['import { eq } from "drizzle-orm";\n'],
  invalid: [
    failing("no-hand-written-sql", 'import { eq, sql } from "drizzle-orm";\n'),
    failing("no-hand-written-sql", 'import { raw } from "drizzle-orm/sql";\n'),
  ],
});

tester.run("traced-elysia", ruleNamed("traced-elysia"), {
  valid: [
    'import type { Elysia } from "elysia";\n',
    'import { type Elysia, t } from "elysia";\n',
    'import { Elysia } from "@r_masseater/workers-otel/workers-tracing/elysia";\n',
  ],
  invalid: [
    failing("traced-elysia", 'import { Elysia } from "elysia";\n'),
    failing("traced-elysia", 'import Elysia from "elysia";\n'),
  ],
});

tester.run("traced-effect-run", ruleNamed("traced-effect-run"), {
  valid: [
    'import { Effect } from "effect";\nconst program = Effect.succeed(1);\n',
    'import { gen } from "effect/Effect";\n',
  ],
  invalid: [
    failing("traced-effect-run", 'import { Effect } from "effect";\nEffect.runPromise(program);\n'),
    failing("traced-effect-run", 'import { runFork } from "effect/Effect";\n'),
    failing("traced-effect-run", 'import { make } from "effect/ManagedRuntime";\n'),
    failing("traced-effect-run", "const runtime = ManagedRuntime.make(layer);\n"),
    failing("traced-effect-run", 'Effect["runSync"](program);\n'),
  ],
});

tester.run("db-writes-in-writers", ruleNamed("db-writes-in-writers"), {
  valid: ["const rows = db.select().from(table);\n", "store.insert(row);\n"],
  invalid: [
    failing("db-writes-in-writers", "db.insert(table).values(row);\n"),
    failing("db-writes-in-writers", "db.update(table).set(row);\n"),
    failing("db-writes-in-writers", "db.delete(table);\n"),
    failing("db-writes-in-writers", "db.batch([first, second]);\n"),
    failing("db-writes-in-writers", "db.run(statement);\n"),
  ],
});

tester.run("platform-node-by-module", ruleNamed("platform-node-by-module"), {
  valid: [
    'import { layer } from "@effect/platform-node/NodeServices";\n',
    'import type { NodeServices } from "@effect/platform-node";\n',
  ],
  invalid: [
    failing("platform-node-by-module", 'import { NodeServices } from "@effect/platform-node";\n'),
    failing("platform-node-by-module", 'import * as Node from "@effect/platform-node";\n'),
  ],
});

tester.run("main-through-node-main", ruleNamed("main-through-node-main"), {
  valid: [
    'import { runMain } from "@r_masseater/node-repo/node-main";\n',
    'import { layer } from "@effect/platform-node/NodeServices";\n',
    {
      code: 'import { runMain } from "@effect/platform-node/NodeRuntime";\n',
      filename: "/repo/libs/utils/src/run-main/run-main.ts",
    },
  ],
  invalid: [
    failing(
      "main-through-node-main",
      'import { runMain } from "@effect/platform-node/NodeRuntime";\n',
    ),
    {
      ...failing(
        "main-through-node-main",
        'import { runMain } from "@effect/platform-node/NodeRuntime";\n',
      ),
      filename: "/repo/libs/utils/src/run-main/run-main.test.ts",
    },
    failing(
      "main-through-node-main",
      'import { runMain } from "@effect/platform-node-shared/NodeRuntime";\n',
    ),
    failing("main-through-node-main", "NodeRuntime.runMain(program);\n"),
  ],
});

tester.run("typed-calls-not-reflect", ruleNamed("typed-calls-not-reflect"), {
  valid: ["const keys = Reflect.ownKeys(target);\n", "const value = target.key;\n"],
  invalid: [
    failing("typed-calls-not-reflect", 'const value = Reflect.get(target, "key");\n'),
    failing("typed-calls-not-reflect", "Reflect.apply(callback, undefined, []);\n"),
  ],
});

tester.run("declared-arguments", ruleNamed("declared-arguments"), {
  valid: [
    'import { Command, Flag } from "effect/cli";\n\nexport const command = Command.make("run", { json: Flag.Boolean("json") });\n',
    "export const size = (args: readonly string[]): number => args.length;\n",
  ],
  invalid: [
    failing("declared-arguments", "export const args = process.argv;\n"),
    failing(
      "declared-arguments",
      "export function* read(stdio: { args: unknown }) {\n  return yield* stdio.args;\n}\n",
    ),
  ],
});
