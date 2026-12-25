import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { subarray } from "fast-check";
import { join } from "pathe";

import { cargoInputsOf } from "./cargo-inputs.ts";
import type { CargoInput } from "./cargo-inputs.ts";
import { CargoWorkspaceSchema } from "./cargo-metadata.ts";

/** @hime5 msch.test.cargo-inputs.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.cargo-inputs.root */
const ROOT = "/repo";

/** @hime5 msch.test.cargo-inputs.registry */
const REGISTRY = "registry+https://github.com/rust-lang/crates.io-index";

/** @hime5 msch.test.cargo-inputs.shell */
const SHELL = `path+file://${ROOT}/libs/shell#shell@0.0.0`;

/** @hime5 msch.test.cargo-inputs.notes */
const NOTES = `path+file://${ROOT}/libs/notes#notes@0.0.0`;

/** @hime5 msch.test.cargo-inputs.app */
const APP = `path+file://${ROOT}/apps/app/src-tauri#app@0.0.0`;

/** @hime5 msch.test.cargo-inputs.serde */
const SERDE = `${REGISTRY}#serde@1.0.0`;

/** @hime5 msch.test.cargo-inputs.tauri */
const TAURI = `${REGISTRY}#tauri@2.0.0`;

/** @hime5 msch.test.cargo-inputs.manifest */
const MANIFEST = `{"workspace":{"resolver":"3","members":["libs/shell"],"exclude":["patches"]},"profile":{"dev":{"debug":0,"package":{"serde":{"opt-level":3},"tauri@2.0.0":{"opt-level":3},"*":{"debug":1}}}}}`;

/** @hime5 msch.test.cargo-inputs.notes-manifest */
const NOTES_MANIFEST = `{"workspace":{"resolver":"3"},"profile":{"dev":{"debug":0,"package":{"serde":{"opt-level":3},"*":{"debug":1}}}}}`;

/** @hime5 msch.test.cargo-inputs.enumerated-plans */
const PLANS = [
  { keepNotesReference: false, withRootManifest: false },
  { keepNotesReference: false, withRootManifest: true },
  { keepNotesReference: true, withRootManifest: false },
  { keepNotesReference: true, withRootManifest: true },
] as const;

/** @hime5 msch.test.cargo-inputs.fixture-json */
const FIXTURE_JSON = `{
  "metadata": {
    "packages": [
      { "id": "${SHELL}", "name": "shell", "manifest_path": "${ROOT}/libs/shell/Cargo.toml", "source": null },
      { "id": "${NOTES}", "name": "notes", "manifest_path": "${ROOT}/libs/notes/Cargo.toml", "source": null },
      { "id": "${APP}", "name": "app", "manifest_path": "${ROOT}/apps/app/src-tauri/Cargo.toml", "source": null },
      { "id": "${SERDE}", "name": "serde", "manifest_path": "${ROOT}/.pnpm/crates/serde-1.0.0/Cargo.toml", "source": "${REGISTRY}" },
      { "id": "${TAURI}", "name": "tauri", "manifest_path": "${ROOT}/.pnpm/crates/tauri-2.0.0/Cargo.toml", "source": "${REGISTRY}" }
    ],
    "resolve": {
      "nodes": [
        { "id": "${SHELL}", "deps": [{ "pkg": "${SERDE}" }] },
        { "id": "${NOTES}", "deps": [{ "pkg": "${SHELL}" }] },
        { "id": "${APP}", "deps": [{ "pkg": "${NOTES}" }, { "pkg": "${TAURI}" }] },
        { "id": "${SERDE}", "deps": [] },
        { "id": "${TAURI}", "deps": [{ "pkg": "${SERDE}" }] }
      ]
    },
    "workspace_members": ["${SHELL}", "${NOTES}", "${APP}"],
    "workspace_root": "${ROOT}"
  },
  "manifest": "{}",
  "ignored": [
    { "pattern": "!.pnpm", "base": "workspace" },
    { "pattern": "!**/.cache", "base": "workspace" },
    { "pattern": "!apps/app/src-tauri/gen", "base": "workspace" },
    { "pattern": "!apps/other/out", "base": "workspace" },
    { "pattern": "!libs/notes/reference", "base": "workspace" }
  ]
}`;

/** @hime5 msch.test.cargo-inputs.layouts */
const LAYOUTS = [
  { crate: `${ROOT}/libs/member`, helper: `${ROOT}/libs/helper`, asked: "libs/member" },
  { crate: ROOT, helper: `${ROOT}/libs/helper`, asked: "." },
  { crate: `${ROOT}/libs/member`, helper: "/elsewhere/helper", asked: "libs/member" },
  { crate: `${ROOT}/libs/member`, helper: `${ROOT}/libs/helper`, asked: "libs/renamed" },
] as const;

type Layout = (typeof LAYOUTS)[number];

/** @hime5 msch.test.cargo-inputs.libs */
const LIBS = "libs/";

/** @hime5 msch.test.cargo-inputs.settings-in-libs */
const SETTINGS_IN_LIBS = [
  "libs/.cargo/**",
  "libs/.clippy.toml",
  "libs/.rustfmt.toml",
  "libs/clippy.toml",
  "libs/rust-toolchain",
  "libs/rust-toolchain.toml",
  "libs/rustfmt.toml",
] as const;

/** @hime5 msch.test.cargo-inputs.runner-settings */
const RUNNER_SETTINGS = ".config/nextest.toml";

/** @hime5 msch.test.cargo-inputs.depths */
const DEPTHS = [
  { crate: "member", helper: "helper", above: [""] },
  { crate: "libs/member", helper: "libs/helper", above: ["", LIBS] },
  { crate: "apps/app/src-tauri", helper: "apps/app/helper", above: ["", "apps/", "apps/app/"] },
] as const;

type Depth = (typeof DEPTHS)[number];

/** @hime5 msch.test.cargo-inputs.runs */
const RUNS = 100;

/** @hime5 msch.test.cargo-inputs.hidden-by */
const HIDDEN_BY = {
  "libs/member/AGENTS.md": "!libs/member/AGENTS.md",
  "libs/member/dist/table.bin": "!libs/member/**/dist/**",
  "libs/member/node_modules/data/table.json": "!libs/member/**/node_modules/**",
  "libs/member/tests/fixtures/sample.ts": "!libs/member/**/*.ts",
  "libs/member/tests/fixtures/view.tsx": "!libs/member/**/*.tsx",
  "libs/member/tsconfig.build.json": "!libs/member/tsconfig*.json",
} as const;

/** @hime5 msch.test.cargo-inputs.hides-none */
const HIDES_NONE = "!libs/helper/**/*.ts";

type Requestable = keyof typeof HIDDEN_BY;

const REQUESTABLE = Rec.keys(HIDDEN_BY);

/** @hime5 msch.test.cargo-inputs.crates */
interface Crates {
  readonly crate: string;
  readonly helper: string;
}

const layoutJson = ({ crate, helper }: Crates): string => `{
  "metadata": {
    "packages": [
      { "id": "member", "name": "member", "manifest_path": "${crate}/Cargo.toml", "source": null },
      { "id": "helper", "name": "helper", "manifest_path": "${helper}/Cargo.toml", "source": null }
    ],
    "resolve": {
      "nodes": [{ "id": "member", "deps": [{ "pkg": "helper" }] }, { "id": "helper", "deps": [] }]
    },
    "workspace_members": ["member"],
    "workspace_root": "${ROOT}"
  },
  "manifest": "{}",
  "ignored": []
}`;

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

const patternsOf = (inputs: readonly CargoInput[]): readonly string[] =>
  pipe(
    inputs,
    Arr.filter(
      (input): input is Extract<CargoInput, { readonly pattern: string }> => "pattern" in input,
    ),
    Arr.map(({ pattern }) => pattern),
    Arr.filter(Predicate.isString),
  );

const decodeWorkspace = Schema.decodeUnknownEffect(Schema.fromJsonString(CargoWorkspaceSchema));

const notesExtrasFor = (keepNotesReference: boolean): readonly string[] => {
  if (keepNotesReference) {
    return ["reference/**"];
  }
  return [];
};

const expectedNotesClosureFor = (withRootManifest: boolean): string => {
  if (withRootManifest) {
    return `${SERDE}\n${NOTES_MANIFEST}`;
  }
  return `${SERDE}\n{}`;
};

const summarizeCargoOutputs = ({
  shell,
  notes,
  app,
}: {
  readonly shell: ReturnType<typeof cargoInputsOf>;
  readonly notes: ReturnType<typeof cargoInputsOf>;
  readonly app: ReturnType<typeof cargoInputsOf>;
}): Readonly<Record<string, unknown>> => {
  const shellPatterns = patternsOf(shell.inputs);
  const notesPatterns = patternsOf(notes.inputs);
  const appPatterns = patternsOf(app.inputs);
  return {
    shellHasNotesDependent: Arr.contains(shellPatterns, "libs/notes/**"),
    notesHasNotesDir: Arr.contains(notesPatterns, "libs/notes/**"),
    notesHasShellDir: Arr.contains(notesPatterns, "libs/shell/**"),
    notesExcludesShellTs: Arr.contains(notesPatterns, "!libs/shell/**/*.ts"),
    notesExcludesShellAgents: Arr.contains(notesPatterns, "!libs/shell/AGENTS.md"),
    notesExcludesShellMd: Arr.contains(notesPatterns, "!libs/shell/**/*.md"),
    notesReferenceExcluded: Arr.contains(notesPatterns, "!libs/notes/reference"),
    notesReferenceRequested: Arr.contains(notesPatterns, "libs/notes/reference/**"),
    notesClosure: notes.closure,
    appHasTauriDir: Arr.contains(appPatterns, "apps/app/src-tauri/**"),
    appExcludesTauriGen: Arr.contains(appPatterns, "!apps/app/src-tauri/gen"),
    appExcludesTauriPerms: Arr.contains(appPatterns, "!apps/app/src-tauri/permissions/**"),
    appHasUnrelatedIgnore: Arr.contains(appPatterns, "!apps/other/out"),
    appHasPnpmIgnore: Arr.contains(appPatterns, "!.pnpm"),
    appClosureHasRegistryDeps: Str.startsWith(`${SERDE}\n${TAURI}\n`)(app.closure),
    notesHasRootCargoToml: Arr.contains(notesPatterns, "Cargo.toml"),
  };
};

const deriveObservation = Effect.fn(function* deriveObservation(plan: {
  readonly keepNotesReference: boolean;
  readonly withRootManifest: boolean;
}) {
  const baseWorkspace = yield* decodeWorkspace(FIXTURE_JSON);
  let workspace = baseWorkspace;
  if (plan.withRootManifest) {
    workspace = { ...baseWorkspace, manifest: MANIFEST };
  }
  const shell = cargoInputsOf({
    workspace,
    directory: `${ROOT}/libs/shell`,
    extras: [],
    requested: [],
  });
  const notes = cargoInputsOf({
    workspace,
    directory: `${ROOT}/libs/notes`,
    extras: notesExtrasFor(plan.keepNotesReference),
    requested: [],
  });
  const app = cargoInputsOf({
    workspace,
    directory: `${ROOT}/apps/app`,
    extras: ["!src-tauri/permissions/**"],
    requested: [],
  });
  return summarizeCargoOutputs({ shell, notes, app });
});

oracleProperty({
  id: "msch.cargo-inputs.dependency-closure-and-exclusions",
  owns: ["src/derive-cargo-inputs/cargo-inputs.ts#cargoInputsOf"],
  law: {
    statement:
      "cargoInputsOf keys each crate directory strictly on its transitive path dependencies and registry closure, excludes Node workspace files and unrelated dependents, filters ignored directories to the closure unless requested by extras, and strips member lists and unrelated crate profiles from the root manifest.",
    authority: AUTHORITY,
    limits:
      "Exhaustively enumerated across the 4 extras and root-manifest states on a 3-crate Cargo workspace DAG (app -> notes -> shell).",
  },
  histories: {
    enumerated: PLANS,
  },
  model: (plan) => ({
    shellHasNotesDependent: false,
    notesHasNotesDir: true,
    notesHasShellDir: true,
    notesExcludesShellTs: true,
    notesExcludesShellAgents: true,
    notesExcludesShellMd: false,
    notesReferenceExcluded: !plan.keepNotesReference,
    notesReferenceRequested: plan.keepNotesReference,
    notesClosure: expectedNotesClosureFor(plan.withRootManifest),
    appHasTauriDir: true,
    appExcludesTauriGen: true,
    appExcludesTauriPerms: true,
    appHasUnrelatedIgnore: false,
    appHasPnpmIgnore: false,
    appClosureHasRegistryDeps: true,
    notesHasRootCargoToml: false,
  }),
  driver: (plan, observe) =>
    Effect.runPromise(
      deriveObservation(plan).pipe(
        Effect.flatMap((result) =>
          Effect.sync(() => {
            observe("result", result);
          }),
        ),
      ),
    ),
  check: (_plan, observations, expected) =>
    checkResult(observations, "cargo input derivation closure and exclusions", expected),
});

const layoutObservation = Effect.fn(function* layoutObservation(layout: Layout) {
  const workspace = yield* decodeWorkspace(layoutJson(layout));
  const { inputs } = cargoInputsOf({
    workspace,
    directory: join(ROOT, layout.asked),
    extras: [],
    requested: [],
  });
  return {
    tracksEveryRead: pipe(
      inputs,
      Arr.some((input) => "auto" in input),
    ),
    buildOutput: pipe(patternsOf(inputs), Arr.filter(Str.startsWith("!target"))),
    crateDirectories: pipe(
      patternsOf(inputs),
      Arr.filter((pattern) => Str.startsWith("libs/")(pattern) && Str.endsWith("/**")(pattern)),
      Arr.filter((pattern) => !Str.endsWith("/.cargo/**")(pattern)),
    ),
  };
});

oracleProperty({
  id: "msch.cargo-inputs.no-crate-left-out",
  owns: ["src/derive-cargo-inputs/cargo-inputs.ts#cargoInputsOf"],
  law: {
    statement:
      "cargoInputsOf names the directory of every local crate that the directory's crates build on, or tracks every file that the task reads outside the directory that cargo builds into. A crate at the root of the cargo workspace, a crate outside it and a directory without a crate have no such name.",
    authority: AUTHORITY,
    limits: "Enumerated over one crate with one path dependency in four places.",
  },
  histories: { enumerated: LAYOUTS },
  model: ({ crate, helper, asked }) => {
    const named = crate === `${ROOT}/${asked}` && Str.startsWith(`${ROOT}/`)(helper);
    if (named) {
      return {
        tracksEveryRead: false,
        buildOutput: [],
        crateDirectories: ["libs/helper/**", "libs/member/**"],
      };
    }
    return { tracksEveryRead: true, buildOutput: ["!target/**"], crateDirectories: [] };
  },
  driver: (layout, observe) =>
    Effect.runPromise(
      layoutObservation(layout).pipe(
        Effect.flatMap((result) =>
          Effect.sync(() => {
            observe("result", result);
          }),
        ),
      ),
    ),
  check: (_layout, observations, expected) =>
    checkResult(observations, "no crate is left out of the inputs", expected),
});

const settingsObservation = Effect.fn(function* settingsObservation({ crate, helper }: Depth) {
  const workspace = yield* decodeWorkspace(
    layoutJson({ crate: join(ROOT, crate), helper: join(ROOT, helper) }),
  );
  const { inputs, closureFile } = cargoInputsOf({
    workspace,
    directory: join(ROOT, crate),
    extras: [],
    requested: [],
  });
  const settings = pipe(
    patternsOf(inputs),
    Arr.filter((pattern) => !Str.startsWith("!")(pattern)),
    Arr.difference([`${crate}/**`, `${helper}/**`, closureFile]),
  );
  return Arr.sort(settings, Str.Order);
});

oracleProperty({
  id: "msch.cargo-inputs.settings-above-the-crates",
  owns: ["src/derive-cargo-inputs/cargo-inputs.ts#cargoInputsOf"],
  law: {
    statement:
      "cargoInputsOf names the settings of rustup, Cargo, Clippy and rustfmt in every directory above a crate, because each of these programs looks there, and the settings of cargo-nextest at the root of the cargo workspace.",
    authority: AUTHORITY,
    limits:
      "Enumerated over crates one, two and three directories deep. Settings above the repository and in the home directory are not named.",
  },
  histories: { enumerated: DEPTHS },
  model: ({ above }) => {
    const settings = pipe(
      above,
      Arr.flatMap((directory) => pipe(SETTINGS_IN_LIBS, Arr.map(Str.replace(LIBS, directory)))),
    );
    return Arr.sort([RUNNER_SETTINGS, ...settings], Str.Order);
  },
  driver: (depth, observe) =>
    Effect.runPromise(
      settingsObservation(depth).pipe(
        Effect.flatMap((result) =>
          Effect.sync(() => {
            observe("result", result);
          }),
        ),
      ),
    ),
  check: (_depth, observations, expected) =>
    checkResult(observations, "every settings file above a crate is an input", expected),
});

const exclusionsObservation = Effect.fn(function* exclusionsObservation(
  requested: readonly Requestable[],
) {
  const workspace = yield* decodeWorkspace(
    layoutJson({ crate: join(ROOT, "libs/member"), helper: join(ROOT, "libs/helper") }),
  );
  const { inputs } = cargoInputsOf({
    workspace,
    directory: join(ROOT, "libs/member"),
    extras: ["requested/**"],
    requested,
  });
  return Arr.intersection([...Rec.values(HIDDEN_BY), HIDES_NONE], patternsOf(inputs));
});

oracleProperty({
  id: "msch.cargo-inputs.requested-files-count",
  owns: ["src/derive-cargo-inputs/cargo-inputs.ts#cargoInputsOf"],
  law: {
    statement:
      "cargoInputsOf hides no file that the extras name, because an exclusion of Vite Task wins over every pattern that includes the file: it drops the exclusions that hide such a file and keeps the others.",
    authority:
      "the 2026-12-25 finding that extras in dist, or scripts named by extras, were no input and nothing said so",
    limits:
      "Evaluated on one crate with one path dependency and any subset of six files that one exclusion each hides.",
  },
  histories: { arbitrary: subarray(REQUESTABLE), runs: RUNS, fixedSeeds: [RUNS] },
  model: (requested) => {
    const dropped = pipe(
      requested,
      Arr.map((file) => HIDDEN_BY[file]),
    );
    return Arr.difference([...Rec.values(HIDDEN_BY), HIDES_NONE], dropped);
  },
  driver: (requested, observe) =>
    Effect.runPromise(
      exclusionsObservation(requested).pipe(
        Effect.flatMap((result) =>
          Effect.sync(() => {
            observe("result", result);
          }),
        ),
      ),
    ),
  check: (_requested, observations, expected) =>
    checkResult(observations, "no requested file is hidden", expected),
});
