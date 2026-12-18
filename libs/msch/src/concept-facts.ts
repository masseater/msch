import { dirname, join } from "pathe";

import { CONCEPTS_SUBCOMMAND } from "#/cli-contract.ts";

/** @hime5 msch.concept-facts.facts-directory */
const FACTS_DIRECTORY = "node_modules/.msch/concepts";

/** @hime5 msch.concept-facts.facts-file */
const FACTS_FILE = "facts.json";

export const factsFileOf = (config: string): string =>
  join(FACTS_DIRECTORY, dirname(config), FACTS_FILE);

export const conceptsTaskOf = (config: string): string =>
  `${CONCEPTS_SUBCOMMAND}:${dirname(config)}`;
