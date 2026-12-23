import {
  constraintName,
  createTableSQL,
  type OnDelete,
  type SQLSchemaDriver,
  type TableState,
} from '@grandlinex/core';
import { findChecks, withoutTexts } from '../util/checks.js';
import type SQLCon from './SQLCon.js';

const deleteRules: Record<string, OnDelete> = {
  CASCADE: 'cascade',
  RESTRICT: 'restrict',
  'SET NULL': 'set null',
};

const simpleDefault =
  /^([-+]?[\d.]+(e[-+]?\d+)?|x?'(?:[^']|'')*'|null|true|false|current_\w+)$/i;

/** Parts of a table that would get lost if it is built again */
const unsupported =
  /\b(AUTOINCREMENT|COLLATE|GENERATED|WITHOUT\s+ROWID|STRICT|DEFERRABLE|ON\s+UPDATE|ON\s+CONFLICT)\b/i;

/** Reads and changes tables in SQLite */
export default class SQLiteSchema implements SQLSchemaDriver {
  private readonly db: SQLCon<any, any, any, any, any>;

  constructor(db: SQLCon<any, any, any, any, any>) {
    this.db = db;
  }

  async inspect(tables: string[]): Promise<Map<string, TableState>> {
    const out = new Map<string, TableState>();
    for (const name of tables) {
      const [found] = await this.query<{ sql: string }>(
        `SELECT sql FROM ${this.db.schemaName}.sqlite_master WHERE type = 'table' AND lower(name) = lower(?);`,
        [name],
      );
      if (found) {
        out.set(name, await this.inspectTable(name, found.sql));
      }
    }
    return out;
  }

  private async inspectTable(name: string, sql: string): Promise<TableState> {
    const columns = await this.query<{
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
      pk: number;
    }>('SELECT * FROM pragma_table_info(?) ORDER BY cid;', [name]);
    const indexList = await this.query<{
      name: string;
      unique: number;
      origin: string;
      partial: number;
    }>('SELECT * FROM pragma_index_list(?) ORDER BY name;', [name]);
    const keys = await this.query<{
      id: number;
      table: string;
      from: string;
      to: string | null;
      on_delete: string;
    }>('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq;', [name]);

    const state: TableState = {
      name,
      columns: columns.map((el) => ({
        name: el.name,
        type: el.type,
        nullable: el.notnull === 0,
        default: SQLiteSchema.toDefault(el.dflt_value),
      })),
      primaryKey: columns
        .filter((el) => el.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((el) => el.name),
      unique: [],
      indexes: [],
      foreignKeys: [],
      checks: findChecks(sql),
    };
    for (const index of indexList) {
      const fields = (
        await this.query<{ name: string | null }>(
          'SELECT name FROM pragma_index_info(?) ORDER BY seqno;',
          [index.name],
        )
      ).map((el) => el.name);
      const names = fields.map((el) => el ?? '');
      if (index.origin === 'u') {
        state.unique.push({
          name: constraintName(name, names, 'key'),
          columns: names,
        });
      } else if (index.origin === 'c') {
        state.indexes.push({
          name: index.name,
          columns: names,
          unique: index.unique === 1,
          special: index.partial === 1 || fields.includes(null),
        });
      }
    }
    [...new Set(keys.map((el) => el.id))].forEach((id) => {
      const parts = keys.filter((el) => el.id === id);
      const from = parts.map((el) => el.from);
      state.foreignKeys.push({
        name: constraintName(name, from, 'fkey'),
        columns: from,
        table: parts[0]!.table,
        references: parts.map((el) => el.to ?? 'e_id'),
        onDelete: deleteRules[parts[0]!.on_delete],
      });
    });
    return state;
  }

  /** SQLite cannot change a table, so it is built again and filled with the rows */
  async change(before: TableState, after: TableState): Promise<void> {
    const content = (el: TableState) =>
      JSON.stringify({ ...el, indexes: undefined });
    if (content(before) === content(after)) {
      return;
    }
    if (!this.db.isInTransaction()) {
      await this.db.updateTransaction(() => this.change(before, after));
      return;
    }
    const [setting] = await this.query<{ foreign_keys: number }>(
      'SELECT foreign_keys FROM pragma_foreign_keys;',
    );
    if (setting?.foreign_keys !== 0) {
      throw new Error(
        'In SQLite this change needs a CoreDBUpdate or updateTransaction(), a normal transaction would delete rows of other tables',
      );
    }

    const { schemaName, dialect } = this.db;
    const { name } = after;
    const [table] = await this.query<{ sql: string }>(
      `SELECT sql FROM ${schemaName}.sqlite_master WHERE type = 'table' AND lower(name) = lower(?);`,
      [name],
    );
    const found = unsupported.exec(withoutTexts(table?.sql ?? ''));
    const [hidden] = await this.query(
      'SELECT name FROM pragma_table_xinfo(?) WHERE hidden <> 0;',
      [name],
    );
    if (found || hidden) {
      throw new Error(
        `Table ${name} uses ${found?.[1] ?? 'GENERATED'}, which would get lost. Change it with SQL of your own`,
      );
    }
    const others = await this.query<{ sql: string }>(
      `SELECT sql FROM ${schemaName}.sqlite_master
       WHERE type IN ('index', 'trigger') AND lower(tbl_name) = lower(?) AND sql IS NOT NULL;`,
      [name],
    );
    const temp = `glx_new_${name}`;
    const columns = after.columns.map((el) => el.name).join(', ');
    await this.run([
      createTableSQL(dialect, schemaName, after, temp),
      `INSERT INTO ${schemaName}.${temp} (${columns}) SELECT ${columns} FROM ${schemaName}.${name};`,
      `DROP TABLE ${schemaName}.${name};`,
      // Otherwise views that use the table stop the renaming
      'PRAGMA legacy_alter_table = ON;',
    ]);
    try {
      await this.run([
        `ALTER TABLE ${schemaName}.${temp} RENAME TO ${name};`,
        ...others.map((el) => el.sql),
      ]);
    } finally {
      await this.run(['PRAGMA legacy_alter_table = OFF;']);
    }
  }

  async rename(table: TableState, name: string): Promise<void> {
    const { schemaName, dialect } = this.db;
    await this.run([
      `ALTER TABLE ${schemaName}.${table.name} RENAME TO ${name};`,
    ]);
    const start = `${table.name}_`;
    const now = { ...table, name };
    await this.change(now, {
      ...now,
      checks: table.checks.map((el) => ({
        ...el,
        name: el.name.startsWith(start)
          ? `${name}_${el.name.substring(start.length)}`
          : el.name,
      })),
    });
    // Otherwise they would be in the way of a new table with the old name
    for (const index of table.indexes.filter((el) =>
      el.name.startsWith(start),
    )) {
      const [found] = await this.query<{ sql: string }>(
        `SELECT sql FROM ${schemaName}.sqlite_master WHERE type = 'index' AND name = ?;`,
        [index.name],
      );
      if (found) {
        await this.run([
          dialect.dropIndex(schemaName, name, index.name),
          found.sql.replace(
            index.name,
            `${name}_${index.name.substring(start.length)}`,
          ),
        ]);
      }
    }
  }

  // eslint-disable-next-line class-methods-use-this
  async normalizeTypes(types: string[]): Promise<string[]> {
    return types.map((el) => el.trim().toUpperCase());
  }

  async fillSerial(table: string, column: string): Promise<void> {
    const name = `${this.db.schemaName}.${table}`;
    await this.run([
      `ALTER TABLE ${name} ADD COLUMN ${column} INTEGER;`,
      `UPDATE ${name} SET ${column} = rowid;`,
    ]);
    const before = (await this.inspect([table])).get(table)!;
    await this.change(before, {
      ...before,
      columns: before.columns.map((el) =>
        el.name === column ? { ...el, nullable: false } : el,
      ),
    });
  }

  async convertToUTC(table: TableState): Promise<void> {
    this.db.debug(`${table.name}: SQLite always stores dates in UTC`);
  }

  private static toDefault(value: string | null): string | undefined {
    if (value === null) {
      return undefined;
    }
    return simpleDefault.test(value) ? value : `(${value})`;
  }

  private async query<E = any>(exec: string, param: any[] = []): Promise<E[]> {
    return (await this.db.queryScript<E>({ exec, param })).rows;
  }

  private async run(list: string[]): Promise<void> {
    await this.db.runScripts(...list.map((exec) => ({ exec, param: [] })));
  }
}
