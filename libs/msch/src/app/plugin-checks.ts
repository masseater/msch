import { Array as Arr, Effect } from "effect";

import { checkPluginLayout } from "#/features/check-plugin-layout/index.ts";
import { checkPluginMarketplace } from "#/features/check-plugin-marketplace/index.ts";
import { checkReadmeSkills } from "#/features/check-readme-skills/index.ts";
import { checkSkillEnumerations } from "#/features/check-skill-enumerations/index.ts";
import { checkSkillReferences } from "#/features/check-skill-references/index.ts";
import { checkSkillStructure } from "#/features/check-skill-structure/index.ts";
import { writePluginDefinitions } from "#/features/write-plugin-definition/index.ts";

/**
 * Regenerates plugin definitions, then checks the marketplace, plugin layout and skills, and
 * returns the generated changes with the problems found.
 * @internal
 */
export const checkPlugins = Effect.fn("checkPlugins")(function* checkPlugins(root: string) {
  const generated = yield* writePluginDefinitions(root);
  const found = yield* Effect.all(
    [
      checkPluginMarketplace(root),
      checkPluginLayout(root),
      checkReadmeSkills(root),
      checkSkillStructure(root),
      checkSkillReferences(root),
      checkSkillEnumerations(root),
    ],
    { concurrency: "unbounded" },
  );
  return [...generated, ...Arr.flatten(found)];
});
