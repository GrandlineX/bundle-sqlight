import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import {
  Column,
  CoreEntity,
  CoreKernelModule,
  Entity,
  type ICoreKernel,
} from '@grandlinex/core';
import { TestKernel } from '@grandlinex/core/dev';
import { SQLCon } from '../index.js';

@Entity('Tag')
class Tag extends CoreEntity {
  @Column({ dataType: 'string', unique: true })
  name: string;

  constructor(name = '') {
    super();
    this.name = name;
  }
}

@Entity('Flag')
class Flag extends CoreEntity {
  @Column({ dataType: 'boolean', canBeNull: true })
  active: boolean | null = null;

  @Column({ dataType: 'json', canBeNull: true })
  data: any = null;

  constructor() {
    super();
  }
}

class Mod extends CoreKernelModule<ICoreKernel<any>, any, null, null, null> {
  async initModule(): Promise<void> {
    this.debug('init');
  }
}

const temp = mkdtempSync(path.join(tmpdir(), 'glx-sqlite-'));

afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

async function createTags() {
  const kernel = new TestKernel('TestKernel', 'tkernel', __dirname);
  kernel
    .getConfigStore()
    .set('GLOBAL_PATH_DB', mkdtempSync(path.join(temp, 'db-')));
  const db = new SQLCon(new Mod('fixes', kernel), '0');
  const tags = db.registerEntity(new Tag());
  await db.start();
  return { db, tags };
}

test('updateObjectBulk throws if the database refuses the change', async () => {
  const { db, tags } = await createTags();
  const a = await tags.createObject(new Tag('a'));
  const b = await tags.createObject(new Tag('b'));
  await expect(
    tags.updateObjectBulk([a.e_id, b.e_id], { name: 'c' }),
  ).rejects.toThrow('UNIQUE');
  await db.disconnect();
});

test('search with an empty list', async () => {
  const { db, tags } = await createTags();
  await tags.createObject(new Tag('a'));
  const count = (mode: 'in' | 'notIn') =>
    tags.count({ name: { mode, value: [] } });
  expect(await count('in')).toBe(0);
  expect(await count('notIn')).toBe(1);
  await db.disconnect();
});

test('a start that failed halfway is repeated from the beginning', async () => {
  const kernel = new TestKernel('TestKernel', 'tkernel', __dirname);
  kernel
    .getConfigStore()
    .set('GLOBAL_PATH_DB', mkdtempSync(path.join(temp, 'db-')));
  let fail = true;
  class HalfDb extends SQLCon {
    async initNewDB(): Promise<void> {
      if (fail) {
        throw new Error('init failed');
      }
      await this.setConfig('ready', 'yes');
    }
  }
  const create = () => {
    const db = new HalfDb(new Mod('half', kernel), '0');
    return { db, tags: db.registerEntity(new Tag()) };
  };
  const first = create();
  await expect(first.db.start()).rejects.toThrow('init failed');
  await first.db.disconnect();

  fail = false;
  const { db, tags } = create();
  await db.start();
  expect((await db.getConfig('ready'))?.c_value).toBe('yes');
  expect(await tags.count()).toBe(0);
  await db.disconnect();
});

test('a value with a quote can be stored in the config', async () => {
  const { db } = await createTags();
  await db.setConfig("o'neil", "it's");
  expect((await db.getConfig("o'neil"))?.c_value).toBe("it's");
  await db.disconnect();
});

test('a search for null finds empty fields', async () => {
  const kernel = new TestKernel('TestKernel', 'tkernel', __dirname);
  kernel
    .getConfigStore()
    .set('GLOBAL_PATH_DB', mkdtempSync(path.join(temp, 'db-')));
  const db = new SQLCon(new Mod('flags', kernel), '0');
  const flags = db.registerEntity(new Flag());
  await db.start();
  await db.runScripts({
    exec: `INSERT INTO main.flags_flag (e_id, active, data) VALUES ('1', NULL, NULL), ('2', 1, '{}');`,
    param: [],
  });
  expect(await flags.count({ active: null })).toBe(1);
  expect(await flags.count({ data: null })).toBe(1);
  expect(await flags.count({ data: { mode: 'not', value: null } })).toBe(1);
  await db.disconnect();
});
