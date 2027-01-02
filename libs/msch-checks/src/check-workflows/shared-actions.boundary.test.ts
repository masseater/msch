import { expect, layer } from "@effect/vitest";
import { groupOf } from "@r_masseater/quinvaro";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, FileSystem, Layer, Path, Schema, String as Str, pipe } from "effect";

import { ACTIONS_REF, ACTIONS_REPOSITORY } from "./shared-actions.ts";

/** @hime5 msch.test.shared-actions.settings-file */
const SETTINGS_FILE = new URL("../../../../renovate.json", import.meta.url);

/** @hime5 msch.test.shared-actions.pin-file */
const PIN_FILE = new URL("../../shared-actions.json", import.meta.url);

/** @hime5 msch.test.shared-actions.read-concurrency */
const READ_CONCURRENCY = 4;

/** @hime5 msch.test.shared-actions.texts */
const Texts = Schema.Array(Schema.String);

/** @hime5 msch.test.shared-actions.optional-text */
const OptionalText = Schema.optionalKey(Schema.String);

/** @hime5 msch.test.shared-actions.manager */
const Manager = Schema.Struct({
  managerFilePatterns: Texts,
  matchStrings: Texts,
  datasourceTemplate: Schema.String,
  packageNameTemplate: OptionalText,
  currentValueTemplate: OptionalText,
});

/** @hime5 msch.test.shared-actions.settings */
const Settings = Schema.Struct({ customManagers: Schema.Array(Manager) });

/** @hime5 msch.test.shared-actions.slash */
const SLASH = "/".length;

const patternOf = (written: string): RegExp =>
  new RegExp(pipe(written, Str.slice(SLASH, -SLASH)), "u");

const digestOf = groupOf("currentDigest");

const digestsIn = (text: string, matchStrings: readonly string[]): readonly string[] =>
  pipe(
    matchStrings,
    Arr.map((written) => digestOf(new RegExp(written, "u").exec(text))),
    Arr.getSomes,
  );

const findsIn = (text: string, matchStrings: readonly string[]): boolean =>
  pipe(
    matchStrings,
    Arr.some((written) => new RegExp(written, "u").test(text)),
  );

/** @hime5 msch.test.shared-actions.raises-the-pin */
const raisesThePin = Effect.gen(function* raiseThePin() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const settings = yield* path.fromFileUrl(SETTINGS_FILE);
  const pin = yield* path.fromFileUrl(PIN_FILE);
  const written = yield* fs.readFileString(settings);
  const { customManagers } = yield* Schema.decodeEffect(Schema.fromJsonString(Settings))(written);
  const text = yield* fs.readFileString(pin);
  const file = path.relative(path.dirname(settings), pin);
  const raising = pipe(
    customManagers,
    Arr.filter(({ managerFilePatterns }) =>
      pipe(
        managerFilePatterns,
        Arr.some((pattern) => patternOf(pattern).test(file)),
      ),
    ),
    Arr.map((manager) => ({
      digests: digestsIn(text, manager.matchStrings),
      datasource: manager.datasourceTemplate,
      repository: manager.packageNameTemplate,
      branch: manager.currentValueTemplate,
    })),
  );

  expect(raising).toStrictEqual([
    {
      digests: [ACTIONS_REF],
      datasource: "git-refs",
      repository: `https://github.com/${ACTIONS_REPOSITORY}`,
      branch: "main",
    },
  ]);
});

/** @hime5 msch.test.shared-actions.finds-each-pin */
const findsEachPin = Effect.gen(function* findsEachPin() {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  const path = yield* Path.Path;
  const settings = yield* path.fromFileUrl(SETTINGS_FILE);
  const root = path.dirname(settings);
  const written = yield* fs.readFileString(settings);
  const { customManagers } = yield* Schema.decodeEffect(Schema.fromJsonString(Settings))(written);
  const tracked = yield* files.listedFiles(root);
  const idle = yield* Effect.filter(
    pipe(
      customManagers,
      Arr.flatMap(({ managerFilePatterns, matchStrings }) =>
        pipe(
          managerFilePatterns,
          Arr.map((pattern) => ({ pattern, matchStrings })),
        ),
      ),
    ),
    ({ pattern, matchStrings }) =>
      pipe(
        tracked,
        Arr.filter((file) => patternOf(pattern).test(file)),
        (found) =>
          Effect.forEach(found, (file) => fs.readFileString(path.join(root, file)), {
            concurrency: READ_CONCURRENCY,
          }),
        Effect.map(Arr.every((text) => !findsIn(text, matchStrings))),
      ),
  );

  expect(idle).toStrictEqual([]);
});

layer(nodeServicesLayer)("the commit of the shared actions that msch ci writes", (it) => {
  it.effect("is raised by Renovate to the newest one of main", () => raisesThePin);
});

layer(Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer))(
  "the versions that msch hands out",
  (it) => {
    it.effect("are written where each custom manager of Renovate looks", () => findsEachPin);
  },
);
