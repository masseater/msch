import { Array as Arr, Option, pipe } from "effect";

import type { TemplateWorkflow } from "./template-workflows.ts";

/**
 * @hime5 msch.apply-template.workflow
 * @internal
 */
export interface Workflow {
  readonly templates: readonly TemplateWorkflow[];
  readonly name: string;
  readonly source: string;
}

/** @internal */
export const fromTemplate = ({ templates, name, source }: Workflow): string =>
  pipe(
    templates,
    Arr.findFirst((template) => template.name === name),
    Option.match({
      onNone: () => source,
      onSome: (template) => template.source,
    }),
  );
