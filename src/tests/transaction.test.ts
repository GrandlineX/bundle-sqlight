import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { CoreKernelModule, type ICoreKernel } from '@grandlinex/core';
import { TestKernel, TestLib } from '@grandlinex/core/dev';
import { SQLCon } from '../index.js';

class Mod extends CoreKernelModule<ICoreKernel<any>, any, null, null, null> {
  async initModule(): Promise<void> {
    this.debug('init');
  }
}

const temp = mkdtempSync(path.join(tmpdir(), 'glx-sqlite-'));
const kernel = new TestKernel('TestKernel', 'tkernel', __dirname);
kernel.getConfigStore().set('GLOBAL_PATH_DB', temp);

afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

const options: Parameters<typeof TestLib.testTransaction>[0] = {
  kernel,
  create: (mod, version) => new SQLCon(mod, version),
};
TestLib.testTransaction(options);
TestLib.testSQL(options);
TestLib.testQuery(options);
TestLib.testQueue(options);
TestLib.testSchema(options);

test('disconnect waits for a running transaction', async () => {
  const db = new SQLCon(new Mod('close', kernel), '0');
  await db.start();
  let started: () => void = () => {};
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const transaction = db.transaction(async () => {
    started();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    await db.setConfig('x', '1');
  });
  await running;
  await db.disconnect();
  await transaction;
  await expect(db.getConfig('x')).rejects.toThrow('Not connected');
  await db.start();
  expect((await db.getConfig('x'))?.c_value).toBe('1');
  await db.disconnect();
});
