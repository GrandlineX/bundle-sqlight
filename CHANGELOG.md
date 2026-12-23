# Changelog
All notable changes to this project will be documented in this file.

## [4.0.0-alpha.1] - Unreleased
Contains breaking changes, see [MIGRATION.md](MIGRATION.md).
### Added
- `transaction()`: all calls within belong to it, also those of the entities. An error undoes everything
### Changed
- Breaking: needs exactly `@grandlinex/core` 4.0.0-alpha.1
- Breaking: database updates and the creation of a new database run in a transaction
- While a transaction runs, all other calls to the same database wait for it
- Breaking: `updateObjectBulk` throws an error if the database refuses the change, before it returned `false`
### Fixed
- A start that failed while creating the database no longer leaves an incomplete one behind that the next start takes for complete
- Security: `order`, `limit` and `offset` of a list are checked. Before, values from a request could inject SQL. Version 3 and older are affected as well
- `setConfig` and `getConfig` accept values with a quote
- A search for `null` works for fields with the `dataType` `boolean` and `json`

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
