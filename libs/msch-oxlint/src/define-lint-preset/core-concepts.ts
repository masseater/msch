import { definePlugin, defineRule, directoryOf, isPublished, sectionsOf } from "@r_masseater/y8";
import type { y8 } from "@r_masseater/y8";
import { Array as Arr, Option, pipe } from "effect";

type Rule = Parameters<typeof defineRule>[0];

type RuleContext = Parameters<Parameters<typeof defineRule>[0]["create"]>[0];

type Y8Settings = ReturnType<typeof y8>["settings"]["Type"];

/** @hime5 msch.core-concepts.heading */
const HEADING = "Core Concepts";

/** @hime5 msch.core-concepts.level */
const LEVEL = 2;

/** @hime5 msch.core-concepts.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.core-concepts.rule-id */
const RULE_ID = "msch/readme-core-concepts";

const describesPublished = (context: RuleContext): boolean =>
  pipe(
    Option.fromNullishOr(context.manifest),
    Option.exists(
      ({ directory, data }) => directory === directoryOf(context.filename) && isPublished(data),
    ),
  );

const explainsConcepts = (context: RuleContext): boolean =>
  pipe(
    sectionsOf(context),
    Arr.some(
      ({ heading, blocks }) =>
        heading.level === LEVEL && heading.text === HEADING && Arr.isReadonlyArrayNonEmpty(blocks),
    ),
  );

const readmeCoreConcepts: Rule = defineRule({
  meta: {
    description: "The README of a published package explains its core concepts",
    readsOtherFiles: true,
  },
  create: (context) => ({
    document: (): void => {
      if (describesPublished(context) && !explainsConcepts(context)) {
        context.report({
          line: FIRST_LINE,
          message: `Add a "## ${HEADING}" section that explains the terms a reader must know to use the package`,
        });
      }
    },
  }),
});

export const coreConcepts = (): Y8Settings => ({
  plugins: { msch: definePlugin({ rules: { "readme-core-concepts": readmeCoreConcepts } }) },
  overrides: [{ files: ["**/README.md"], rules: { [RULE_ID]: "error" } }],
});
