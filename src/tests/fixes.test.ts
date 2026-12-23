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
