import { Predicate } from "effect";

import type { Frontmatter } from "./frontmatter.ts";

const INDEX_ROLE = "index";

/** @internal */
export const isIndexSkill = ({ fields }: Frontmatter): boolean =>
  Predicate.isObject(fields["metadata"]) &&
  Predicate.hasProperty(fields["metadata"], "role") &&
  fields["metadata"].role === INDEX_ROLE;
