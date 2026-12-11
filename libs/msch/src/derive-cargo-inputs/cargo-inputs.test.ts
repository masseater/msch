import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Predicate, Schema, String as Str, pipe } from "effect";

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

const deriveObservation = Effect.fn("deriveObservation")(function* deriveObservation(plan: {
  readonly keepNotesReference: boolean;
  readonly withRootManifest: boolean;
}) {
  const baseWorkspace = yield* decodeWorkspace(FIXTURE_JSON);
  let workspace = baseWorkspace;
  if (plan.withRootManifest) {
    workspace = { ...baseWorkspace, manifest: MANIFEST };
  }
  const shell = cargoInputsOf({ workspace, directory: `${ROOT}/libs/shell`, extras: [] });
  const notes = cargoInputsOf({
    workspace,
    directory: `${ROOT}/libs/notes`,
    extras: notesExtrasFor(plan.keepNotesReference),
  });
  const app = cargoInputsOf({
    workspace,
    directory: `${ROOT}/apps/app`,
    extras: ["!src-tauri/permissions/**"],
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
