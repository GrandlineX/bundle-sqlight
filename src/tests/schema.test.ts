import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, expect, test } from 'vitest';
import {
  Column,
  CoreEntity,
  CoreKernelModule,
  Entity,
  type ICoreKernel,
} from '@grandlinex/core';
import { TestKernel } from '@grandlinex/core/dev';
import { SQLCon } from '../index.js';
import { findChecks } from '../util/checks.js';

class Mod extends CoreKernelModule<ICoreKernel<any>, any, null, null, null> {
  async initModule(): Promise<void> {
    this.debug('init');
  }
}

@Entity('Parent')
class Parent extends CoreEntity {
  @Column({ dataType: 'string' })
  name: string;

  constructor(name = '') {
    super();
    this.name = name;
  }
}

@Entity('Child')
class Child extends CoreEntity {
  @Column({ dataType: 'uuid', references: () => Parent, onDelete: 'cascade' })
  parent: string;

  constructor(parent = '') {
    super();
    this.parent = parent;
  }
}

const temp = mkdtempSync(path.join(tmpdir(), 'glx-sqlite-'));
const kernel = new TestKernel('TestKernel', 'tkernel', __dirname);
kernel.getConfigStore().set('GLOBAL_PATH_DB', temp);

let count = 0;
let db: SQLCon;
let parent: Parent;

const foreignKeys = () =>
  db.getRawDBObject()!.pragma('foreign_keys', { simple: true });
const children = async () =>
  (await db.getEntityWrapper('Child').getObjList()).length;

beforeEach(async () => {
  await db?.disconnect();
  count += 1;
  kernel.getConfigStore().set('DB_SCHEMA', `s${count}`);
  db = new SQLCon(new Mod('m', kernel), '0');
  db.registerEntity(new Parent());
  db.registerEntity(new Child());
  await db.start();
  parent = await db
    .getEntityWrapper<Parent>('Parent')
    .createObject(new Parent('a'));
  await db
    .getEntityWrapper<Child>('Child')
    .createObject(new Child(parent.e_id));
});

afterAll(async () => {
  await db.disconnect();
  rmSync(temp, { recursive: true, force: true });
});

test('building a table again keeps the rows, views and triggers', async () => {
  const raw = db.getRawDBObject()!;
  raw.exec(`
    CREATE VIEW names AS SELECT name FROM m_parent;
    CREATE TABLE log(x TEXT);
    CREATE TRIGGER parent_log AFTER INSERT ON m_parent BEGIN INSERT INTO log VALUES (new.name); END;
    CREATE INDEX own ON m_parent (lower(name)) WHERE name <> 'z';`);
  await db.getSchema().addUnique('Parent', 'name');
  expect(await children()).toBe(1);
  expect(foreignKeys()).toBe(1);
  expect(raw.prepare('SELECT * FROM names').all()).toEqual([{ name: 'a' }]);
  await db.getEntityWrapper<Parent>('Parent').createObject(new Parent('b'));
  expect(raw.prepare('SELECT * FROM log').all()).toEqual([{ x: 'b' }]);
  expect(
    raw.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'own'`).all(),
  ).toHaveLength(1);
  // The rule still points to the new table
  await db.getEntityWrapper('Parent').delete(parent.e_id);
  expect(await children()).toBe(0);
});

test('a normal transaction refuses it', async () => {
  await expect(
    db.transaction(() => db.getSchema().addUnique('Parent', 'name')),
  ).rejects.toThrow('CoreDBUpdate');
  expect(await children()).toBe(1);
});

test('an update cannot leave rows without a target', async () => {
  await expect(
    db.updateTransaction(async () => {
      await db.runScripts({ exec: 'DELETE FROM m_parent;', param: [] });
    }),
  ).rejects.toThrow('m_child -> m_parent');
  expect(await db.getEntityWrapper('Parent').getObjList()).toHaveLength(1);
  expect(foreignKeys()).toBe(1);
});

test('foreign keys stay on for everything around an update', async () => {
  const wrapper = db.getEntityWrapper<Child>('Child');
  const results = await Promise.allSettled([
    db.updateTransaction(() => db.getSchema().addUnique('Parent', 'name')),
    wrapper.createObject(new Child('missing')),
    db.updateTransaction(() => db.getSchema().addIndex('Child', 'e_id')),
    db.transaction(() => wrapper.createObject(new Child('missing'))),
  ]);
  expect(results.map((el) => el.status)).toEqual([
    'fulfilled',
    'rejected',
    'fulfilled',
    'rejected',
  ]);
  expect(foreignKeys()).toBe(1);
});

test('a table with parts that would get lost is not built again', async () => {
  db.getRawDBObject()!.exec(
    'DROP TABLE m_child; DROP TABLE m_parent; CREATE TABLE m_parent (e_id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE);',
  );
  await expect(db.getSchema().addUnique('Parent', 'name')).rejects.toThrow(
    'COLLATE',
  );
});

test('checks are read from the text of the table', () => {
  expect(
    findChecks(
      `CREATE TABLE a (b TEXT DEFAULT 'CHECK (1)', CONSTRAINT c CHECK (b IN ('(', ')') AND (b > 1)), CHECK (b))`,
    ),
  ).toEqual([
    { name: 'c', expression: `b IN ('(', ')') AND (b > 1)` },
    { name: 'check_2', expression: 'b' },
  ]);
});
