import { baseName } from "@r_masseater/quinvaro";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { extname } from "pathe";
import { parse } from "vite-plus";

import {
  KeySchema,
  childrenOf,
  keyName,
  owningWorkspace,
  workspaceDirectories,
} from "#/workspace/index.ts";

import { fileProblem } from "./member-sources.ts";
import { readReadme } from "./readme-file.ts";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.deployed-readme.rule */
const RULE: RuleName = "deployed-readme";

/** @hime5 msch.deployed-readme.root-directory */
const ROOT_DIRECTORY = "";

/** @hime5 msch.deployed-readme.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.deployed-readme.missing-message */
const MISSING_MESSAGE =
  "is missing. This workspace has an Alchemy stack that serves an address, so give it a README.md that says what it is and links its URL.";

/** @hime5 msch.deployed-readme.no-url-message */
const NO_URL_MESSAGE =
  "has no https:// URL. This workspace has an Alchemy stack that serves an address, so link the URL it is served at.";

/** @hime5 msch.deployed-readme.address-keys */
const ADDRESS_KEYS = ["domain", "domains", "routes", "hostname"];

/** @hime5 msch.deployed-readme.url-key */
const URL_KEY = "url";

/** @hime5 msch.deployed-readme.stack-extensions */
const STACK_EXTENSIONS = new Set([".ts", ".mts", ".cts"]);

/** @hime5 msch.deployed-readme.whitespace */
const WHITESPACE = /\s+/u;

/** @hime5 msch.deployed-readme.start */
const START = 0;

/** @hime5 msch.deployed-readme.last */
const LAST = -1;

/** @hime5 msch.deployed-readme.url-delimiters */
const URL_END_CHARACTERS = new Set([")", ">", "]", '"', "'", "`", ","]);

const isStackFile = (file: string): boolean => {
  const base = baseName(file);
  return (
    Str.startsWith("alchemy.")(base) &&
    !Str.includes(".test.")(base) &&
    STACK_EXTENSIONS.has(extname(base))
  );
};

const isAlchemySpecifier = (specifier: string): boolean =>
  specifier === "alchemy" ||
  Str.startsWith("alchemy/")(specifier) ||
  specifier === "@alchemy.run" ||
  Str.startsWith("@alchemy.run/")(specifier);

const importsAlchemy = (program: unknown): boolean => {
  if (!Predicate.isReadonlyObject(program) || !Arr.isArray(program["body"])) {
    return false;
  }
  return pipe(
    program["body"],
    Arr.some(
      (statement) =>
        Predicate.isReadonlyObject(statement) &&
        statement["type"] === "ImportDeclaration" &&
        Predicate.isReadonlyObject(statement["source"]) &&
        Predicate.isString(statement["source"]["value"]) &&
        isAlchemySpecifier(statement["source"]["value"]),
    ),
  );
};

const hasHttpsUrl = (source: string): boolean => {
  if (!Str.includes("https://")(source)) {
    return false;
  }
  return pipe(
    Str.split(source, WHITESPACE),
    Arr.some((token) => {
      const start = Str.indexOf("https://")(token);
      if (Option.isNone(start)) {
        return false;
      }
      let candidate = Str.slice(start.value)(token);
      while (
        Str.isNonEmpty(candidate) &&
        Option.exists(Str.at(LAST)(candidate), (ch) => URL_END_CHARACTERS.has(ch))
      ) {
        candidate = Str.slice(START, LAST)(candidate);
      }
      return URL.canParse(candidate);
    }),
  );
};

const decodeKey = Schema.decodeUnknownOption(KeySchema);

const propertyNamed =
  (names: readonly string[]) =>
  (node: unknown): boolean =>
    Predicate.isReadonlyObject(node) &&
    node["type"] === "Property" &&
    pipe(
      decodeKey(node["key"]),
      Option.exists((key) => Arr.contains(names, keyName(key))),
    );

const isAddressProperty = propertyNamed(ADDRESS_KEYS);

const isUrlProperty = propertyNamed([URL_KEY]);

/** @hime5 msch.deployed-readme.returned-object */
const ReturnedObject = Schema.Struct({
  type: Schema.Literal("ReturnStatement"),
  argument: Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(Schema.Unknown),
  }),
});

const decodeReturnedObject = Schema.decodeUnknownOption(ReturnedObject);

const returnsUrl = (node: unknown): boolean =>
  pipe(
    decodeReturnedObject(node),
    Option.exists(({ argument }) => pipe(argument.properties, Arr.some(isUrlProperty))),
  );

const servesAddress = (node: unknown): boolean =>
  isAddressProperty(node) || returnsUrl(node) || pipe(childrenOf(node), Arr.some(servesAddress));

const deploysTo = Effect.fn(function* deploysTo(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  if (Option.isNone(text)) {
    return false;
  }
  const parsed = yield* Effect.promise(() => parse(file, text.value, { lang: "ts" }));
  return importsAlchemy(parsed.program) && servesAddress(parsed.program);
});

const problemIn = Effect.fn(function* problemIn(root: string, directory: string) {
  const readme = yield* readReadme({
    root,
    directory,
    rule: RULE,
    missingMessage: MISSING_MESSAGE,
  });
  return Result.match(readme, {
    onFailure: Option.some,
    onSuccess: ({ file, source }) =>
      pipe(
        Option.liftPredicate(source, (text) => !hasHttpsUrl(text)),
        Option.map(() => fileProblem({ file, rule: RULE, message: NO_URL_MESSAGE })),
      ),
  });
});

/** @internal */
export const checkDeployedReadme = Effect.fn(function* checkDeployedReadme(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const directories = yield* workspaceDirectories(root);
  const candidates = pipe(listed, Arr.filter(isStackFile));
  const deploying = yield* Effect.filter(candidates, (file) => deploysTo(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  const owners = pipe(
    deploying,
    Arr.map((file) =>
      pipe(
        owningWorkspace(directories)(files.dirname(file)),
        Option.getOrElse(() => ROOT_DIRECTORY),
      ),
    ),
    Arr.dedupe,
  );
  const found = yield* Effect.forEach(owners, (directory) => problemIn(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
