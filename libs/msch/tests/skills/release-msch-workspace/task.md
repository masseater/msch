# release-msch-workspace

A pull request changes the code of the released package `@acme/kit` at 0.4.0 and is meant to ship it as a new minor version. A second package has never been published and starts at 0.0.0.

## Check

The check compares the pull request with its base the way msch does: [package-versions-skill.boundary.test.ts](../../../../msch-checks/src/check-version-downgrades/package-versions-skill.boundary.test.ts). It passes when the released version stays and when the unreleased package sets its first version, and fails when the pull request raises the released version by hand.
