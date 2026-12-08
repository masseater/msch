import { groupOf } from "@r_masseater/node-repo/text";
import { Match, Option, pipe } from "effect";

import type { Registry } from "#/shared/lib/registry-releases.ts";

/** @hime5 msch.upstream-source.package-pattern Pattern of a package name, optionally scoped, as it may appear in an upstream source. */
const PACKAGE = String.raw`(?:@[^\s/@]+\/)?[^\s/@]+`;

/** @hime5 msch.upstream-source.source-pattern Pattern of a whole upstream key, capturing either a registry and package or a GitHub owner and repository. */
const SOURCE = new RegExp(
  String.raw`^(?:(?<registry>npm|crate):(?<name>${PACKAGE})|github:(?<owner>[\w.-]+)\/(?<repo>[\w.-]+))$`,
  "u",
);

/** @internal */
export interface RegistrySource {
  readonly kind: "registry";
  readonly registry: Registry;
  readonly name: string;
}

/** @internal */
export interface GithubSource {
  readonly kind: "github";
  readonly owner: string;
  readonly repo: string;
}

/** @internal */
export type UpstreamSource = RegistrySource | GithubSource;

/** @hime5 msch.upstream-source.grammar Forms an upstream key may take, quoted in messages that reject a key. @internal */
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
