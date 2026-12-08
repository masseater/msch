import { Option } from "effect";

import type { Intent } from "./intent-rule.ts";

/**
 * Explains that Effects must be run through the workers-otel runner so their spans reach the
 * Workers trace.
 * @hime5 msch.intents.run-message
 */
const RUN_MESSAGE =
  "Run Effects with run or runner from @r_masseater/workers-otel/workers-tracing/effect, so their spans reach the Workers trace.";

/**
 * Effect and ManagedRuntime entry points that start an Effect outside the traced runner, banned
 * both as imports and as member calls.
 * @hime5 msch.intents.run-functions
 */
const RUN_FUNCTIONS: readonly string[] = [
  "runPromise",
  "runPromiseExit",
  "runFork",
  "runCallback",
  "runSync",
  "runSyncExit",
  "runPromiseWith",
  "runPromiseExitWith",
  "runForkWith",
  "runCallbackWith",
  "runSyncWith",
  "runSyncExitWith",
];

/**
 * Explains that queries come from the Drizzle query builder so columns and types follow the schema,
 * instead of raw sql.
 * @hime5 msch.intents.hand-written-sql-message
 */
const HAND_WRITTEN_SQL =
  "Build queries with the Drizzle query builder, so that their columns and types come from the schema. Do not write SQL by hand with sql.";

/**
 * Every import and member ban the lint preset enforces, keyed by rule name, each with the message
 * telling the author what to use instead.
 * @hime5 msch.intents.intents
 */
export const INTENTS: Readonly<Record<string, Intent>> = {
  "ui-state-in-atoms": {
    message:
      "Keep UI state in effect-atom (Atom.make, useAtom, useAtomValue), so that state has one home outside the component tree. Do not use React state hooks or context.",
    home: Option.none(),
    imports: [
      {
        module: "react",
        names: Option.some(["useState", "useReducer", "createContext", "useContext"]),
        typesAllowed: false,
      },
    ],
    members: [],
  },
  "no-hand-written-sql": {
    message: HAND_WRITTEN_SQL,
    home: Option.none(),
    imports: [
      { module: "drizzle-orm", names: Option.some(["sql"]), typesAllowed: false },
      { module: "drizzle-orm/sql", names: Option.none(), typesAllowed: false },
    ],
    members: [],
  },
  "traced-elysia": {
    message:
      "Import Elysia from @r_masseater/workers-otel/workers-tracing/elysia, so every handle call is a span.",
    home: Option.none(),
    imports: [{ module: "elysia", names: Option.some(["Elysia", "default"]), typesAllowed: true }],
    members: [],
  },
  "traced-effect-run": {
    message: RUN_MESSAGE,
    home: Option.none(),
    imports: [
      { module: "effect/Effect", names: Option.some(RUN_FUNCTIONS), typesAllowed: false },
      { module: "effect/ManagedRuntime", names: Option.some(["make"]), typesAllowed: false },
    ],
    members: [
      { object: "Effect", properties: RUN_FUNCTIONS },
      { object: "ManagedRuntime", properties: ["make"] },
    ],
  },
  "platform-node-by-module": {
    message:
      'Import names from a module path, such as import { layer } from "@effect/platform-node/NodeServices". The package root loads every module, the Redis client included, and adds about 250 ms to each start.',
    home: Option.none(),
    imports: [{ module: "@effect/platform-node", names: Option.none(), typesAllowed: true }],
    members: [],
  },
  "main-through-node-main": {
    message:
      'Start a Node.js program with runMain from "@r_masseater/node-repo/node-main", so that it is traced and a failure prints one line instead of a stack trace.',
    home: Option.some("/src/run-main/run-main.ts"),
    imports: [
      {
        module: "@effect/platform-node/NodeRuntime",
        names: Option.some(["runMain"]),
        typesAllowed: false,
      },
      {
        module: "@effect/platform-node-shared/NodeRuntime",
        names: Option.some(["runMain"]),
        typesAllowed: false,
      },
    ],
    members: [{ object: "NodeRuntime", properties: ["runMain"] }],
  },
  "typed-calls-not-reflect": {
    message:
      "Read properties and call functions through typed access, or decode untyped values with Schema at the boundary. Do not go around the types with Reflect.",
    home: Option.none(),
    imports: [],
    members: [{ object: "Reflect", properties: ["get", "apply"] }],
  },
  "db-writes-in-writers": {
    message:
      "Write tables only from a *-writer.server.ts module, so that a table update and its revision go into the same batch. Call the writer here instead of writing through db.",
    home: Option.none(),
    imports: [],
    members: [{ object: "db", properties: ["insert", "update", "delete", "batch", "run"] }],
  },
  "declared-arguments": {
    message:
      "Declare what a command takes with Command, Flag and Argument from effect/cli, and pass the typed input to a function. Do not read the argument list by hand: hand-written parsing is code that only an entry has, so no other rule or test covers it.",
    imports: [],
    members: [
      { object: "process", properties: ["argv"] },
      { object: "stdio", properties: ["args"] },
    ],
    home: Option.none(),
  },
};
