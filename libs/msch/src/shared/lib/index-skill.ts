/** @hime5 msch.index-skill.index-skill Recognizes a plugin's index skill, the one named after its plugin. @internal */
export const INDEX_SKILL = /(?:^|\/)plugins\/(?<plugin>[^/]+)\/skills\/\k<plugin>\/SKILL\.md$/u;
