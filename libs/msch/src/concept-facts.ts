import { dirname, extname, join, relative } from "pathe";

/** @hime5 msch.concept-facts.concepts-task */
export const CONCEPTS_TASK = "concepts";

/** @hime5 msch.concept-facts.facts-directory */
const FACTS_DIRECTORY = "node_modules/.msch/concepts";

/** @hime5 msch.concept-facts.facts-file */
const FACTS_FILE = "facts.json";

/** @hime5 msch.concept-facts.record-module */
const RECORD_MODULE = "check-concepts";

/** @hime5 msch.concept-facts.record-script */
const RECORD_SCRIPT = "record-concepts";

/** @hime5 msch.concept-facts.concept-units */
export interface ConceptUnits {
  readonly script: string;
  readonly configs: readonly string[];
}

export const factsFileOf = (config: string): string =>
  join(FACTS_DIRECTORY, dirname(config), FACTS_FILE);

export const conceptsTaskOf = (config: string): string => `${CONCEPTS_TASK}:${dirname(config)}`;

export const recordScriptFrom = (root: string): string => {
  const self = import.meta.filename;
  return relative(root, join(dirname(self), RECORD_MODULE, `${RECORD_SCRIPT}${extname(self)}`));
};
