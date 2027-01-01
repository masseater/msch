import { fileURLToPath } from "node:url";

import { lintedAsTests } from "@r_masseater/msch-oxlint/define-lint-preset";
import { PLAIN_FUNCTION_RULE } from "@r_masseater/msch-vocabulary";
import { run } from "@r_masseater/node-repo/process";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, FileSystem, Schema, pipe } from "effect";

/** @hime5 msch.impure-files.diagnostic */
const Diagnostic = Schema.Struct({ filename: Schema.String });

/** @hime5 msch.impure-files.lint-report */
const LintReport = Schema.Struct({ diagnostics: Schema.Array(Diagnostic) });

const decodeReport = Schema.decodeEffect(Schema.fromJsonString(LintReport));

const encodeConfig = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.impure-files.lint-config */
const LINT_CONFIG = {
  plugins: [],
  categories: { correctness: "off" },
  jsPlugins: [
    {
      name: "msch-lint",
      specifier: fileURLToPath(import.meta.resolve("@r_masseater/msch/lint-rules")),
    },
  ],
  rules: { [PLAIN_FUNCTION_RULE]: "error" },
};

const isTest = matcher(lintedAsTests());

/** @internal */
export const impureFiles = Effect.fn(function* impureFiles(
  root: string,
  candidates: readonly string[],
) {
  const sources = pipe(
    candidates,
    Arr.filter((name) => !isTest(name)),
  );
  if (Arr.isReadonlyArrayEmpty(sources)) {
    return new Set<string>();
  }
  const fs = yield* FileSystem.FileSystem;
  const config = yield* fs.makeTempFileScoped({ prefix: "msch-impure-", suffix: ".json" });
  const settings = yield* encodeConfig(LINT_CONFIG);
  yield* fs.writeFileString(config, settings);
  const report = yield* run("vp", ["lint", "-c", config, "-f", "json", ...sources], {
    cwd: root,
  }).pipe(Effect.catchTag("CommandFailed", ({ output }) => Effect.succeed(output)));
  const { diagnostics } = yield* decodeReport(report);
  return new Set(
    pipe(
      diagnostics,
      Arr.map(({ filename }) => filename),
    ),
  );
}, Effect.scoped);
