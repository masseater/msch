import { groupOf } from "@r_masseater/node-repo/text";
import { Match, Option, pipe } from "effect";

import type { Registry } from "#/shared/lib/registry-releases.ts";

/**
 * Pattern of a package name, optionally scoped, as it may appear in an upstream source.
 * @hime5 msch.upstream-source.package-pattern
 */
const PACKAGE = String.raw`(?:@[^\s/@]+\/)?[^\s/@]+`;

/**
 * Pattern of a whole upstream key, capturing either a registry and package or a GitHub owner and
 * repository.
 * @hime5 msch.upstream-source.source-pattern
 */
const SOURCE = new RegExp(
  String.raw`^(?:(?<registry>npm|crate):(?<name>${PACKAGE})|github:(?<owner>[\w.-]+)\/(?<repo>[\w.-]+))$`,
  "u",
);

/**
 * An upstream published to npm or crates.io, followed by its package name.
 * @internal
 */
export interface RegistrySource {
  readonly kind: "registry";
  readonly registry: Registry;
  readonly name: string;
}

/**
 * An upstream followed through the releases of a GitHub repository.
 * @internal
 */
export interface GithubSource {
  readonly kind: "github";
  readonly owner: string;
  readonly repo: string;
}

/**
 * Where msch upstream looks for new versions of something a workspace reimplements.
 * @internal
 */
export type UpstreamSource = RegistrySource | GithubSource;

/**
 * Forms an upstream key may take, quoted in messages that reject a key.
 * @internal
 * @hime5 msch.upstream-source.grammar
 */
export const SOURCE_GRAMMAR = "`npm:<package>`, `crate:<crate>` or `github:<owner>/<repo>`";

/** Tells whether a captured registry name is one msch can look up. */
const isRegistry = (value: string): value is Registry => value === "npm" || value === "crate";

/** Reads an npm or crate source from a matched upstream key. */
const registrySource = (found: RegExpExecArray): Option.Option<UpstreamSource> =>
  Option.all({
    registry: Option.filter(groupOf("registry")(found), isRegistry),
    name: groupOf("name")(found),
  }).pipe(Option.map((source): UpstreamSource => ({ kind: "registry", ...source })));

/** Reads a GitHub repository source from a matched upstream key. */
const githubSource = (found: RegExpExecArray): Option.Option<UpstreamSource> =>
  Option.all({ owner: groupOf("owner")(found), repo: groupOf("repo")(found) }).pipe(
    Option.map((source): UpstreamSource => ({ kind: "github", ...source })),
  );

/**
 * Reads an upstream key of package.json into the place its releases are looked up, or nothing for a
 * malformed key.
 * @internal
 */
export const parseSource = (text: string): Option.Option<UpstreamSource> =>
  pipe(
    Option.fromNullishOr(SOURCE.exec(text)),
    Option.flatMap((found) => Option.orElse(registrySource(found), () => githubSource(found))),
  );

/**
 * Writes an upstream source back as the key it is spelled with in package.json.
 * @internal
 */
export const describeSource = (source: UpstreamSource): string =>
  Match.value(source).pipe(
    Match.discriminatorsExhaustive("kind")({
      registry: ({ registry, name }) => `${registry}:${name}`,
      github: ({ owner, repo }) => `github:${owner}/${repo}`,
    }),
  );
