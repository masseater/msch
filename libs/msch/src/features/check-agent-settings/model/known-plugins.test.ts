import { layer } from "@effect/vitest";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkKnownPlugins } from "./known-plugins.ts";

/** @hime5 msch.test.known-plugins.settings Location of the Claude Code project settings in a fixture repository. */
const SETTINGS = ".claude/settings.json";

/** @hime5 msch.test.known-plugins.marketplace Location of the repository's own plugin marketplace in a fixture repository. */
const MARKETPLACE = ".claude-plugin/marketplace.json";

/** @hime5 msch.test.known-plugins.origin Git remote of the fixture repository, which identifies it as the marketplace's home. */
const ORIGIN = "https://github.com/example-org/agent-tools.git";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.test.known-plugins.own-marketplace Marketplace published from the fixture repository, offering two plugins. */
const OWN_MARKETPLACE = { name: "example-tools", plugins: [{ name: "helper" }, { name: "guard" }] };

/** @hime5 msch.test.known-plugins.known Settings entry that registers the fixture repository as a known marketplace. */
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

/** @hime5 msch.test.known-plugins.flags-plugins-left-off Case where settings enable only one of the own marketplace's plugins, so the other is reported. */
const flagsPluginsLeftOff = Effect.gen(function* flagsPluginsLeftOff() {
  const messages = yield* messagesFor(
    { extraKnownMarketplaces: KNOWN, enabledPlugins: { "helper@example-tools": true } },
    OWN_MARKETPLACE,
  );

  expect(messages).toStrictEqual([expect.stringContaining('"guard@example-tools"')]);
});

/** @hime5 msch.test.known-plugins.passes-every-plugin-enabled Case where settings enable every plugin of the own marketplace, so nothing is reported. */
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

/** @hime5 msch.test.known-plugins.leaves-other-repositories-alone Case where settings do not register the marketplace or register it from another repository, so the check stays silent. */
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
