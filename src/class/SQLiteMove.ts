import { existsSync, renameSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';

interface Item {
  type: string;
  name: string;
  tbl_name: string;
  sql: string;
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

const headers: Record<string, RegExp> = {
  index:
    /^(CREATE\s+(?:UNIQUE\s+)?INDEX\s+)("(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\]|[^\s(]+)/i,
  trigger: /^(CREATE\s+TRIGGER\s+)("(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\]|\S+)/i,
  view: /^(CREATE\s+VIEW\s+)("(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\]|[^\s(]+)/i,
};

/** Replace names outside of texts */
function replaceNames(sql: string, names: Map<string, string>): string {
  return sql.replace(
    /'(?:[^']|'')*'|"((?:[^"]|"")+)"|[A-Za-z_]\w*/g,
    (part, quoted?: string) => {
      const name = names.get((quoted ?? part).toLowerCase());
      return name ? quote(name) : part;
    },
  );
}

/** A file of version 3 has its tables without a prefix */
export function isOldFile(path: string): boolean {
  if (!existsSync(path)) {
    return false;
  }
  const db = new Database(path, { readonly: true });
  try {
    return (
      db
        .prepare(
          `SELECT 1 FROM pragma_table_info('config') WHERE name = 'c_key';`,
        )
        .get() !== undefined
    );
  } finally {
    db.close();
  }
}

/** Rename a file of version 3 that has the name of the new one */
export function keepOldFile(path: string, target: string): void {
  if (existsSync(target)) {
    throw new Error(`Cannot rename ${path}, ${target} exists already`);
  }
  const db = new Database(path);
  // Write everything into the file itself, so that no other file belongs to it
  db.pragma('journal_mode = DELETE');
  db.close();
  if (existsSync(`${path}-wal`) || existsSync(`${path}-journal`)) {
    throw new Error(`${path} is still in use by another process`);
  }
  renameSync(path, target);
}

function getItems(db: Database.Database): Item[] {
  return db
    .prepare<[], Item>(
      `SELECT type, name, tbl_name, sql FROM sqlite_master
       WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY rowid;`,
    )
    .all();
}

/** Copy the old file and rename everything in the copy */
function prepare(from: string, copy: string, prefix: string): Item[] {
  rmSync(copy, { force: true });
  const source = new Database(from, { readonly: true });
  try {
    source.prepare('VACUUM INTO ?').run(copy);
  } finally {
    source.close();
  }
  const db = new Database(copy);
  try {
    const tables = getItems(db).filter((el) => el.type === 'table');
    const virtual = tables.find((el) => /^CREATE\s+VIRTUAL/i.test(el.sql));
    if (virtual) {
      throw new Error(
        `The virtual table ${virtual.name} cannot be moved. Drop it before and create it again afterwards`,
      );
    }
    // Also changes the foreign keys, triggers and views that use the table
    tables.forEach(({ name }) =>
      db.exec(
        `ALTER TABLE ${quote(name)} RENAME TO ${quote(`${prefix}_${name}`)};`,
      ),
    );
    const items = getItems(db);
    const views = new Map(
      items
        .filter((el) => el.type === 'view')
        .map((el) => [el.name.toLowerCase(), `${prefix}_${el.name}`]),
    );
    // Only the tables are read from the copy. Views that name "main" would even prevent
    // that it is attached.
    ['trigger', 'view', 'index'].forEach((type) =>
      items
        .filter((el) => el.type === type)
        .forEach(({ name }) => db.exec(`DROP ${type} ${quote(name)};`)),
    );
    return items.map((el) => {
      const header = headers[el.type];
      if (!header) {
        return el;
      }
      const name = `${prefix}_${el.name}`;
      const sql = el.type === 'index' ? el.sql : replaceNames(el.sql, views);
      return {
        ...el,
        name,
        sql: sql.replace(header, (_, start) => start + quote(name)),
      };
    });
  } finally {
    db.close();
  }
}

/**
 * Copies the tables of a module from its file of version 3 into the file of the app.
 * The old file is not changed.
 */
export function moveFile(
  db: Database.Database,
  from: string,
  prefix: string,
  log: (message: string) => void,
): void {
  const copy = `${from}.moving`;
  try {
    const items = prepare(from, copy, prefix);
    const only = (type: string) => items.filter((el) => el.type === type);
    const foreignKeys = db.pragma('foreign_keys', { simple: true });
    db.prepare('ATTACH ? AS moving').run(copy);
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        only('table').forEach(({ name, sql }) => {
          db.exec(sql);
          const columns = db
            .prepare<[string], { name: string }>(
              `SELECT name FROM pragma_table_xinfo(?) WHERE hidden = 0;`,
            )
            .all(name)
            .map((el) => quote(el.name))
            .join(', ');
          db.exec(
            `INSERT INTO main.${quote(name)} (${columns}) SELECT ${columns} FROM moving.${quote(name)};`,
          );
        });
        if (
          db
            .prepare(
              `SELECT 1 FROM moving.sqlite_master WHERE name = 'sqlite_sequence';`,
            )
            .get()
        ) {
          db.exec(`DELETE FROM main.sqlite_sequence WHERE name IN (SELECT name FROM moving.sqlite_sequence);
            INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM moving.sqlite_sequence;`);
        }
        ['index', 'view', 'trigger'].forEach((type) =>
          only(type).forEach(({ sql }) => db.exec(sql)),
        );
        only('view').forEach(({ name }) =>
          db.prepare(`SELECT * FROM main.${quote(name)} LIMIT 0;`).all(),
        );
      })();
    } finally {
      db.exec('DETACH moving;');
      db.pragma(`foreign_keys = ${foreignKeys}`);
    }
    items
      .filter((el) => el.type === 'table' || el.type === 'view')
      .forEach(({ type, name }) =>
        log(
          `Copied ${type} ${name.substring(prefix.length + 1)} from ${from} to ${name}`,
        ),
      );
  } finally {
    rmSync(copy, { force: true });
  }
}
