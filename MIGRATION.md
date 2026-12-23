# Migration

## From 3.0 to 4.0

Update `@grandlinex/core` to 4.0 as well. The changes of `core` apply as well, see its
[MIGRATION.md](https://github.com/GrandlineX/core/blob/HEAD/MIGRATION.md).

### `updateObjectBulk` throws an error

If the database refuses the change, for example because of a `unique` column,
`updateObjectBulk` throws the error, like all other functions. Before, it returned
`false`.

### `boolean` is `true` or `false`

Fields with the `dataType` `boolean` were `1` or `0` when they came from the
database. Change comparisons such as `value === 1`. A `null` was stored as `0`, these
rows stay `false`.

### Updates run in a transaction

Database updates and the creation of a new database run in a transaction, see the
[MIGRATION.md of core](https://github.com/GrandlineX/core/blob/HEAD/MIGRATION.md).

SQLite can change many things only by creating a table again. The functions of
`CoreDBUpdate` do that for you. So foreign keys are off during an update: deleting a
row does not delete the rows that refer to it. At the end the update fails if it left
rows that refer to a missing one, and everything is undone. `PRAGMA foreign_keys` of
your own has no effect in an update, remove it.

### Transactions

SQLite has a single connection. While a `transaction()` runs, all other calls to the
same database wait, so keep it short. Every module has a database file of its own, so
a transaction covers one module.

`getRawDBObject()` returns that same connection. While a transaction runs, its
queries become a part of it.

## From 2.0 to 3.0

Update `@grandlinex/core` to 3.0.0 as well. The changes of `core` apply as well, see its
[MIGRATION.md](https://github.com/GrandlineX/core/blob/HEAD/MIGRATION.md).

### Named imports only

```ts
// Before
import SQLCon from '@grandlinex/bundle-sqlight';

// After
import { SQLCon } from '@grandlinex/bundle-sqlight';
```

### `execScripts` is now `runScripts`

`runScripts` takes the queries one by one instead of as a list.

```ts
// Before
await db.execScripts([{ exec: 'DELETE FROM main.visit', param: [] }]);

// After
await db.runScripts({ exec: 'DELETE FROM main.visit', param: [] });
```

To read rows, use the new `queryScript`.

`better-sqlite3` 13 contains native code. Install it again after the update, and
rebuild it in Electron apps.

## From 1.3 to 2.0

Only the required version of `core` changed.

`core` 2.0 moves the default data folder, and with it the database files. Without
`pathOverride` the app starts with an empty database until you move the old folder.
