/** @hime5 msch.command-kinds.command-kind Places a command can be written, keyed by themselves: a package script, a run task, a workflow step, a git hook, an agent setting or a document. Sources name the kind through this owner so the checks that single out some kinds compare against the same values. */
export const COMMAND_KIND = {
  script: "script",
  task: "task",
  step: "step",
  hook: "hook",
  agent: "agent",
  doc: "doc",
} as const;

export type CommandKind = (typeof COMMAND_KIND)[keyof typeof COMMAND_KIND];
