/**
 * Recognizes a plugin's index skill, the one named after its plugin.
 * @internal
 * @hime5 msch.index-skill.index-skill
 */
export const INDEX_SKILL = /(?:^|\/)plugins\/(?<plugin>[^/]+)\/skills\/\k<plugin>\/SKILL\.md$/u;
