import { segments } from "@r_masseater/quinvaro/path";

/** @hime5 msch.index-skill.plugins-segment */
const PLUGINS_SEGMENT = "plugins";

/** @hime5 msch.index-skill.skills-segment */
const SKILLS_SEGMENT = "skills";

/** @hime5 msch.index-skill.skill-file */
const SKILL_FILE = "SKILL.md";

/** @hime5 msch.index-skill.tail-length */
const TAIL_LENGTH = 5;

/** @hime5 msch.index-skill.offset-plugins */
const OFFSET_PLUGINS = 5;

/** @hime5 msch.index-skill.offset-plugin */
const OFFSET_PLUGIN = 4;

/** @hime5 msch.index-skill.offset-skills */
const OFFSET_SKILLS = 3;

/** @hime5 msch.index-skill.offset-skill */
const OFFSET_SKILL = 2;

/** @hime5 msch.index-skill.offset-file */
const OFFSET_FILE = 1;

/** @internal */
export const isIndexSkill = (path: string): boolean => {
  const parts = segments(path);
  const { length } = parts;
  return (
    length >= TAIL_LENGTH &&
    parts[length - OFFSET_PLUGINS] === PLUGINS_SEGMENT &&
    parts[length - OFFSET_SKILLS] === SKILLS_SEGMENT &&
    parts[length - OFFSET_FILE] === SKILL_FILE &&
    parts[length - OFFSET_PLUGIN] === parts[length - OFFSET_SKILL]
  );
};
