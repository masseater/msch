import { PACKAGE_JSON_FILE, binEntriesOf, namesIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";

import { SELF_NAME } from "#/shared/config/index.ts";
import { scopeOfName } from "#/shared/lib/registries.ts";
import { isScannedText, listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { installedManifest, readManifest } from "#/shared/package/index.ts";
import { workspaceDirectories } from "#/shared/workspace/index.ts";

/** A package msch installs and runs for its consumers, with the commands it provides. */
export interface AppliedPackage {
  readonly name: string;
  readonly bins: readonly string[];
}

/**
 * npm scope of msch's own name, which marks the packages it may apply.
 * @hime5 msch.applied-packages.scope
 */
const SCOPE = Option.getOrElse(scopeOfName(SELF_NAME), () => SELF_NAME);

/**
 * Package keywords marking lint plugins and rules that msch loads itself.
 * @hime5 msch.applied-packages.plugin-keywords
 */
const PLUGIN_KEYWORDS = ["oxlint-plugin", "textlint-rule"] as const;

/**
 * Scoped packages msch depends on that consumers still import themselves, so they are never treated
 * as applied.
 * @hime5 msch.applied-packages.consumer-libraries
 */
const CONSUMER_LIBRARIES = ["@r_masseater/agent-effect-plugins"] as const;

/**
 * Rule name under which direct uses of packages msch already applies are reported.
 * @hime5 msch.applied-packages.rule
 */
const RULE: RuleName = "applied-package";

/**
 * pnpm workspace manifest, which is not scanned for package uses.
 * @hime5 msch.applied-packages.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * Offset used when a match has no index.
 * @hime5 msch.applied-packages.not-found
 */
const NOT_FOUND = -1;

/**
 * Path separator between a workspace directory and its files.
 * @hime5 msch.applied-packages.separator
 */
const SEPARATOR = "/";

/**
 * Tells whether msch applies a package, because it provides commands or is a lint plugin, and
 * consumers need not use it.
 * @internal
 */
export const isApplied = ({
  name,
  bins,
  keywords,
}: {
  readonly name: string;
  readonly bins: readonly string[];
  readonly keywords: readonly string[];
}): boolean =>
  !Arr.contains(CONSUMER_LIBRARIES, name) &&
  (Arr.isReadonlyArrayNonEmpty(bins) ||
    pipe(
      keywords,
      Arr.some((keyword) => Arr.contains(PLUGIN_KEYWORDS, keyword)),
    ));

/** Orders directory paths by length, to pick the innermost workspace that owns a file. */
const BY_LENGTH = Order.mapInput(Order.Number, (text: string) => text.length);

/** Escapes regex metacharacters so a package or command name matches literally. */
const escaped = (text: string): string =>
  Str.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)(text);

/** Lists the packages a manifest depends on, including dev and peer dependencies. */
const declaredNames = (manifest: PackageJson): readonly string[] =>
  namesIn(manifest, ["dependencies", "devDependencies", "peerDependencies"]);

/** Reads an installed package and keeps it when msch applies it. */
const installedPackage = Effect.fn("installedPackage")(function* installedPackage(name: string) {
  const manifest = yield* installedManifest(name, import.meta.url);
  return pipe(
    manifest,
    Option.map((found) => ({
      name,
      bins: pipe(
        binEntriesOf({ ...found, name }),
        Arr.map(([command]) => command),
      ),
      keywords: found.keywords ?? [],
    })),
    Option.filter(isApplied),
    Option.map(({ name: applied, bins }): AppliedPackage => ({ name: applied, bins })),
  );
});

/** Lists the scoped packages msch depends on and applies for its consumers. */
const appliedByMsch = Effect.fn("appliedByMsch")(function* appliedByMsch() {
  const manifest = yield* installedManifest(SELF_NAME, import.meta.url);
  const names = pipe(
    manifest,
    Option.map(({ dependencies, peerDependencies }) => [
      ...Rec.keys(dependencies ?? {}),
      ...Rec.keys(peerDependencies ?? {}),
    ]),
    Option.getOrElse((): readonly string[] => []),
    Arr.filter(Str.startsWith(SCOPE)),
  );
  const found = yield* Effect.forEach(names, installedPackage, { concurrency: 1 });
  return Arr.getSomes(found);
});

/** Reports a use of a package that msch already applies. */
const problemAt =
  (file: string, source: string) =>
  (index: number, name: string): Problem => ({
    file,
    ...positionOf(source)(index),
    rule: RULE,
    message: `msch applies ${name}. Remove this use and let msch apply it.`,
  });

/** Matches a package name used as a quoted import specifier. */
const specifierPattern = ({ name }: AppliedPackage): RegExp =>
  new RegExp(`["'\`]${escaped(name)}(?=["'\`/])`, "gu");

/** Matches a package command written as a standalone word in a script. */
const binPattern = (bin: string): RegExp =>
  new RegExp(`(?<![\\w./@:-])${escaped(bin)}(?=[ \\t"'\`]|$)`, "gmu");

/** Reports each import or command of an applied package in a source file. */
const usesIn =
  (applied: readonly AppliedPackage[]) =>
  ({ file }: Listed, source: string): readonly Problem[] =>
    pipe(
      applied,
      Arr.flatMap((entry) =>
        pipe(
          [specifierPattern(entry), ...pipe(entry.bins, Arr.map(binPattern))],
          Arr.flatMap((pattern) => Arr.fromIterable(Str.matchAll(pattern)(source))),
          Arr.map((found) => problemAt(file, source)(found.index ?? NOT_FOUND, entry.name)),
        ),
      ),
    );

/** Finds the innermost workspace directory that holds a file. */
const ownerOf =
  (directories: readonly string[]) =>
  (name: string): string =>
    pipe(
      directories,
      Arr.filter(
        (directory) => directory === "" || Str.startsWith(`${directory}${SEPARATOR}`)(name),
      ),
      Arr.match({ onEmpty: () => "", onNonEmpty: Arr.max(BY_LENGTH) }),
    );

/**
 * Tells whether a listed file is scanned for uses, leaving out manifests and the workspace file.
 */
const isScannedSource = (entry: Listed): boolean =>
  isScannedText(entry) &&
  !Str.endsWith(PACKAGE_JSON_FILE)(entry.name) &&
  entry.name !== WORKSPACE_FILE;

/** Finds the workspaces that depend on msch. */
const consumersIn = Effect.fn("consumersIn")(function* consumersIn(
  root: string,
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  return yield* pipe(
    directories,
    Effect.filter((directory) =>
      readManifest(files.join(root, directory)).pipe(
        Effect.map(
          Option.exists(
            (manifest) =>
              manifest.name !== SELF_NAME && Arr.contains(declaredNames(manifest), SELF_NAME),
          ),
        ),
      ),
    ),
  );
});

/** Reports dependencies on applied packages in a consumer's manifest. */
const manifestUses = Effect.fn("manifestUses")(function* manifestUses(
  root: string,
  appliedNames: readonly string[],
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, PACKAGE_JSON_FILE);
  const text = yield* files.readFile(file);
  const manifest = yield* readManifest(files.join(root, directory));
  return pipe(
    Option.all({ source: text, declared: manifest }),
    Option.match({
      onNone: (): readonly Problem[] => [],
      onSome: ({ source, declared }) =>
        pipe(
          declaredNames(declared),
          Arr.filter((name) => Arr.contains(appliedNames, name)),
          Arr.flatMap((name) =>
            pipe(
              Str.indexOf(`"${name}"`)(source),
              Option.map((index) => problemAt(file, source)(index, name)),
              Option.toArray,
            ),
          ),
        ),
    }),
  );
});

/**
 * What the source scan needs: the root, the applied packages, the workspaces and which of them
 * consume msch.
 */
interface Scope {
  readonly root: string;
  readonly applied: readonly AppliedPackage[];
  readonly directories: readonly string[];
  readonly consumers: readonly string[];
}

/** Reports imports and commands of applied packages in the files of consuming workspaces. */
const sourceUses = Effect.fn("sourceUses")(function* sourceUses({
  root,
  applied,
  directories,
  consumers,
}: Scope) {
  const owner = ownerOf(directories);
  const listed = yield* listedFiles(root);
  const sources = pipe(
    listed,
    Arr.filter((entry) => isScannedSource(entry) && Arr.contains(consumers, owner(entry.name))),
  );
  return yield* scanText(sources, usesIn(applied));
});

/**
 * Reports where consumers of msch declare or use a package that msch already applies.
 * @internal
 */
export const appliedPackageProblems = Effect.fn("appliedPackageProblems")(
  function* appliedPackageProblems(root: string, applied: readonly AppliedPackage[]) {
    if (!Arr.isReadonlyArrayNonEmpty(applied)) {
      return [];
    }
    const workspaces = yield* workspaceDirectories(root);
    const directories = ["", ...workspaces];
    const consumers = yield* consumersIn(root, directories);
    const appliedNames = pipe(
      applied,
      Arr.map(({ name }) => name),
    );
    const manifestProblems = yield* Effect.forEach(
      consumers,
      (directory) => manifestUses(root, appliedNames, directory),
      {
        concurrency: 1,
      },
    );
    const sourceProblems = yield* sourceUses({ root, applied, directories, consumers });
    return [...Arr.flatten(manifestProblems), ...sourceProblems];
  },
);

/**
 * Reports consumer dependencies and uses that duplicate packages msch applies.
 * @internal
 */
export const checkAppliedPackages = Effect.fn("checkAppliedPackages")(
  function* checkAppliedPackages(root: string) {
    const applied = yield* appliedByMsch();
    return yield* appliedPackageProblems(root, applied);
  },
);
