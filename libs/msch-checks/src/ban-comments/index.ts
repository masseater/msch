import { CommentSettings } from "./comment-settings.ts";
import { DEFAULT_ALLOWANCES } from "./default-allowances.ts";

export { checkComments } from "./comments.ts";
export const commentSettingsSchema = (): typeof CommentSettings => CommentSettings;
export const defaultAllowances = (): typeof DEFAULT_ALLOWANCES => DEFAULT_ALLOWANCES;
