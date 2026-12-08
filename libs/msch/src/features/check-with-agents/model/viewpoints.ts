import type { RuleName } from "@r_masseater/repo-kit/problem";

/**
 * One angle agents review a repository from, with the rule name its findings are reported under.
 * @internal
 */
export interface Viewpoint {
  readonly id: RuleName;
  readonly focus: string;
}

/**
 * Angles the agent review runs, each a separate investigation for gaps the static checks miss.
 * @internal
 * @hime5 msch.viewpoints.review-viewpoints
 */
export const VIEWPOINTS: readonly Viewpoint[] = [
  {
    id: "ideal-gap",
    focus:
      "The gap between the repository and the ideal state its index skill and AGENTS.md describe: the state they aim for, their principles and the finished stack. Look past rule violations: a repository can pass every check and still be far from that state. When the foundation itself is wrong, say that the part should be rebuilt from scratch instead of patched.",
  },
  {
    id: "unchecked-convention",
    focus:
      "Code, configuration, workflows and documents that break a rule written in AGENTS.md or in a skill the repository loads, where no check of the repository catches the break.",
  },
  {
    id: "repeated-correction",
    focus:
      "Mistakes that the git history shows were corrected more than once, such as the same kind of fix, revert or rename in several commits, and that the code still allows. Also implicit state machines: steps that must happen in a fixed order or together, kept only by people remembering them.",
  },
  {
    id: "drifted-prose",
    focus:
      "Documents and skills whose structure drifted through additions: the same rule stated in two places, statements that contradict each other or the code, descriptions of code that no longer exists, and text that restates what the code already shows.",
  },
  {
    id: "mechanizable-rule",
    focus:
      "Rules written as prose in AGENTS.md or skills that code could decide with certainty from the files of the repository, and checks written as one-off tests, scripts or workflow steps instead of in the repository's check tool.",
  },
];
