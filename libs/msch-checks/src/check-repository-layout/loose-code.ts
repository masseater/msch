import { declarationSuffixes } from "@r_masseater/hime5/declaration-files";
import { exempt } from "@r_masseater/msch-vocabulary";
import { endsWithAny } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
import { String as Str } from "effect";
import { extname } from "pathe";

import { isCodeFile } from "#/ban-comments/index.ts";
import { isConfigSource } from "#/check-placement/index.ts";

/** @hime5 msch.loose-code.separator */
const SEPARATOR = "/";

/** @hime5 msch.loose-code.hidden */
const HIDDEN = ".";

/** @hime5 msch.loose-code.unread-languages */
const UNREAD_LANGUAGES: ReadonlySet<string> = new Set([".go", ".py", ".vue", ".svelte", ".astro"]);

const isCode = (file: string): boolean => isCodeFile(file) || UNREAD_LANGUAGES.has(extname(file));

const isRootConfig = (file: string): boolean =>
  !Str.includes(SEPARATOR)(file) && isConfigSource(file);

const isExempt = matcher(exempt);

export const isLooseCode = (file: string): boolean =>
  isCode(file) &&
  !Str.startsWith(HIDDEN)(file) &&
  !isRootConfig(file) &&
  !endsWithAny(declarationSuffixes())(file) &&
  !isExempt(file);
