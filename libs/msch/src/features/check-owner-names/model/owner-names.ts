import { PACKAGE_JSON_FILE, namesIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { scopeOfName } from "#/shared/lib/registries.ts";
import { repositoryOrigin } from "#/shared/lib/repository-origin.ts";
import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { readManifest, workspaceConfigs } from "#/shared/package/index.ts";

/**
 * Rule id for a repository owner's name inside a package meant to work for any owner.
 * @hime5 msch.owner-names.rule
 */
const RULE: RuleName = "owner-name";

/**
 * Matches source, config and Markdown files whose text is scanned for the owner's name.
 * @hime5 msch.owner-names.text-file
 */
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|jsonc?|md|ya?ml|toml)$/u;

/**
 * Characters that must be escaped to match a name literally.
 * @hime5 msch.owner-names.regex-special
 */
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\/]/gu;

/**
 * Path separator closing a workspace prefix when selecting its files.
 * @hime5 msch.owner-names.separator
 */
const SEPARATOR = "/";

/**
 * Offset reported for findings in the manifest description.
 * @hime5 msch.owner-names.start
 */
const START = 0;

/**
 * Manifest dependency fields whose package scopes may mention the owner legitimately.
 * @hime5 msch.owner-names.declared
 */
const DECLARED = ["dependencies", "devDependencies", "peerDependencies"] as const;

/**
 * Workspace config file skipped while scanning, since it declares the owner opt-out.
 * @hime5 msch.owner-names.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * Matches the setting that marks a workspace as working for any owner.
 * @hime5 msch.owner-names.any-owner
 */
const ANY_OWNER = /\banyOwner:\s*true\b/u;

/** Escapes text so it can be matched literally in a pattern. */
const escaped = (text: string): string => Str.replaceAll(REGEX_SPECIAL, String.raw`\$&`)(text);

/** Explains why naming the owner is wrong in a package for any owner and how to fix it. */
const messageFor = (owner: string): string =>
  `names ${owner}, the owner of this repository, but msch.publish.anyOwner says this package works for any owner. Derive the value from the repository it runs in: its package.json, its git remote or its files. A package of an allowed scope is named in full, as @scope/name.`;

/** A start and end offset of a match in text. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** Lists the offsets of every match of a pattern in text. */
const spansOf = (pattern: RegExp, source: string): readonly Span[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(pattern)(source)),
    Arr.flatMap((match) => {
      const [token] = match;
      return pipe(
        Option.fromUndefinedOr(match.index),
        Option.map((start): Span => ({ start, end: start + token.length })),
        Option.toArray,
      );
    }),
  );

/** Finds the package names under allowed scopes, where the owner's name may appear. */
const scopedSpans = (scopes: readonly string[], source: string): readonly Span[] => {
  if (!Arr.isReadonlyArrayNonEmpty(scopes)) {
    return [];
  }
  const names = pipe(scopes, Arr.map(escaped), Arr.join("|"));
  return spansOf(new RegExp(`(?:${names})[\\w.*/-]*`, "gu"), source);
};

/**
 * Finds where the owner's name appears outside allowed package scopes.
 * @internal
 */
export const ownerOffsets = ({
  owner,
  scopes,
  source,
}: {
  readonly owner: string;
  readonly scopes: readonly string[];
  readonly source: string;
}): readonly number[] => {
  const allowed = scopedSpans(scopes, source);
  const named = new RegExp(escaped(owner), "giu");
  const isAllowed = (start: number): boolean =>
    pipe(
      allowed,
      Arr.some((span) => span.start <= start && start < span.end),
    );
  return pipe(
    spansOf(named, source),
    Arr.filter(({ start }) => !isAllowed(start)),
    Arr.map(({ start }) => start),
  );
};

/** Lists the scopes of the package's own name and its declared dependencies. */
const scopesOf = (manifest: PackageJson): readonly string[] =>
  pipe(
    [...Option.toArray(Option.fromUndefinedOr(manifest.name)), ...namesIn(manifest, DECLARED)],
    Arr.flatMap((name) => Option.toArray(scopeOfName(name))),
    Arr.dedupe,
  );

/** Joins a manifest's description and keywords for scanning. */
const describedText = (manifest: PackageJson): string =>
  pipe([manifest.description ?? "", ...(manifest.keywords ?? [])], Arr.join("\n"));

/** Reports the owner's name in a manifest's description or keywords. */
const manifestProblems = ({
  owner,
  file,
  manifest,
}: {
  readonly owner: string;
  readonly file: string;
  readonly manifest: PackageJson;
}): readonly Problem[] =>
  pipe(
    ownerOffsets({ owner, scopes: scopesOf(manifest), source: describedText(manifest) }),
    Arr.head,
    Option.toArray,
    Arr.map((): Problem => ({
      file,
      ...positionOf("")(START),
      rule: RULE,
      message: `Its description or keywords ${messageFor(owner)}`,
    })),
  );

/** Reports the owner's name in a workspace's manifest and text files. */
const workspaceProblems = Effect.fn("workspaceProblems")(function* workspaceProblems(
  root: string,
  owner: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(directory);
  if (Option.isNone(manifest)) {
    return [];
  }
  const prefix = `${files.relative(root, directory)}${SEPARATOR}`;
  const names = yield* files.listedFiles(root);
  const listed = pipe(
    names,
    Arr.filter(
      (name) =>
        Str.startsWith(prefix)(name) &&
        TEXT_FILE.test(name) &&
        files.basename(name) !== PACKAGE_JSON_FILE &&
        files.basename(name) !== CONFIG_FILE,
    ),
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
  const scopes = scopesOf(manifest.value);
  const inText = yield* scanText(listed, ({ file }, source) =>
    pipe(
      ownerOffsets({ owner, scopes, source }),
      Arr.map((offset): Problem => ({
        file,
        ...positionOf(source)(offset),
        rule: RULE,
        message: messageFor(owner),
      })),
    ),
  );
  return [
    ...manifestProblems({
      owner,
      file: files.join(directory, PACKAGE_JSON_FILE),
      manifest: manifest.value,
    }),
    ...inText,
  ];
});

/** Lists workspace directories whose config says they work for any owner. */
const anyOwnerDirectories = Effect.fn("anyOwnerDirectories")(function* anyOwnerDirectories(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* workspaceConfigs(root);
  const configs = pipe(
    names,
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
  return yield* scanText(configs, ({ file }, source) =>
    pipe(
      Option.liftPredicate(files.dirname(file), () => ANY_OWNER.test(source)),
      Option.toArray,
    ),
  );
});

/**
 * Reports the repository owner's name in every workspace that claims to work for any owner.
 * @internal
 */
export const checkOwnerNames = Effect.fn("checkOwnerNames")(function* checkOwnerNames(
  root: string,
) {
  const origin = yield* repositoryOrigin(root);
  if (Option.isNone(origin)) {
    return [];
  }
  const directories = yield* anyOwnerDirectories(root);
  const found = yield* Effect.forEach(
    directories,
    (directory) => workspaceProblems(root, origin.value.owner, directory),
    { concurrency: 1 },
  );
  return Arr.flatten(found);
});
