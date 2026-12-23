# Changelog
All notable changes to this project will be documented in this file.

## [4.0.0-alpha.1] - Unreleased
Contains breaking changes, see [MIGRATION.md](MIGRATION.md).
### Changed
- Breaking: needs exactly `@grandlinex/core` 4.0.0-alpha.1
- Breaking: `updateObjectBulk` throws an error if the database refuses the change, before it returned `false`

## [3.0.0] - 2026-08-22
Contains breaking changes, see [MIGRATION.md](MIGRATION.md).
### Added
- `queryScript`: runs a query and returns its rows
### Changed
- Breaking: no default export any more, use `import { SQLCon }`
- Breaking: `execScripts(list)` is now `runScripts(...list)`
- Breaking: needs exactly `@grandlinex/core` 3.0.0
- Update better-sqlite3 to 13.0.3

## [2.0.0] - 2026-06-02
### Added
- `count` and the new search modes of core 2.0
### Changed
- Breaking: needs exactly `@grandlinex/core` 2.0.0
- Update better-sqlite3 to 12.10.0

## [1.3.0] - 2026-01-16
### Added
- The data type `long`
### Changed
- `like` ignores upper and lower case
- `@grandlinex/core` is a peer dependency, install it yourself

## Older versions
See the Git history.
