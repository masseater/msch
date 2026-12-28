import { Array as Arr, Effect, Stream, String as Str } from "effect";
import type { PlatformError } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { IncompatiblePackage } from "./compat-manifest.ts";

/**
 * @hime5 msch.compat-start.load-failure
 * @internal
 */
export const LOAD_FAILURE =
  /ERR_(?:MODULE_NOT_FOUND|PACKAGE_|INVALID_PACKAGE|UNKNOWN_FILE|UNSUPPORTED_DIR|REQUIRE_ESM)|SyntaxError/u;

/**
 * @hime5 msch.compat-start.crash
 * @internal
 */
export const CRASH = new RegExp(String.raw`${LOAD_FAILURE.source}|\n\s+at\s.+:\d+:\d+`, "u");

/**
 * @hime5 msch.compat-start.bin-arguments
 * @internal
 */
export const BIN_ARGUMENTS: readonly (readonly string[])[] = [
  ["--help"],
  ["--compat-unknown-flag"],
];

/** @hime5 msch.compat-start.limit */
const LIMIT = "60 seconds";

/** @hime5 msch.compat-start.force-kill-after */
const FORCE_KILL_AFTER = "10 seconds";

/** @hime5 msch.compat-start.module-text */
const MODULE_TEXT = ["--input-type=module", "-e"];

/** @hime5 msch.compat-start.import-one */
const IMPORT_ONE = "await import(process.argv[1])";

/** @hime5 msch.compat-start.script-text */
const SCRIPT_TEXT = ["--input-type=commonjs", "-e"];

/** @hime5 msch.compat-start.required */
const REQUIRED = "msch required the add-on";

/** @hime5 msch.compat-start.require-one */
const REQUIRE_ONE = `require(process.argv[1]);
console.log("${REQUIRED}");
`;

/** @hime5 msch.compat-start.all-imported */
const ALL_IMPORTED = "msch imported every entry";

/** @hime5 msch.compat-start.import-each */
const IMPORT_EACH = `
import module from "node:module";

const { register, registerHooks } = module;
let isHooked = false;
const noted = (hook) => (...args) => {
  isHooked = true;
  return hook(...args);
};
module.register = noted(register);
module.registerHooks = noted(registerHooks);
module.syncBuiltinESMExports();
for (const specifier of process.argv.slice(1)) {
  await import(specifier).catch((error) => {
    console.error(error);
  });
}
if (!isHooked) {
  console.log("${ALL_IMPORTED}");
}
`;

/** @hime5 msch.compat-start.consumer-runtime */
interface ConsumerRuntime {
  readonly runtime: string;
  readonly consumer: string;
}

/** @hime5 msch.compat-start.command */
interface Command extends ConsumerRuntime {
  readonly args: readonly string[];
}

/**
 * @hime5 msch.compat-start.started
 * @internal
 */
export interface Started extends Command {
  readonly failure: RegExp;
}

/**
 * @hime5 msch.compat-start.imported
 * @internal
 */
export interface Imported extends ConsumerRuntime {
  readonly specifiers: readonly string[];
}

const textOf = (
  bytes: ChildProcessSpawner.ChildProcessHandle["stdout"],
): Effect.Effect<string, PlatformError.PlatformError> =>
  bytes.pipe(Stream.interruptWhen(Effect.sleep(LIMIT)), Stream.decodeText(), Stream.mkString);

const printedBy = Effect.fn(function* printedBy({ runtime, consumer, args }: Command) {
  const handle = yield* ChildProcess.make(runtime, args, {
    cwd: consumer,
    extendEnv: true,
    stdin: "ignore",
    detached: false,
    forceKillAfter: FORCE_KILL_AFTER,
  });
  const [stdout, stderr] = yield* Effect.all([textOf(handle.stdout), textOf(handle.stderr)], {
    concurrency: "unbounded",
  });
  return { stdout, stderr };
}, Effect.scoped);

/** @internal */
export const loadsCleanly = Effect.fn(function* loadsCleanly(started: Started) {
  const command = Arr.join([started.runtime, ...started.args], " ");
  yield* printedBy(started).pipe(
    Effect.filterOrFail(
      ({ stderr }) => !started.failure.test(stderr),
      ({ stderr }) =>
        IncompatiblePackage.make({ message: `${command} does not start:\n${stderr}` }),
    ),
  );
});

/** @internal */
export const importsCleanly = Effect.fn(function* importsCleanly({
  runtime,
  consumer,
  specifiers,
}: Imported) {
  if (Arr.isReadonlyArrayEmpty(specifiers)) {
    return;
  }
  const together = yield* printedBy({
    runtime,
    consumer,
    args: [...MODULE_TEXT, IMPORT_EACH, ...specifiers],
  });
  if (Str.includes(ALL_IMPORTED)(together.stdout) && !LOAD_FAILURE.test(together.stderr)) {
    return;
  }
  yield* Effect.forEach(
    specifiers,
    (specifier) =>
      loadsCleanly({
        runtime,
        consumer,
        failure: LOAD_FAILURE,
        args: [...MODULE_TEXT, IMPORT_ONE, specifier],
      }),
    { concurrency: 1, discard: true },
  );
});

/** @internal */
export const requiresCleanly = Effect.fn(function* requiresCleanly({
  runtime,
  consumer,
  specifiers,
}: Imported) {
  yield* Effect.forEach(
    specifiers,
    (specifier) =>
      printedBy({ runtime, consumer, args: [...SCRIPT_TEXT, REQUIRE_ONE, specifier] }).pipe(
        Effect.filterOrFail(
          ({ stdout }) => Str.includes(REQUIRED)(stdout),
          ({ stderr }) =>
            IncompatiblePackage.make({
              message: `${runtime} cannot load the native add-on ${specifier}:\n${stderr}`,
            }),
        ),
      ),
    { concurrency: 1, discard: true },
  );
});
