import type { describeFinding } from "@r_masseater/repo-kit/problem";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.command-kinds.command-kind */
export const COMMAND_KIND = {
  script: "script",
  task: "task",
  step: "step",
  hook: "hook",
  agent: "agent",
  doc: "doc",
} as const;

export type CommandKind = (typeof COMMAND_KIND)[keyof typeof COMMAND_KIND];

/** @hime5 msch.command-kinds.command-source */
export interface CommandSource {
  readonly kind: CommandKind;
  readonly file: string;
  readonly position: Pick<Problem, "line" | "column">;
  readonly name: string;
  readonly text: string;
}
