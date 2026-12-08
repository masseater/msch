import { fileURLToPath } from "node:url";

import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

/**
 * Rule name under which outdated web platform usage is reported.
 * @hime5 msch.legacy-web.rule
 */
const RULE: RuleName = "legacy-web";

/**
 * Column reported for findings, since the scanner gives only lines.
 * @hime5 msch.legacy-web.first-column
 */
const FIRST_COLUMN = 1;

/**
 * Script of modern-web-guidance that scans a repository for legacy web code.
 * @hime5 msch.legacy-web.scanner
 */
const SCANNER = fileURLToPath(
  new URL(
    "./skills/modern-web-guidance/modern-web.mjs",
    import.meta.resolve("modern-web-guidance/package.json"),
  ),
);

/** One place the scanner flagged, with its file, line and message. */
const Finding = Schema.Struct({ file: Schema.String, line: Schema.Int, message: Schema.String });

/** Findings of one scanner rule. */
const Rule = Schema.Struct({ ruleId: Schema.String, findings: Schema.Array(Finding) });

/** Rules of one modern-web guide and their findings. */
const Guide = Schema.Struct({ guideId: Schema.String, rules: Schema.Array(Rule) });

/** Decoder of the JSON the scanner prints. */
const Scan = Schema.fromJsonString(Schema.Struct({ guides: Schema.Array(Guide) }));

/** Runs the legacy scan in a repository and returns its JSON output. */
const scanOutput = Effect.fn("scanOutput")(function* scanOutput(root: string) {
  const handle = yield* ChildProcess.make("node", [SCANNER, "legacy-scan", ".", "--json"], {
    cwd: root,
    extendEnv: true,
    env: { DISABLE_TELEMETRY: "1" },
    stdin: "ignore",
  });
  return yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
}, Effect.scoped);

/**
 * Reports every legacy web finding as a problem that points to the guide that explains the modern
 * way.
 * @internal
 */
export const checkLegacyWeb = Effect.fn("checkLegacyWeb")(function* checkLegacyWeb(root: string) {
  const files = yield* RepositoryFiles;
  const output = yield* scanOutput(root).pipe(Effect.orDie);
  const scan = yield* Schema.decodeEffect(Scan)(output).pipe(Effect.orDie);
  const problemOf =
    (guideId: string, ruleId: string) =>
    ({ file, line, message }: typeof Finding.Type): Problem => ({
      file: files.join(root, file),
      line,
      column: FIRST_COLUMN,
      rule: RULE,
      message: `${ruleId}: ${message} Read the guide with \`modern-web-guidance retrieve ${guideId}\` and apply it.`,
    });
  return pipe(
    scan.guides,
    Arr.flatMap(({ guideId, rules }) =>
      pipe(
        rules,
        Arr.flatMap(({ ruleId, findings }) => pipe(findings, Arr.map(problemOf(guideId, ruleId)))),
      ),
    ),
  );
});
