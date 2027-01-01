import { findWorkspaceProjectsNoCheck } from "@pnpm/workspace.projects-reader";
import { readWorkspaceManifest } from "@pnpm/workspace.workspace-manifest-reader";
import { DEPENDENCY_SECTIONS, PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import type { namesIn } from "@r_masseater/pnpm-files";
import { toolFailed } from "@r_masseater/vpa";
import type { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

type ToolError = ReturnType<typeof checksFailed>;

type DependencySection = Parameters<typeof namesIn>[1][number];

/**
 * @hime5 msch.declared-dependencies.dependency-field
 * @internal
 */
export type DependencyField = DependencySection;

/**
 * @hime5 msch.declared-dependencies.dependency
 * @internal
 */
export interface Dependency {
  readonly manifest: string;
  readonly field: DependencyField;
  readonly name: string;
  readonly specifier: string;
}

/** @hime5 msch.dependencies.declared-map */
type DeclaredDependencies = Readonly<
  Partial<Record<DependencyField, Readonly<Record<string, string>>>>
>;

/** @hime5 msch.declared-dependencies.listed-manifest */
interface ListedManifest {
  readonly file: string;
  readonly dependencies: readonly Dependency[];
}

/** @hime5 msch.declared-dependencies.root */
const ROOT = ".";

/** @hime5 msch.declared-dependencies.manifest-ending */
const MANIFEST_ENDING = `/${PACKAGE_JSON_FILE}`;

/** @internal */
export const workspaceOf = ({ manifest }: Dependency): string => {
  if (manifest === PACKAGE_JSON_FILE) {
    return ROOT;
  }
  return Str.replace(MANIFEST_ENDING, "")(manifest);
};

const pnpm = <Value>(read: () => PromiseLike<Value>): Effect.Effect<Value, ToolError> =>
  Effect.tryPromise({ try: read, catch: toolFailed("pnpm") });

const byFile = Order.mapInput(Str.Order, ({ file }: ListedManifest) => file);

const manifestIn = (directory: string): string =>
  pipe(
    Option.liftPredicate(directory, Str.isNonEmpty),
    Option.map((own) => `${own}/${PACKAGE_JSON_FILE}`),
    Option.getOrElse(() => PACKAGE_JSON_FILE),
  );

const dependenciesIn = (file: string, declared: DeclaredDependencies): readonly Dependency[] =>
  pipe(
    DEPENDENCY_SECTIONS,
    Arr.flatMap((field) => {
      const entries = Option.fromUndefinedOr(declared[field]).pipe(
        Option.getOrElse(() => ({})),
        Rec.toEntries,
      );
      return pipe(
        entries,
        Arr.map(([name, specifier]): Dependency => ({ manifest: file, field, name, specifier })),
      );
    }),
  );

/** @internal */
export const listDependencies = (
  root: string,
): Effect.Effect<readonly Dependency[], ToolError, Path.Path> =>
  Effect.gen(function* list() {
    const path = yield* Path.Path;
    const workspace = yield* pnpm(() => readWorkspaceManifest(root));
    const patterns = pipe(
      Option.fromUndefinedOr(workspace),
      Option.flatMap(({ packages }) => Option.fromNullishOr(packages)),
      Option.getOrElse((): string[] => []),
    );
    const projects = yield* pnpm(() => findWorkspaceProjectsNoCheck(root, { patterns }));
    const listed = pipe(
      projects,
      Arr.map(({ rootDir, manifest }): ListedManifest => {
        const file = manifestIn(path.relative(root, rootDir));
        return { file, dependencies: dependenciesIn(file, manifest) };
      }),
    );
    return pipe(
      Arr.sort(listed, byFile),
      Arr.flatMap(({ dependencies }) => dependencies),
    );
  });
