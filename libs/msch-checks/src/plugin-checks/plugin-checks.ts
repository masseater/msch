import { writePluginDefinitions } from "@r_masseater/msch-workspace/write-plugin-definition";
import { Array as Arr, Effect } from "effect";

import { checkPluginLayout } from "#/check-plugin-layout/index.ts";
import { checkPluginMarketplace } from "#/check-plugin-marketplace/index.ts";
import { checkReadmeSkills } from "#/check-readme-skills/index.ts";
import { checkSkillEnumerations } from "#/check-skill-enumerations/index.ts";
import { checkSkillReferences } from "#/check-skill-references/index.ts";
import { checkSkillStructure } from "#/check-skill-structure/index.ts";

/** @internal */
export const checkPlugins = Effect.fn(function* checkPlugins(root: string) {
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
