import type { registryRelease } from "@r_masseater/msch-workspace/registry-releases";
import { groupOf } from "@r_masseater/quinvaro";
import type { describeReference } from "@r_masseater/y8-rules";
import { Match, Option, pipe } from "effect";

type Registry = Parameters<typeof registryRelease>[0];

type GithubReference = Extract<
  Parameters<typeof describeReference>[0],
  { readonly kind: "github" }
>;

/** @hime5 msch.upstream-source.package-pattern */
const PACKAGE = String.raw`(?:@[^\s/@]+\/)?[^\s/@]+`;

/** @hime5 msch.upstream-source.source-pattern */
const SOURCE = new RegExp(
  String.raw`^(?:(?<registry>npm|crate):(?<name>${PACKAGE})|github:(?<owner>[\w.-]+)\/(?<repo>[\w.-]+))$`,
  "u",
);

/**
 * @hime5 msch.upstream-source.registry-source
 * @internal
 */
export interface RegistrySource {
  readonly kind: "registry";
  readonly registry: Registry;
  readonly name: string;
}

/**
 * @internal
 */
export type GithubSource = Pick<GithubReference, "kind" | "owner" | "repo">;

/**
 * @hime5 msch-checks.upstream-updates.source
 * @internal
 */
export type UpstreamSource = RegistrySource | GithubSource;

/**
 * @hime5 msch.upstream-source.grammar
 * @internal
 */
export const SOURCE_GRAMMAR = "`npm:<package>`, `crate:<crate>` or `github:<owner>/<repo>`";

const isRegistry = (value: string): value is Registry => value === "npm" || value === "crate";

const registrySource = (found: RegExpExecArray): Option.Option<UpstreamSource> =>
  Option.all({
    registry: Option.filter(groupOf("registry")(found), isRegistry),
    name: groupOf("name")(found),
  }).pipe(Option.map((source): UpstreamSource => ({ kind: "registry", ...source })));

const githubSource = (found: RegExpExecArray): Option.Option<UpstreamSource> =>
  Option.all({ owner: groupOf("owner")(found), repo: groupOf("repo")(found) }).pipe(
    Option.map((source): UpstreamSource => ({ kind: "github", ...source })),
  );

/** @internal */
export const parseSource = (text: string): Option.Option<UpstreamSource> =>
  pipe(
    Option.fromNullishOr(SOURCE.exec(text)),
    Option.flatMap((found) => Option.orElse(registrySource(found), () => githubSource(found))),
  );

/** @internal */
export const describeSource = (source: UpstreamSource): string =>
  Match.value(source).pipe(
    Match.discriminatorsExhaustive("kind")({
      registry: ({ registry, name }) => `${registry}:${name}`,
      github: ({ owner, repo }) => `github:${owner}/${repo}`,
    }),
  );
