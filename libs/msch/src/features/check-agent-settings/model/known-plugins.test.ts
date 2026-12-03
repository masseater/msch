import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "#/shared/lib/repository.test.support.ts";

import { checkKnownPlugins } from "./known-plugins.ts";

const SETTINGS = ".claude/settings.json";
const MARKETPLACE = ".claude-plugin/marketplace.json";
const ORIGIN = "https://github.com/example-org/agent-tools.git";
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const OWN_MARKETPLACE = { name: "example-tools", plugins: [{ name: "helper" }, { name: "guard" }] };
const KNOWN = {
  "example-tools": { source: { source: "github", repo: "example-org/agent-tools" } },
};

const messagesFor = Effect.fn("messagesFor")(function* messagesFor(
  settings: unknown,
  marketplace: unknown,
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith({
    [SETTINGS]: yield* encode(settings),
    [MARKETPLACE]: yield* encode(marketplace),
  });
  yield* fixtures.setOrigin(root, ORIGIN);
  const problems = yield* checkKnownPlugins(root);
  return pipe(
    problems,
    Arr.map(({ rule, message }) => `${rule} ${message}`),
  );
});

const flagsPluginsLeftOff = Effect.gen(function* flagsPluginsLeftOff() {
  const messages = yield* messagesFor(
    { extraKnownMarketplaces: KNOWN, enabledPlugins: { "helper@example-tools": true } },
    OWN_MARKETPLACE,
  );

  expect(messages).toStrictEqual([expect.stringContaining('"guard@example-tools"')]);
});

const passesEveryPluginEnabled = Effect.gen(function* passesEveryPluginEnabled() {
  const messages = yield* messagesFor(
    {
      extraKnownMarketplaces: KNOWN,
      enabledPlugins: { "helper@example-tools": true, "guard@example-tools": true },
    },
    OWN_MARKETPLACE,
  );

  expect(messages).toStrictEqual([]);
});

const leavesOtherRepositoriesAlone = Effect.gen(function* leavesOtherRepositoriesAlone() {
  const unknown = yield* messagesFor({}, OWN_MARKETPLACE);
  const elsewhere = yield* messagesFor(
    {
      extraKnownMarketplaces: {
        "example-tools": { source: { source: "github", repo: "another-org/agent-tools" } },
      },
    },
    OWN_MARKETPLACE,
  );

  expect([unknown, elsewhere]).toStrictEqual([[], []]);
});

layer(fixtureLayer)("the repository's own marketplace is enabled in full", (it) => {
  it.effect("flags a plugin of the own marketplace that is left off", () => flagsPluginsLeftOff);

  it.effect("passes settings that enable every plugin", () => passesEveryPluginEnabled);

  it.effect(
    "checks nothing when the settings do not know the marketplace from this repository",
    () => leavesOtherRepositoriesAlone,
  );
});
