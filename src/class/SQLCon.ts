import Path from 'path';
import {
  CoreEntity,
  CoreSemaphor,
  CoreSQLCon,
  CoreTransactions,
  getColumnMeta,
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
import { mappingWithDataType, sqliteDialect } from '../util/index.js';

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

  protected readonly dialect = sqliteDialect;

  private readonly path: string;

  /**
   * There is only one connection. While a transaction runs on it, all other calls
   * wait, otherwise they would become a part of it.
   */
  private readonly lock = new CoreSemaphor();

  private readonly transactions: CoreTransactions<() => void>;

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
        try {
          this.getOpenDb().exec('BEGIN IMMEDIATE');
        } catch (e) {
          release();
          throw e;
        }
        return release;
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

  transformEntityKeys<E extends CoreEntity>(entity: E): string {
    const keys: (keyof E)[] = Object.keys(entity) as (keyof E)[];
    const out: string[] = [];

    keys.forEach((key) => {
      const meta = getColumnMeta(entity, key);
      if (key === 'e_id') {
        out.push(`e_id TEXT PRIMARY KEY`);
      } else if (meta?.dataType) {
        mappingWithDataType(meta, out, key);
      } else {
        const type = typeof entity[key];
        switch (type) {
          case 'bigint':
          case 'number':
            out.push(`${String(key)} INTEGER NOT NULL`);
            break;
          case 'string':
            out.push(`${String(key)} TEXT NOT NULL`);
            break;
          default:
            throw Error('TypeNotSupported');
        }
      }
    });

    return out.join(',\n');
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
      rows: await this.exclusive((db) =>
        db.prepare<unknown[], E>(query.exec).all(query.param),
      ),
      meta: null,
    };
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
