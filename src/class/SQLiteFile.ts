import { AsyncLocalStorage } from 'node:async_hooks';
import { CoreSemaphor, CoreTransactions } from '@grandlinex/core';
import Database from 'better-sqlite3';
import type SQLCon from './SQLCon.js';

type User = SQLCon<any, any, any, any, any>;

const files = new WeakMap<object, Map<string, SQLiteFile>>();

/**
 * The database file of an app, all modules of a kernel share it.
 */
export default class SQLiteFile {
  readonly db: Database.Database;

  readonly transactions: CoreTransactions<() => void>;

  /** Set while a transaction without foreign keys opens */
  readonly rebuild = new AsyncLocalStorage<boolean>();

  /**
   * There is only one connection. While a transaction runs on it, all other calls
   * wait, otherwise they would become a part of it.
   */
  private readonly lock = new CoreSemaphor();

  private readonly users = new Set<User>();

  private constructor(path: string, log: User) {
    this.db = new Database(path);
    this.transactions = new CoreTransactions<() => void>({
      begin: async () => {
        const release = await this.lock.request();
        let end = release;
        try {
          const db = this.getOpen();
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
        this.getOpen().exec('COMMIT');
      },
      rollback: async () => {
        // SQLite ends the transaction itself after some errors, such as a full disk
        if (this.getOpen().inTransaction) {
          this.getOpen().exec('ROLLBACK');
        }
      },
      execute: async (_, sql) => {
        this.getOpen().exec(sql);
      },
      end: async (release) => release(),
      onError: (message, error) => log.error(message, error),
    });
  }

  /** Get the file, the first module opens it */
  static open(user: User, path: string): SQLiteFile {
    const kernel = user.getKernel();
    const all = files.get(kernel) ?? new Map<string, SQLiteFile>();
    files.set(kernel, all);
    const file = all.get(path) ?? new SQLiteFile(path, user);
    all.set(path, file);
    file.users.add(user);
    return file;
  }

  static isOpen(user: User, path: string): boolean {
    return files.get(user.getKernel())?.has(path) ?? false;
  }

  /** Give the file back. The last module closes it, after running calls. */
  async release(user: User): Promise<void> {
    this.users.delete(user);
    if (this.users.size > 0) {
      // Wait for the calls of this module
      await this.exclusive(() => {});
      return;
    }
    const all = files.get(user.getKernel());
    all?.forEach((file, path) => {
      if (file === this) {
        all.delete(path);
      }
    });
    await this.exclusive((db) => db.close());
  }

  async exclusive<E>(fn: (db: Database.Database) => E): Promise<E> {
    return this.transactions.statement(
      async () => fn(this.getOpen()),
      async () => {
        const release = await this.lock.request();
        try {
          return fn(this.getOpen());
        } finally {
          release();
        }
      },
    );
  }

  private getOpen(): Database.Database {
    if (!this.db.open) {
      throw new Error('Not connected to the database');
    }
    return this.db;
  }
}
