import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/** @hime5 msch.effect-diagnostics.rule Rule that keeps Effect diagnostics from being reported twice. */
const RULE: RuleName = "effect-diagnostics-once";

/** @hime5 msch.effect-diagnostics.plugin TypeScript plugin that reports Effect diagnostics during the type check. */
const PLUGIN = "@effect/language-service";

/** @hime5 msch.effect-diagnostics.config-pathspec Selects every tsconfig file in the repository. */
const CONFIG_PATHSPEC = ":(glob)**/tsconfig*.json";

/** @hime5 msch.effect-diagnostics.excluded Leaves out vendored and generated files, which the repository does not own. */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.effect-diagnostics.start Offset of a finding placed at the start of a file. */
const START = 0;

const Plugin = Schema.Struct({
  name: Schema.optional(Schema.String),
  diagnostics: Schema.optional(Schema.Unknown),
});

const Plugins = Schema.Array(Plugin);

const CompilerOptions = Schema.Struct({ plugins: Schema.optional(Plugins) });

const Config = Schema.Struct({ compilerOptions: Schema.optional(CompilerOptions) });

const decodeConfig = Schema.decodeUnknownOption(Schema.fromJsonString(Config));

/** @hime5 msch.effect-diagnostics.message Explains that the lint rules already report the Effect diagnostics, so the plugin should not. */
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
export const checkEffectDiagnostics = Effect.fn("checkEffectDiagnostics")(
  function* checkEffectDiagnostics(root: string) {
    const files = yield* RepositoryFiles;
    const configs = yield* files.matchingFiles(root, [CONFIG_PATHSPEC, ...EXCLUDED]);
    return yield* scanText(
      pipe(
        configs,
        Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
      ),
      problemsIn,
    );
  },
);
