import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { baseName } from "@r_masseater/quinvaro/path";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { extname } from "pathe";
import { parse } from "rolldown/utils";

import { pluginsIn } from "#/workspace/index.ts";

/** @hime5 msch.skill-structure.rule */
const RULE: RuleName = "skill-maintainer-context";

/** @hime5 msch.skill-structure.concurrency */
const CONCURRENCY = 16;

/** @hime5 msch.skill-structure.start */
const START = 0;

/** @hime5 msch.skill-structure.markdown-extension */
const MARKDOWN = ".md";

/** @hime5 msch.skill-structure.script-extensions */
const SCRIPT_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"]);

/** @hime5 msch.skill-structure.test-extensions */
const TEST_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".mjsx",
  ".cjs",
  ".cjsx",
  ".ts",
  ".tsx",
  ".mts",
  ".mtsx",
  ".cts",
  ".ctsx",
]);

/** @hime5 msch.skill-structure.binary-extensions */
const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".pdf",
  ".woff",
  ".woff2",
]);

/** @hime5 msch.skill-structure.write-calls */
const WRITE_CALLS = new Set([
  "writeFileSync",
  "cpSync",
  "renameSync",
  "appendFileSync",
  "copyFileSync",
]);

/** @hime5 msch.skill-structure.maintainer-keywords */
const MAINTAINER_KEYWORDS: readonly string[] = [
  "メンテナンス",
  "保守",
  "更新手順",
  "再生成",
  "撮り直",
  "maintenance",
  "maintainer",
  "regenerat",
];

/** @hime5 msch.skill-structure.reason */
const REASON =
  "A distributed skill holds only what the model needs while using it, so loading it does not carry maintainer context. Turn this into something that runs on its own, such as a check, a hook or a task in the repository that owns what the skill describes. A note that only asks to be read before a change is never read.";

const problem = problemInFile(RULE);

const nodeTextOf = (node: unknown): string => {
  if (!Predicate.isReadonlyObject(node)) {
    return "";
  }
  if (Predicate.isString(node["value"])) {
    return node["value"];
  }
  if (Arr.isArray(node["children"])) {
    return pipe(node["children"], Arr.map(nodeTextOf), Arr.join(""));
  }
  return "";
};

const isMaintainerHeadingText = (headingText: string): boolean => {
  const lower = Str.toLowerCase(headingText);
  return pipe(
    MAINTAINER_KEYWORDS,
    Arr.some((keyword) => Str.includes(keyword)(lower)),
  );
};

const hasMaintainerHeadingNode = (node: unknown): boolean => {
  if (!Predicate.isReadonlyObject(node)) {
    return false;
  }
  if (node["type"] === "heading" && isMaintainerHeadingText(nodeTextOf(node))) {
    return true;
  }
  if (Arr.isArray(node["children"])) {
    return pipe(node["children"], Arr.some(hasMaintainerHeadingNode));
  }
  return false;
};

const hasMaintainerHeading = (text: string): boolean =>
  hasMaintainerHeadingNode(fromMarkdown(text));

const isProjectFile = (file: string): boolean => {
  const base = baseName(file);
  const extension = extname(base);
  if (extension === ".tsx" || extension === ".jsx") {
    return true;
  }
  if (base === PACKAGE_JSON_FILE) {
    return true;
  }
  if (Str.startsWith("tsconfig")(base) && Str.endsWith(".json")(base)) {
    return true;
  }
  return (
    (Str.startsWith("vite.config.")(base) || Str.startsWith("vitest.config.")(base)) &&
    SCRIPT_EXTENSIONS.has(extension)
  );
};

const isScriptFile = (file: string): boolean => SCRIPT_EXTENSIONS.has(extname(file));

const isTestFile = (file: string): boolean => {
  const extension = extname(file);
  if (!TEST_EXTENSIONS.has(extension)) {
    return false;
  }
  const stem = Str.slice(START, -extension.length)(file);
  return Str.endsWith(".test")(stem) || Str.endsWith(".spec")(stem);
};

const isBinaryFile = (file: string): boolean => BINARY_EXTENSIONS.has(extname(file));

const isWriteCallee = (callee: Readonly<Record<string, unknown>>): boolean => {
  if (
    callee["type"] === "Identifier" &&
    Predicate.isString(callee["name"]) &&
    WRITE_CALLS.has(callee["name"])
  ) {
    return true;
  }
  return (
    callee["type"] === "MemberExpression" &&
    callee["computed"] !== true &&
    Predicate.isReadonlyObject(callee["property"]) &&
    callee["property"]["type"] === "Identifier" &&
    Predicate.isString(callee["property"]["name"]) &&
    WRITE_CALLS.has(callee["property"]["name"])
  );
};

const hasWriteCall = (node: unknown): boolean => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.some(hasWriteCall));
  }
  if (!Predicate.isReadonlyObject(node)) {
    return false;
  }
  const { type, callee } = node;
  if (type === "CallExpression" && Predicate.isReadonlyObject(callee) && isWriteCallee(callee)) {
    return true;
  }
  return pipe(Rec.values(node), Arr.some(hasWriteCall));
};

const isSelfWritingScript = Effect.fn("isSelfWritingScript")(function* isSelfWritingScript(
  file: string,
  text: string,
) {
  if (!isScriptFile(file) || isTestFile(file) || !Str.includes("import.meta.dirname")(text)) {
    return false;
  }
  const parsed = yield* Effect.promise(() => parse(file, text, { lang: "ts" }));
  return hasWriteCall(parsed.program);
});

const signalsOf = Effect.fn("signalsOf")(function* signalsOf(file: string, text: string) {
  const selfWriting = yield* isSelfWritingScript(file, text);
  return [
    ...pipe(
      Option.liftPredicate(
        "a build project file (package.json, tsconfig, vite config or a .tsx source)",
        () => isProjectFile(file),
      ),
      Option.toArray,
    ),
    ...pipe(
      Option.liftPredicate(
        "a script that writes files next to itself, which regenerates the skill's own files",
        () => selfWriting,
      ),
      Option.toArray,
    ),
    ...pipe(
      Option.liftPredicate(
        "a heading about maintaining, regenerating or updating the skill",
        () => Str.endsWith(MARKDOWN)(file) && hasMaintainerHeading(text),
      ),
      Option.toArray,
    ),
  ];
});

const problemsIn = Effect.fn("problemsIn")(function* problemsIn(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const source = pipe(
    text,
    Option.filter(() => !isBinaryFile(file)),
  );
  const signals = yield* signalsOf(
    files.basename(file),
    Option.getOrElse(source, () => ""),
  );
  return pipe(
    signals,
    Arr.map((signal): Problem => problem(file, `is ${signal}. ${REASON}`)),
  );
});

/** @internal */
export const checkSkillStructure = Effect.fn("checkSkillStructure")(function* checkSkillStructure(
  root: string,
) {
  const plugins = yield* pluginsIn(root);
  const inside = pipe(
    plugins,
    Arr.flatMap(({ skills }) => skills),
    Arr.flatMap(({ files }) => files),
  );
  const found = yield* Effect.forEach(inside, problemsIn, { concurrency: CONCURRENCY });
  return Arr.flatten(found);
});
