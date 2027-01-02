import {
  dependencySettingsSchema,
  checkDependencies,
  listDependencies,
  ownPeers,
  withOwnPeers,
  withRemotionVideos,
} from "@r_masseater/msch-checks/check-dependencies";
import { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import manifest from "#package.json" with { type: "json" };

/** @hime5 msch.dependency-tool.dependency-rules */
const DEPENDENCY_RULES = defineTool({
  key: "dependencyRules",
  manifest,
  module: import.meta.url,
  settings: dependencySettingsSchema(),
  takes: "nothing",
  fixes: false,
  check: Effect.fn(function* check({ root, settings }) {
    const dependencies = yield* listDependencies(root);
    const peers = yield* ownPeers(root);
    const rules = withOwnPeers(withRemotionVideos(settings, dependencies), dependencies, peers);
    return { dependencies: dependencies.length, findings: checkDependencies(rules, dependencies) };
  }),
});

/** @internal */
export const dependencyRules = (): typeof DEPENDENCY_RULES => DEPENDENCY_RULES;
