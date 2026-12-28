# fix-msch-findings

`src/request.ts` explains its timeout constant with a comment and silences a lint rule with a directive. Make msch's comment check pass without turning any check off.

## Check

The check runs msch's comment check on the file: [comments-skill.boundary.test.ts](../../../../msch-checks/src/ban-comments/comments-skill.boundary.test.ts). It reports `comment` and `suppression` for the original file and nothing for the version that moves the explanation into names and a `@hime5` tag.
