import { DEPENDENCY_SECTIONS } from "@r_masseater/glossary";
import {
  elementsOf,
  propertyValue,
  runTasksIn,
  stringsIn,
} from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Option, Schema, pipe } from "effect";

const Section = Schema.Literals(DEPENDENCY_SECTIONS);

/** @hime5 msch.waited-tasks.written-section */
const WrittenSection = Schema.Struct({ type: Schema.Literal("Literal"), value: Section });

/** @hime5 msch.waited-tasks.section-constant */
const SectionConstant = Schema.Struct({ name: Schema.Literal("DEPENDENCY_SECTION") });

/** @hime5 msch.waited-tasks.named-section */
const NamedSection = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  object: SectionConstant,
  property: Schema.Struct({ name: Section }),
});

/** @hime5 msch.waited-tasks.section-node */
const SectionNode = Schema.Union([WrittenSection, NamedSection]);

const decodeSection = Schema.decodeUnknownOption(SectionNode);

/** @hime5 msch.waited-tasks.waited-task */
export interface WaitedTask {
  readonly task: string;
  readonly start: number;
  readonly sections: readonly (typeof Section.Type)[];
}

const sectionNamed = (node: unknown): Option.Option<typeof Section.Type> =>
  pipe(
    decodeSection(node),
    Option.map((section) => {
      if (section.type === "Literal") {
        return section.value;
      }
      return section.property.name;
    }),
  );

const sectionsIn = (from: unknown): Option.Option<WaitedTask["sections"]> =>
  pipe(
    Arr.match(elementsOf(from), {
      onEmpty: () => [from],
      onNonEmpty: (elements) => elements,
    }),
    Arr.map(sectionNamed),
    Option.all,
  );

const waitedTaskIn = (entry: unknown): Option.Option<WaitedTask> => {
  const task = pipe(propertyValue("task")(entry), Option.map(stringsIn), Option.flatMap(Arr.head));
  const from = pipe(propertyValue("from")(entry), Option.flatMap(sectionsIn));
  return pipe(
    Option.all([task, from]),
    Option.map(([{ text, start }, sections]) => ({ task: text, start, sections })),
  );
};

/** @internal */
export const waitedTasksIn = (program: unknown): readonly WaitedTask[] =>
  pipe(
    runTasksIn(program),
    Arr.flatMap(({ value }) => Option.toArray(propertyValue("dependsOn")(value))),
    Arr.flatMap(elementsOf),
    Arr.flatMap((entry) => Option.toArray(waitedTaskIn(entry))),
  );
