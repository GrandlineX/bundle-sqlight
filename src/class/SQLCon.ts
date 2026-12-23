import { AsyncLocalStorage } from 'node:async_hooks';
import Path from 'path';
import {
  CoreSemaphor,
  CoreSQLCon,
  CoreTransactions,
  type ICoreCache,
  type ICoreClient,
  type ICoreKernel,
  type ICoreKernelModule,
  type ICorePresenter,
  type IDataBase,
  type RawQuery,
  type RawQueryResult,
} from '@grandlinex/core';
import Database, { type RunResult } from 'better-sqlite3';
import { sqliteDialect } from '../util/index.js';
import SQLiteSchema from './SQLiteSchema.js';

export type DbType = Database.Database;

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

  private readonly path: string;

  /**
   * There is only one connection. While a transaction runs on it, all other calls
   * wait, otherwise they would become a part of it.
   */
  private readonly lock = new CoreSemaphor();

  private readonly transactions: CoreTransactions<() => void>;

  /** Set while {@link updateTransaction} opens its transaction */
  private readonly rebuild = new AsyncLocalStorage<boolean>();

  constructor(
    module: ICoreKernelModule<any, any, any, any, any>,
    dbversion: string,
    printLog = false,
  ) {
    super(dbversion, 'main', module);
    const store = module.getKernel().getConfigStore();
    const path = store.get('GLOBAL_PATH_DB');
    if (!path) {
      this.error('Cant get db path from store');
      throw new Error('Cant get db path from store');
    }
    this.path = Path.join(path, `${module.getName()}.db`);
    this.db = null;
    this.printLog = printLog;
    this.transactions = new CoreTransactions<() => void>({
      begin: async () => {
        const release = await this.lock.request();
        let end = release;
        try {
          const db = this.getOpenDb();
          if (this.rebuild.getStore()) {
            // Has no effect within a transaction
            const old = db.pragma('foreign_keys', { simple: true });
            db.pragma('foreign_keys = OFF');
            end = () => {
              if (db.open) {
                db.pragma(`foreign_keys = ${old}`);
              }
              release();
            };
          }
          db.exec('BEGIN IMMEDIATE');
        } catch (e) {
          end();
          throw e;
        }
        return end;
      },
      commit: async () => {
        this.getOpenDb().exec('COMMIT');
      },
      rollback: async () => {
        // SQLite ends the transaction itself after some errors, such as a full disk
        if (this.getOpenDb().inTransaction) {
          this.getOpenDb().exec('ROLLBACK');
        }
      },
      execute: async (_, sql) => {
        this.getOpenDb().exec(sql);
      },
      end: async (release) => release(),
      onError: (message, error) => this.error(message, error),
    });
  }

  protected getTransactions(): CoreTransactions<() => void> {
    return this.transactions;
  }

  protected affectedRows(result: RunResult): number {
    return result.changes;
  }

  async connect(): Promise<boolean> {
    try {
      this.db = new Database(this.path, {
        verbose: (message, additionalArgs) => {
          if (this.printLog) {
            this.verbose(message, additionalArgs);
          }
        },
      });
    } catch (e) {
      this.error(e);
      return false;
    }
    this.setConnected();
    const config = this.db
      .prepare(
        `SELECT name
         FROM ${this.schemaName}.sqlite_master
         WHERE type = 'table' AND name = 'config';`,
      )
      .get();
    this.setNew(!config);
    return !config || this.configExist('dbversion');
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
    return this.exclusive((db) =>
      list.map(({ exec, param }) => db.prepare(exec).run(param)),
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
      rows: await this.exclusive((db) => {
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
    return this.rebuild.run(true, () =>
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

  async disconnect(): Promise<boolean> {
    if (this.db) {
      await this.exclusive((db) => db.close());
      this.db = null;
    }
    return true;
  }

  private getOpenDb(): DbType {
    if (!this.db) {
      throw this.lError('Not connected to the database');
    }
    return this.db;
  }

  private async exclusive<E>(fn: (db: DbType) => E): Promise<E> {
    return this.transactions.statement(
      async () => fn(this.getOpenDb()),
      async () => {
        const release = await this.lock.request();
        try {
          return fn(this.getOpenDb());
        } finally {
          release();
        }
      },
    );
  }
}
