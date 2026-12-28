import { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.effect-diagnostics.rule */
const RULE: RuleName = "effect-diagnostics-once";

/** @hime5 msch.effect-diagnostics.plugin */
const PLUGIN = "@effect/language-service";

/** @hime5 msch.effect-diagnostics.config-pathspec */
const CONFIG_PATHSPEC = ":(glob)**/tsconfig*.json";

/** @hime5 msch.effect-diagnostics.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.effect-diagnostics.start */
const START = 0;

/** @hime5 msch.effect-diagnostics.plugin-schema */
const Plugin = Schema.Struct({
  name: Schema.optional(Schema.String),
  diagnostics: Schema.optional(Schema.Unknown),
});

/** @hime5 msch.effect-diagnostics.plugins */
const Plugins = Schema.Array(Plugin);

/** @hime5 msch.effect-diagnostics.compiler-options */
const CompilerOptions = Schema.Struct({ plugins: Schema.optional(Plugins) });

/** @hime5 msch.effect-diagnostics.config */
const Config = Schema.Struct({ compilerOptions: Schema.optional(CompilerOptions) });

const decodeConfig = Schema.decodeUnknownOption(Schema.fromJsonString(Config));

/** @hime5 msch.effect-diagnostics.message */
const MESSAGE = `The \`${PLUGIN}\` plugin reports the Effect diagnostics during the type check, and the \`effecttsgo\` lint rules that msch enables report the same ones again. Set \`"diagnostics": false\` on the plugin so that each finding is reported once, by the lint rules, with the severity msch sets.`;

const reportsDiagnostics = (plugin: typeof Plugin.Type): boolean =>
  plugin.name === PLUGIN && plugin.diagnostics !== false;

const problemsIn = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    decodeConfig(source),
    Option.flatMap(({ compilerOptions }) => Option.fromUndefinedOr(compilerOptions)),
    Option.flatMap(({ plugins }) => Option.fromUndefinedOr(plugins)),
    Option.filter(Arr.some(reportsDiagnostics)),
    Option.map((): Problem => ({
      file: entry.file,
      ...positionOf(source)(
        pipe(
          Str.indexOf(`"${PLUGIN}"`)(source),
          Option.getOrElse(() => START),
        ),
      ),
      rule: RULE,
      message: MESSAGE,
    })),
    Option.toArray,
  );

/** @internal */
export const checkEffectDiagnostics = Effect.fn(function* checkEffectDiagnostics(root: string) {
  const files = yield* RepositoryFiles;
  const configs = yield* files.matchingFiles(root, [CONFIG_PATHSPEC, ...EXCLUDED]);
  return yield* scanText(
    pipe(
      configs,
      Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
    ),
    problemsIn,
  );
});
