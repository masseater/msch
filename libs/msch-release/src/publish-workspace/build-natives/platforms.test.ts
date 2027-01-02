import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import {
  environmentOf,
  goesToNpm,
  isVersioned,
  releaseName,
  tagOf,
} from "#/publish-workspace/manifest.ts";

import { nativeFields, nativeFileOf } from "./platforms.ts";
import { buildsOf, checksOf, nativeTargetsOf } from "./runners.ts";

/** @hime5 msch.test.platforms.runs */
const RUNS = 100;

/** @hime5 msch.test.platforms.lowest */
const LOWEST = 0;

/** @hime5 msch.test.platforms.vacant */
const VACANT = 0;

/** @hime5 msch.test.platforms.os-index */
const OS_INDEX = 0;

/** @hime5 msch.test.platforms.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.platforms.cpu-index */
const CPU_INDEX = 1;

/** @hime5 msch.test.platforms.abi-index */
const ABI_INDEX = 2;

/** @hime5 msch.test.platforms.max-items */
const MAX_ITEMS = 6;

/** @hime5 msch.test.platforms.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.platforms.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.platforms.known-os */
const KNOWN_OS: readonly (readonly [string, string])[] = [
  ["linux", "ubuntu-latest"],
  ["windows", "windows-latest"],
  ["macos", "macos-latest"],
];

/** @hime5 msch.test.platforms.target-runner */
const TARGET_RUNNERS: Readonly<Record<string, string>> = {
  linux: "ubuntu-latest",
  win32: "windows-latest",
  darwin: "macos-latest",
};

/** @hime5 msch.test.platforms.abi-libc */
const ABI_LIBC: Readonly<Record<string, string>> = { gnu: "glibc", musl: "musl" };

/** @hime5 msch.test.platforms.private-mode */
type PrivateMode = "unset" | "true" | "false";

/** @hime5 msch.test.platforms.runner-entry */
interface RunnerEntry {
  readonly os: string;
  readonly runner: string;
}

/** @hime5 msch.test.platforms.native-plan */
interface NativePlan {
  readonly targets: readonly string[];
  readonly target: string;
  readonly binary: string;
  readonly version: string;
  readonly executable: boolean;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = (
  observations: readonly Observation[],
  checkpoint: string,
  expected: unknown,
): Verdict =>
  differs(checkpoint, checkpoint, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

/** @hime5 msch.test.platforms.manifest-plan-arb */
const manifestPlanArb = record({
  directory: constantFrom(".", "libs/y8", "libs/msch"),
  scope: constantFrom("", "@acme", "@scope"),
  pkg: constantFrom("y8", "example-app", "msch"),
  version: constantFrom("0.0.0", "0.1.0", "0.2.0", "1.2.0"),
  privateMode: constantFrom<PrivateMode>("unset", "true", "false"),
});

/** @hime5 msch.test.platforms.runner-plan-arb */
const runnerPlanArb = record({
  tasks: array(
    constantFrom(
      "release:linux",
      "release:windows",
      "release:macos",
      "release:check:linux",
      "release:check:windows",
      "release:check:macos",
      "release:publish",
    ),
    { minLength: LOWEST, maxLength: MAX_ITEMS },
  ),
});

/** @hime5 msch.test.platforms.native-plan-arb */
const nativePlanArb = record({
  targets: array(
    constantFrom(
      "linux-x64-gnu",
      "linux-x64-musl",
      "win32-x64-msvc",
      "darwin-arm64",
      "freebsd-x64",
    ),
    { minLength: LOWEST, maxLength: MAX_ITEMS },
  ),
  target: constantFrom("linux-x64-gnu", "linux-x64-musl", "win32-x64-msvc", "darwin-arm64"),
  binary: constantFrom("y8", "veltrion"),
  version: constantFrom("0.1.0", "1.0.0"),
  executable: boolean(),
});

const expectedTag = (directory: string, pkg: string, version: string): string => {
  if (directory === ".") {
    return `v${version}`;
  }
  return `${pkg}-v${version}`;
};

const privacyOf = (mode: PrivateMode): { readonly private?: boolean } => {
  if (mode === "true") {
    return { private: true };
  }
  if (mode === "false") {
    return { private: false };
  }
  return {};
};

const scopedName = (scope: string, pkg: string): string => {
  if (scope.length === VACANT) {
    return pkg;
  }
  return `${scope}/${pkg}`;
};

const expectedRunners = (tasks: readonly string[], prefix: string): readonly RunnerEntry[] =>
  pipe(
    KNOWN_OS,
    Arr.filter(([os]) => Arr.contains(tasks, `${prefix}${os}`)),
    Arr.map(([os, runner]): RunnerEntry => ({ os, runner })),
  );

const expectedNativeFile = (binary: string, target: string, executable: boolean): string => {
  if (!executable) {
    return `${binary}.${target}.node`;
  }
  if (Str.startsWith("win32-")(target)) {
    return `${binary}.${target}.exe`;
  }
  return `${binary}.${target}`;
};

const expectedNativeFields = (plan: NativePlan): Record<string, unknown> => {
  const parts = Str.split(plan.target, "-");
  const file = expectedNativeFile(plan.binary, plan.target, plan.executable);
  const libc = pipe(
    Arr.get(parts, ABI_INDEX),
    Option.flatMap((abi) => Rec.get(ABI_LIBC, abi)),
    Option.match({ onNone: () => ({}), onSome: (value) => ({ libc: [value] }) }),
  );
  let mainField: Record<string, string> = { main: file };
  if (plan.executable) {
    mainField = {};
  }
  return {
    name: `@r_masseater/${plan.binary}-${plan.target}`,
    version: plan.version,
    os: Option.toArray(Arr.get(parts, OS_INDEX)),
    cpu: Option.toArray(Arr.get(parts, CPU_INDEX)),
    ...libc,
    ...mainField,
    files: [file],
  };
};

oracleProperty({
  id: "msch.publish-workspace.manifest-names",
  owns: [
    "src/publish-workspace/manifest.ts#releaseName",
    "src/publish-workspace/manifest.ts#tagOf",
    "src/publish-workspace/manifest.ts#environmentOf",
    "src/publish-workspace/manifest.ts#goesToNpm",
    "src/publish-workspace/manifest.ts#isVersioned",
  ],
  law: {
    statement:
      "releaseName strips npm scope, tagOf uses bare v<version> at root and <releaseName>-v<version> elsewhere, environmentOf appends -release, goesToNpm is true unless private is true, and isVersioned is false only for 0.0.0.",
    authority: AUTHORITY,
    limits: "Evaluated on scoped and unscoped manifests across root and subdirectory workspaces.",
  },
  histories: { arbitrary: manifestPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({
    releaseName: plan.pkg,
    tag: expectedTag(plan.directory, plan.pkg, plan.version),
    environment: `${plan.pkg}-release`,
    goesToNpm: plan.privateMode !== "true",
    isVersioned: plan.version !== "0.0.0",
  }),
  driver: (plan, observe) => {
    const manifest = { name: scopedName(plan.scope, plan.pkg), version: plan.version };
    observe("releaseName", releaseName(manifest));
    observe("tag", tagOf({ directory: plan.directory, ...manifest }));
    observe("environment", environmentOf(manifest));
    observe("goesToNpm", goesToNpm(privacyOf(plan.privateMode)));
    observe("isVersioned", isVersioned(manifest));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField(observations, "releaseName", expected.releaseName),
      checkField(observations, "tag", expected.tag),
      checkField(observations, "environment", expected.environment),
      checkField(observations, "goesToNpm", expected.goesToNpm),
      checkField(observations, "isVersioned", expected.isVersioned),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.platform-runners",
  owns: [
    "src/publish-workspace/build-natives/runners.ts#buildsOf",
    "src/publish-workspace/build-natives/runners.ts#checksOf",
  ],
  law: {
    statement:
      "buildsOf and checksOf select known OS runners in canonical linux/windows/macos order matching release:<os> and release:check:<os> tasks.",
    authority: AUTHORITY,
    limits: "Evaluated on task lists of up to 6 release task names.",
  },
  histories: { arbitrary: runnerPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({
    builds: expectedRunners(plan.tasks, "release:"),
    checks: expectedRunners(plan.tasks, "release:check:"),
  }),
  driver: (plan, observe) => {
    observe("builds", [...buildsOf(plan.tasks)]);
    observe("checks", [...checksOf(plan.tasks)]);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField(observations, "builds", expected.builds),
      checkField(observations, "checks", expected.checks),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.native-packages",
  owns: [
    "src/publish-workspace/build-natives/runners.ts#nativeTargetsOf",
    "src/publish-workspace/build-natives/platforms.ts#nativeFileOf",
    "src/publish-workspace/build-natives/platforms.ts#nativeFields",
  ],
  law: {
    statement:
      "nativeTargetsOf maps known Node platform prefixes to runners and drops unknown ones; nativeFileOf chooses .node for addons and .exe/bare for executables; nativeFields emits platform metadata and omits main for executables.",
    authority: AUTHORITY,
    limits: "Evaluated on linux, win32, darwin, and unsupported freebsd target triples.",
  },
  histories: { arbitrary: nativePlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({
    targets: pipe(
      plan.targets,
      Arr.flatMap((target) =>
        pipe(
          Arr.head(Str.split(target, "-")),
          Option.flatMap((platform) => Rec.get(TARGET_RUNNERS, platform)),
          Option.map((runner) => ({ target, runner })),
          Option.toArray,
        ),
      ),
    ),
    file: expectedNativeFile(plan.binary, plan.target, plan.executable),
    fields: expectedNativeFields(plan),
  }),
  driver: (plan, observe) => {
    const pkg = {
      name: `@r_masseater/${plan.binary}`,
      version: plan.version,
      binary: plan.binary,
      target: plan.target,
      executable: plan.executable,
    };
    observe("targets", [...nativeTargetsOf(plan.targets)]);
    observe("file", nativeFileOf(pkg));
    observe("fields", nativeFields(pkg));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField(observations, "targets", expected.targets),
      checkField(observations, "file", expected.file),
      checkField(observations, "fields", expected.fields),
    ]),
});
