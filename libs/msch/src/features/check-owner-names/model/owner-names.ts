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

/** @hime5 msch.owner-names.rule Rule id for a repository owner's name inside a package meant to work for any owner. */
const RULE: RuleName = "owner-name";

/** @hime5 msch.owner-names.text-file Matches source, config and Markdown files whose text is scanned for the owner's name. */
const TEXT_FILE = /\.(?:[cm]?[jt]sx?|jsonc?|md|ya?ml|toml)$/u;

/** @hime5 msch.owner-names.regex-special Characters that must be escaped to match a name literally. */
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\/]/gu;

/** @hime5 msch.owner-names.separator Path separator closing a workspace prefix when selecting its files. */
const SEPARATOR = "/";

/** @hime5 msch.owner-names.start Offset reported for findings in the manifest description. */
const START = 0;

/** @hime5 msch.owner-names.declared Manifest dependency fields whose package scopes may mention the owner legitimately. */
const DECLARED = ["dependencies", "devDependencies", "peerDependencies"] as const;

/** @hime5 msch.owner-names.config-file Workspace config file skipped while scanning, since it declares the owner opt-out. */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.owner-names.any-owner Matches the setting that marks a workspace as working for any owner. */
const ANY_OWNER = /\banyOwner:\s*true\b/u;

const escaped = (text: string): string => Str.replaceAll(REGEX_SPECIAL, String.raw`\$&`)(text);

const messageFor = (owner: string): string =>
  `names ${owner}, the owner of this repository, but msch.publish.anyOwner says this package works for any owner. Derive the value from the repository it runs in: its package.json, its git remote or its files. A package of an allowed scope is named in full, as @scope/name.`;

interface Span {
  readonly start: number;
  readonly end: number;
}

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

const scopedSpans = (scopes: readonly string[], source: string): readonly Span[] => {
  if (!Arr.isReadonlyArrayNonEmpty(scopes)) {
    return [];
  }
  const names = pipe(scopes, Arr.map(escaped), Arr.join("|"));
  return spansOf(new RegExp(`(?:${names})[\\w.*/-]*`, "gu"), source);
};

/** @internal */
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

const scopesOf = (manifest: PackageJson): readonly string[] =>
  pipe(
    [...Option.toArray(Option.fromUndefinedOr(manifest.name)), ...namesIn(manifest, DECLARED)],
    Arr.flatMap((name) => Option.toArray(scopeOfName(name))),
    Arr.dedupe,
  );

const describedText = (manifest: PackageJson): string =>
  pipe([manifest.description ?? "", ...(manifest.keywords ?? [])], Arr.join("\n"));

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

/** @internal */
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
