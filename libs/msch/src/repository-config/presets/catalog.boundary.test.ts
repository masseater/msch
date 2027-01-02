import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { composeWith } from "@r_masseater/vpa-presets";
import { Effect, Option, Struct } from "effect";
import { expect } from "vite-plus/test";

import { CATALOG, SWITCHED_ON } from "./catalog.ts";

/** @hime5 msch.test.catalog.names */
const NAMES = Struct.keys(SWITCHED_ON);

const composesAlone = Effect.fn(function* composesAlone(name: (typeof NAMES)[number]) {
  const config = yield* composeWith(CATALOG)(
    [{ name: "msch", isDistributor: true, config: { presets: Struct.pick(SWITCHED_ON, [name]) } }],
    Option.none(),
  );

  expect(config).not.toHaveProperty("presets");
});

layer(nodeServicesLayer)("the presets of msch", (it) => {
  it.effect.each(NAMES)("compose with %s alone", composesAlone);
});
