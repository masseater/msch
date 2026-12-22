import { findPackageJson } from "@r_masseater/kestrion/node";
import { problemsCodec } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, Stream, Struct, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { dirname, join } from "pathe";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.legacy-web.rule */
const RULE: RuleName = "legacy-web";

/** @hime5 msch.legacy-web.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.legacy-web.scanner */
const SCANNER = pipe(
  findPackageJson("modern-web-guidance", import.meta.url),
  Option.map((file) => join(dirname(file), "skills/modern-web-guidance/modern-web.mjs")),
  Option.getOrThrow,
);

/** @hime5 msch.legacy-web.finding */
const Finding = problemsCodec().to.value.mapFields(Struct.pick(["file", "line", "message"]));

/** @hime5 msch.legacy-web.rule-schema */
const Rule = Schema.Struct({ ruleId: Schema.String, findings: Schema.Array(Finding) });

/** @hime5 msch.legacy-web.guide */
const Guide = Schema.Struct({ guideId: Schema.String, rules: Schema.Array(Rule) });

/** @hime5 msch.legacy-web.scan */
const Scan = Schema.fromJsonString(Schema.Struct({ guides: Schema.Array(Guide) }));

const scanOutput = Effect.fn(function* scanOutput(root: string) {
  const handle = yield* ChildProcess.make("node", [SCANNER, "legacy-scan", ".", "--json"], {
    cwd: root,
    extendEnv: true,
    env: { DISABLE_TELEMETRY: "1" },
    stdin: "ignore",
  });
  return yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
}, Effect.scoped);

/** @internal */
export const checkLegacyWeb = Effect.fn(function* checkLegacyWeb(root: string) {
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
