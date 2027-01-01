/** @hime5 msch.default-skills.sources */
const DEFAULT_SKILLS = {
  "Effect-TS/skills": {
    commit: "155c50c911f9c99c294ef8a4461981c5bbe6453e",
    root: "skills",
    skills: ["effect-ts"],
  },
} as const;

/** @internal */
export const defaultSkills = (): typeof DEFAULT_SKILLS => DEFAULT_SKILLS;
