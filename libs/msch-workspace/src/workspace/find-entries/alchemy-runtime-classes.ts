import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { parseScript } from "#/parse-script/index.ts";
import { childrenOf } from "#/workspace/config-literal.ts";

import { scriptFilesIn } from "./deploy-entries.ts";

/** @hime5 msch.alchemy-runtime-classes.module */
const CLOUDFLARE_MODULE = "@alchemy.run/cloudflare";

/** @hime5 msch.alchemy-runtime-classes.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.alchemy-runtime-classes.name-node */
const NameNode = Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String });

/** @hime5 msch.alchemy-runtime-classes.member-node */
const MemberNode = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  object: NameNode,
  property: NameNode,
});

/** @hime5 msch.alchemy-runtime-classes.head-node */
const HeadNode = Schema.Union([NameNode, MemberNode]);

/** @hime5 msch.alchemy-runtime-classes.constructor-call */
const ConstructorCall = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: HeadNode,
});

/** @hime5 msch.alchemy-runtime-classes.class-node */
const ClassNode = Schema.Struct({
  type: Schema.Literals(["ClassDeclaration", "ClassExpression"]),
  superClass: Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: ConstructorCall,
  }),
});

const decodeClass = Schema.decodeUnknownOption(ClassNode);

/** @hime5 msch.alchemy-runtime-classes.bindings */
interface Bindings {
  readonly named: readonly string[];
  readonly namespaces: readonly string[];
}

type StaticImports = Effect.Success<ReturnType<typeof parseScript>>["module"]["staticImports"];

const bindingsOf = (imports: Readonly<StaticImports>): Bindings => {
  const entries = pipe(
    imports,
    Arr.filter((entry) => entry.moduleRequest.value === CLOUDFLARE_MODULE),
    Arr.flatMap((entry) => entry.entries),
    Arr.filter((entry) => !entry.isType),
  );
  return {
    named: pipe(
      entries,
      Arr.filter((entry) => entry.importName.kind === "Name"),
      Arr.map((entry) => entry.localName.value),
    ),
    namespaces: pipe(
      entries,
      Arr.filter((entry) => entry.importName.kind === "NamespaceObject"),
      Arr.map((entry) => entry.localName.value),
    ),
  };
};

const declaresRuntimeClass = (bindings: Bindings): ((node: unknown) => boolean) => {
  const isBound = (head: typeof HeadNode.Type): boolean => {
    if (head.type === "Identifier") {
      return Arr.contains(bindings.named, head.name);
    }
    return Arr.contains(bindings.namespaces, head.object.name);
  };
  const isRuntimeClass = (node: unknown): boolean =>
    pipe(
      decodeClass(node),
      Option.exists(({ superClass }) => isBound(superClass.callee.callee)),
    );
  const visit = (node: unknown): boolean =>
    isRuntimeClass(node) || pipe(childrenOf(node), Arr.some(visit));
  return visit;
};

const declaresIn = Effect.fn(function* declaresIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  if (Option.isNone(text) || !Str.includes(CLOUDFLARE_MODULE)(text.value)) {
    return false;
  }
  const parsed = yield* parseScript(file, text.value).pipe(Effect.orDie);
  const bindings = bindingsOf(parsed.module.staticImports);
  if (Arr.isReadonlyArrayEmpty(bindings.named) && Arr.isReadonlyArrayEmpty(bindings.namespaces)) {
    return false;
  }
  return declaresRuntimeClass(bindings)(parsed.program);
});

export const alchemyRuntimeClasses = Effect.fn(function* alchemyRuntimeClasses(root: string) {
  const candidates = yield* scriptFilesIn(root);
  const declaring = yield* Effect.forEach(
    candidates,
    (file) => declaresIn(root, file).pipe(Effect.map((found) => ({ file, found }))),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    declaring,
    Arr.filter(({ found }) => found),
    Arr.map(({ file }) => file),
  );
});
