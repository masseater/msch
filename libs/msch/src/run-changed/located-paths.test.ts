import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Match, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { locatedPathsIn } from "./located-paths.ts";

/** @hime5 msch.test.located-paths.runs */
const RUNS = 400;

/** @hime5 msch.test.located-paths.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.located-paths.most-steps */
const MOST_STEPS = 3;

/** @hime5 msch.test.located-paths.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.located-paths.file */
const FILE = "/repo/libs/a/src/read.test.ts";

/** @hime5 msch.test.located-paths.own-segments */
const OWN_SEGMENTS: readonly string[] = ["repo", "libs", "a", "src"];

/** @hime5 msch.test.located-paths.elsewhere */
const ELSEWHERE = `use(path.join("../..", "b"), given.FOUND, { FOUND: 1, ROOT: name });`;

/** @hime5 msch.test.located-paths.spelling */
type Spelling =
  | "arguments"
  | "climbed"
  | "joined"
  | "sum"
  | "template"
  | "typed"
  | "url"
  | "url-on-url";

/** @hime5 msch.test.located-paths.use */
type Use =
  | "constant"
  | "cut-name"
  | "declared-only"
  | "dynamic-import"
  | "export"
  | "import"
  | "inline"
  | "re-export"
  | "root"
  | "second-path"
  | "shadowed"
  | "two-scopes"
  | "unknown-argument";

/** @hime5 msch.test.located-paths.plan */
interface Plan {
  readonly spelling: Spelling;
  readonly use: Use;
  readonly steps: readonly string[];
}

/** @hime5 msch.test.located-paths.steps */
const stepsArb = array(constantFrom("..", "b", "data.json", "表"), { maxLength: MOST_STEPS });

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const climbed = (steps: readonly string[]): string => {
  const [climbs, rest] = pipe(
    steps,
    Arr.span((step) => step === ".."),
  );
  const above = Arr.reduce(climbs, "import.meta.dirname", (inner) => `path.dirname(${inner})`);
  const quoted = pipe(
    rest,
    Arr.map((step) => `"${step}"`),
  );
  return `path.join(${Arr.join([above, ...quoted], ", ")})`;
};

const urlOnUrl = (steps: readonly string[]): string => {
  const [climbs, rest] = pipe(
    steps,
    Arr.span((step) => step === ".."),
  );
  const above = `new URL("./${Arr.join(climbs, "/")}", import.meta.url)`;
  return `fileURLToPath(new URL("./${Arr.join(rest, "/")}", ${above}))`;
};

const expressionOf = ({ spelling, steps }: Plan): string => {
  const quoted = pipe(
    steps,
    Arr.map((step) => `"${step}"`),
  );
  const whole = Arr.join(steps, "/");
  return Match.value(spelling).pipe(
    Match.when(
      "arguments",
      () => `path.join(${Arr.join(["import.meta.dirname", ...quoted], ", ")})`,
    ),
    Match.when("climbed", () => climbed(steps)),
    Match.when("joined", () => `resolve(path.dirname(import.meta.filename), "${whole}")`),
    Match.when(
      "sum",
      () => `join(import.meta.dirname, "" + ${Arr.join(['""', ...quoted], ' + "/" + ')})`,
    ),
    Match.when("template", () => `\`\${import.meta.dirname}/${whole}\``),
    Match.when("typed", () => `path.resolve((import.meta.dirname as string), "./${whole}")`),
    Match.when("url-on-url", () => urlOnUrl(steps)),
    Match.when("url", () => `fileURLToPath(new URL("./${whole}", import.meta.url))`),
    Match.exhaustive,
  );
};

const sourceOf = (plan: Plan): string => {
  const found = expressionOf(plan);
  const specifier = `"./${Arr.join(plan.steps, "/")}"`;
  return Match.value(plan.use).pipe(
    Match.when("constant", () => `const FOUND = ${found};\nread(FOUND);`),
    Match.when("cut-name", () => `read(\`\${${found}}/part-\${name}/data.json\`);`),
    Match.when("declared-only", () => `const FOUND = ${found};`),
    Match.when("dynamic-import", () => `read(await import(${specifier}));`),
    Match.when("export", () => `export const FOUND = ${found};`),
    Match.when("import", () => `import { found } from ${specifier};\nread(found);`),
    Match.when("inline", () => `read(${found});`),
    Match.when("re-export", () => `export { found } from ${specifier};`),
    Match.when("root", () => `const ROOT = ${found};\nread(path.join(ROOT, "c", "data.json"));`),
    Match.when("second-path", () => `read(join(import.meta.dirname, pick(${found})));`),
    Match.when(
      "shadowed",
      () => `const FOUND = ${found};\n{ const FOUND = pick(); read(FOUND); }\nread(FOUND);`,
    ),
    Match.when(
      "two-scopes",
      () =>
        `it(() => { const FOUND = ${found}; read(FOUND); });\nit(() => { const FOUND = join(import.meta.dirname, "other"); read(FOUND); });`,
    ),
    Match.when("unknown-argument", () => `read(join(${found}, name, "data.json"));`),
    Match.exhaustive,
  );
};

const pathAfter = (steps: readonly string[]): string => {
  const at = [...OWN_SEGMENTS];
  for (const step of steps) {
    if (step === "..") {
      at.pop();
    } else {
      at.push(step);
    }
  }
  return `/${Arr.join(at, "/")}`;
};

const pathsOf = ({ use, steps }: Plan): readonly string[] => {
  if (use === "declared-only") {
    return [];
  }
  if (use === "root") {
    return [pathAfter([...steps, "c", "data.json"])];
  }
  if (use === "second-path") {
    return Arr.dedupe([pathAfter([]), pathAfter(steps)]);
  }
  if (use === "two-scopes") {
    return Arr.dedupe([pathAfter(steps), pathAfter(["other"])]);
  }
  return [pathAfter(steps)];
};

oracleProperty({
  id: "msch.run-changed.located-paths",
  owns: [
    "src/run-changed/located-paths.ts#locatedPathsIn",
    "src/run-changed/located-parts.ts#partOf",
  ],
  law: {
    statement:
      "For any path a file builds from its own place, however it spells the steps and whatever it does with the result, the paths found are the places those steps lead to, up to the first part only known when the file runs, and nothing else in the file adds a path.",
    authority:
      "the 2026-12-25 finding that tests of mdlct, fu4 and plover read files of workspaces they do not depend on",
    limits: "Evaluated on up to 3 steps from one directory, 8 spellings and 13 uses.",
  },
  histories: {
    arbitrary: record({
      spelling: constantFrom<Spelling>(
        "arguments",
        "climbed",
        "joined",
        "sum",
        "template",
        "typed",
        "url",
        "url-on-url",
      ),
      use: constantFrom<Use>(
        "constant",
        "cut-name",
        "declared-only",
        "dynamic-import",
        "export",
        "import",
        "inline",
        "re-export",
        "root",
        "second-path",
        "shadowed",
        "two-scopes",
        "unknown-argument",
      ),
      steps: stepsArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: pathsOf,
  driver: (plan, observe) =>
    locatedPathsIn(FILE, Arr.join([sourceOf(plan), ELSEWHERE], "\n")).pipe(
      Effect.andThen((paths) =>
        Effect.sync(() => {
          observe("paths", paths);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected): Verdict =>
    differs(
      "paths",
      "the paths a file builds from its own place",
      observedAt(observations, "paths"),
      expected,
    ) ?? pass,
});
