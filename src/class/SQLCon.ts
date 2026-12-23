import Path from 'path';
import {
  CoreSQLCon,
  type CoreTransactions,
  type ICoreCache,
  type ICoreClient,
  type ICoreKernel,
  type ICoreKernelModule,
  type ICorePresenter,
  type IDataBase,
  type RawQuery,
  type RawQueryResult,
  type SQLOptions,
} from '@grandlinex/core';
import type { Database, RunResult } from 'better-sqlite3';
import { sqliteDialect } from '../util/index.js';
import SQLiteFile from './SQLiteFile.js';
import { isOldFile, keepOldFile, moveFile } from './SQLiteMove.js';
import SQLiteSchema from './SQLiteSchema.js';

export type DbType = Database;

/**
 * Connection to SQLite. All modules of a kernel share one file in `GLOBAL_PATH_DB`. It
 * has the name of the `appCode`, or of the setting `DB_SCHEMA`.
 */
export default class SQLCon<
    K extends ICoreKernel<any> = ICoreKernel<any>,
    T extends IDataBase<any, any> | null = any,
    P extends ICoreClient | null = any,
    C extends ICoreCache | null = any,
    X extends ICorePresenter<any> | null = any,
  >
  extends CoreSQLCon<DbType, RunResult, null, K, T, P, C, X>
  implements IDataBase<DbType, RunResult, null, K, T, P, C, X>
{
  db: DbType | null;

  printLog: boolean;

  readonly dialect = sqliteDialect;

  readonly schemaDriver = new SQLiteSchema(this);

  private readonly folder: string;

  /** Name of the file */
  private readonly fileName: string;

  private file: SQLiteFile | null = null;

  /**
   * @param options settings, or `true` to log every query
   */
  constructor(
    module: ICoreKernelModule<any, any, any, any, any>,
    dbversion: string,
    options: boolean | SQLOptions = {},
  ) {
    const settings =
      typeof options === 'boolean' ? { printLog: options } : options;
    super(dbversion, module, settings, 'main');
    this.fileName = CoreSQLCon.getSchemaName(module);
    const folder = module.getKernel().getConfigStore().get('GLOBAL_PATH_DB');
    if (!folder) {
      this.error('Cant get db path from store');
      throw new Error('Cant get db path from store');
    }
    this.folder = folder;
    this.db = null;
    this.printLog = settings.printLog ?? false;
  }

  protected getTransactions(): CoreTransactions<() => void> {
    return this.getFile().transactions;
  }

  protected affectedRows(result: RunResult): number {
    return result.changes;
  }

  async connect(): Promise<boolean> {
    const path = this.getPath(this.fileName);
    if (!SQLiteFile.isOpen(this, path) && isOldFile(path)) {
      // A module had the name of the app
      if (!this.canMove()) {
        throw this.moveError(path);
      }
      const target = this.getPath(`${this.fileName}.v3`);
      this.log(`Rename ${path} to ${target}`);
      keepOldFile(path, target);
    }
    try {
      this.file = SQLiteFile.open(this, path);
      this.db = this.file.db;
    } catch (e) {
      this.error(e);
      return false;
    }
    try {
      await this.prepareTables();
    } catch (e) {
      await this.disconnect();
      throw e;
    }
    this.setConnected();
    return true;
  }

  private getPath(name: string): string {
    return Path.join(this.folder, `${name}.db`);
  }

  /** In version 3 every module had a file of its own */
  protected async findOldTables(): Promise<string | null> {
    const name = this.getModule().getName();
    // Without a difference between upper and lower case, both can be the same file
    const isSame = name.toLowerCase() === this.fileName;
    const path = this.getPath(isSame ? `${this.fileName}.v3` : name);
    return isOldFile(path) ? path : null;
  }

  protected async moveOldTables(): Promise<void> {
    const path = await this.findOldTables();
    if (path) {
      await this.getFile().exclusive((db) =>
        moveFile(db, path, this.prefix, (message) => this.log(message)),
      );
    }
  }

  protected async createStructure(): Promise<void> {
    this.log('Create new Database');
    await super.createStructure();
  }

  /**
   * The raw connection. While a {@link transaction} runs, its queries are a part of
   * that transaction, even if they are called from somewhere else.
   */
  getRawDBObject(): DbType | null {
    return this.db;
  }

  /**
   * Runs the queries one after another. If one fails, the queries after it do not
   * run. Those before it stay, unless they run in a {@link transaction}.
   */
  async runScripts(...list: RawQuery[]): Promise<RunResult[]> {
    return this.getFile().exclusive((db) =>
      list.map((query) => {
        this.print(query);
        return db.prepare(query.exec).run(query.param);
      }),
    );
  }

  async queryScript<E>(query: RawQuery): Promise<RawQueryResult<E, null>> {
    if (!query.exec) {
      this.warn('Emtpy Query');
      return {
        rows: [],
        meta: null,
      };
    }
    return {
      rows: await this.getFile().exclusive((db) => {
        this.print(query);
        const statement = db.prepare<unknown[], E>(query.exec);
        if (statement.reader) {
          return statement.all(query.param);
        }
        statement.run(query.param);
        return [];
      }),
      meta: null,
    };
  }

  /**
   * SQLite changes many things only by building a table again. With foreign keys,
   * deleting the old one would also delete the rows of other tables that refer to it
   * with `cascade`. So they are off during an update and checked before it is saved.
   */
  async updateTransaction<E>(fn: () => Promise<E>): Promise<E> {
    if (this.isInTransaction()) {
      return this.transaction(fn);
    }
    return this.getFile().rebuild.run(true, () =>
      this.transaction(async () => {
        const before = await this.countBrokenKeys();
        const result = await fn();
        const broken = [...(await this.countBrokenKeys())].filter(
          ([key, count]) => count > (before.get(key) ?? 0),
        );
        if (broken.length > 0) {
          throw this.lError(
            `Rows refer to others that do not exist: ${broken.map(([key]) => key).join(', ')}`,
          );
        }
        return result;
      }),
    );
  }

  private async countBrokenKeys(): Promise<Map<string, number>> {
    const { rows } = await this.queryScript<{ name: string; count: number }>({
      exec: `SELECT "table" || ' -> ' || parent AS name, COUNT(*) AS count
             FROM pragma_foreign_key_check
             GROUP BY 1;`,
      param: [],
    });
    return new Map(rows.map(({ name, count }) => [name, count]));
  }

  /**
   * The file is closed as soon as no module of the kernel uses it any more
   */
  async disconnect(): Promise<boolean> {
    const { file } = this;
    this.unregister();
    if (file) {
      await file.release(this);
      this.file = null;
      this.db = null;
    }
    return true;
  }

  private getFile(): SQLiteFile {
    if (!this.file) {
      throw this.lError('Not connected to the database');
    }
    return this.file;
  }

  private print({ exec, param }: RawQuery): void {
    if (this.printLog) {
      this.verbose(exec, param);
    }
  }
}
