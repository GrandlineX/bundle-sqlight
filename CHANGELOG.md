# Changelog
All notable changes to this project will be documented in this file.

## [Unreleased]
### Changed
- The npm package no longer contains `CHANGELOG.md` and `MIGRATION.md`, both files are in the repository

## [4.0.0-alpha.1] - Unreleased
Contains breaking changes, see [MIGRATION.md](MIGRATION.md).
### Added
- `transaction()`: all calls within belong to it, also those of the entities. An error undoes everything
- Option `prefix`, and the settings `DB_SCHEMA` and `DB_MOVE_TO_PREFIX`
- `query()` with joins and groups, `db.sql`, and more functions of the entities, see the changelog of `core`
- Constraints, indexes, types of the database and functions for updates, see the changelog of `core`
### Changed
- Breaking: `boolean` is `true` or `false`, before it was `1` or `0`
- Breaking: a list sorted by a field without a value has these objects last, with `DESC` first, as in PostgreSQL. Before it was the other way round
- Breaking: foreign keys are off during an update and checked at its end
- A whole number that is not exact in JavaScript throws an error when it is read
- Breaking: needs exactly `@grandlinex/core` 4.0.0-alpha.1
- Breaking: all modules share one file with the name of the `appCode`, the tables start with the name of their module. Files of version 3 have to be moved once, see MIGRATION.md
- Breaking: database updates and the creation of a new database run in a transaction
- While a transaction runs, all other calls to the same database wait for it
- Breaking: `updateObjectBulk` throws an error if the database refuses the change, before it returned `false`
- The README describes installation, use and settings, and links to the new documentation
- The npm package no longer contains the settings of the build
### Fixed
- A start that failed while creating the database no longer leaves an incomplete one behind that the next start takes for complete
- Security: `order`, `limit` and `offset` of a list are checked. Before, values from a request could inject SQL. Version 3 and older are affected as well
- `setConfig` and `getConfig` accept values with a quote
- `null` in a field with the `dataType` `boolean` or `json` is stored as `null`, before as `0` or as text
- The `dataType` `serial` works, before the table could not be created
- A new database no longer logs the warning `no such table: main.config`
- `queryScript` accepts queries that return no rows
- A search for `null` works for fields with the `dataType` `boolean` and `json`
### Removed
- Breaking: `mappingWithDataType` and `transformEntityKeys`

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
