import { groupOf } from "@masseater.dev/lint-host/collections";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { workspaceManifest } from "#/entities/workspace/index.ts";
import {
  DEFAULT_SETTINGS,
  PUBLIC_REGISTRY,
  ownerSettings,
  withTrailingSlash,
} from "#/shared/lib/owner-settings.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

const RULE: RuleName = "package-registry";
const WORKSPACE_FILE = "pnpm-workspace.yaml";
const NPMRC = /(?:^|\/)\.npmrc$/u;
const WORKSPACE_REGISTRY = /^registry:/mu;
const NPMRC_REGISTRY = /^[ \t]*registry[ \t]*=[ \t]*(?<value>\S*)/gmu;
const START = 0;

interface Required {
  readonly registry: string;
  readonly reason: string;
}

const reasonOf = (registry: string): string => {
  if (registry === DEFAULT_SETTINGS.installRegistry) {
    return `Installs go through Takumi Guard (${registry}), which blocks known-malicious packages before they are installed.`;
  }
  return `Installs go through ${registry}, the registry msch.installs.registry in the root vite.config.ts names.`;
};

const requiredOf = (registry: string): Required => ({ registry, reason: reasonOf(registry) });

const decodeRegistry = Schema.decodeUnknownOption(
  Schema.Struct({ registry: Schema.optional(Schema.String) }),
);

const registryOf = (manifest: unknown): Option.Option<string> =>
  pipe(
    decodeRegistry(manifest),
    Option.flatMap(({ registry }) => Option.fromUndefinedOr(registry)),
  );

const isRequired =
  ({ registry }: Required) =>
  (found: string): boolean =>
    withTrailingSlash(found) === registry;

const offsetIn = (found: RegExpExecArray | null): number =>
  pipe(
    Option.fromNullishOr(found),
    Option.map(({ index }) => index),
    Option.getOrElse(() => START),
  );

const workspaceProblem = (
  required: Required,
  { file, source }: { readonly file: string; readonly source: string },
  registry: Option.Option<string>,
): Problem => ({
  file,
  ...positionOf(source)(offsetIn(WORKSPACE_REGISTRY.exec(source))),
  rule: RULE,
  message: Option.match(registry, {
    onNone: () => `${required.reason} Set \`registry: ${required.registry}\` in ${WORKSPACE_FILE}.`,
    onSome: (value) =>
      `${required.reason} \`registry\` is ${value}. Set it to ${required.registry}.`,
  }),
});

const npmrcProblems =
  (required: Required) =>
  (entry: Listed, source: string): readonly Problem[] =>
    pipe(
      Arr.fromIterable(Str.matchAll(NPMRC_REGISTRY)(source)),
      Arr.filter((found) => !Option.exists(groupOf("value")(found), isRequired(required))),
      Arr.map((found) => ({
        file: entry.file,
        ...positionOf(source)(found.index ?? START),
        rule: RULE,
        message: `${required.reason} This .npmrc overrides it with \`${Str.trim(found[START])}\`. Remove the line.`,
      })),
    );

const checkWorkspace = Effect.fn("checkWorkspace")(function* checkWorkspace(
  root: string,
  required: Required,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* workspaceManifest(root);
  const registry = pipe(manifest, Option.flatMap(registryOf));
  const guarded = isRequired(required)(Option.getOrElse(registry, () => PUBLIC_REGISTRY));
  if (Option.isNone(manifest) || guarded) {
    return [];
  }
  const file = files.join(root, WORKSPACE_FILE);
  const read = yield* files.readFile(file);
  const source = Option.getOrElse(read, () => "");
  return [workspaceProblem(required, { file, source }, registry)];
});

/** @internal */
export const checkPackageRegistry = Effect.fn("checkPackageRegistry")(
  function* checkPackageRegistry(root: string) {
    const { installRegistry } = yield* ownerSettings(root);
    const required = requiredOf(installRegistry);
    const listed = yield* listedFiles(root);
    const overrides = yield* scanText(
      pipe(
        listed,
        Arr.filter(({ name }) => NPMRC.test(name)),
      ),
      npmrcProblems(required),
    );
    const workspace = yield* checkWorkspace(root, required);
    return [...workspace, ...overrides];
  },
);
