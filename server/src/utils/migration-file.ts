import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, lstat, open, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { BigIntStats } from 'node:fs';

const execute = promisify(execFile);
const attributes = ['birthtimeNs', 'mtimeNs', 'atimeNs', 'size', 'uid', 'gid', 'mode'] as const;

function verifyAttributes(source: BigIntStats, target: BigIntStats, copied = false, edited = false) {
  for (const key of attributes) {
    if ((copied && key === 'birthtimeNs') || (edited && key === 'size')) continue;
    if (source[key] !== target[key]) throw new Error(`Cannot preserve file attribute: ${key}`);
  }
}

async function verifyIdentity(path: string, expected: BigIntStats) {
  const current = await lstat(path, { bigint: true });
  if (!current.isFile() || current.dev !== expected.dev || current.ino !== expected.ino) {
    throw new Error('File identity changed during migration');
  }
  return current;
}

export async function stageMigrationFile(source: string, target: string, mediaBirth?: bigint) {
  const original = await lstat(source, { bigint: true });
  if (!original.isFile()) throw new Error('Migration requires a regular file');
  let identity = original;
  let copied = false;
  let needsCopy = mediaBirth !== undefined;
  if (!needsCopy) {
    try {
      await link(source, target);
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'EXDEV') throw cause;
      needsCopy = true;
    }
  }
  if (needsCopy) {
    if (original.birthtimeNs <= 0n) throw new Error('Source creation time is unavailable');
    const temporary = join(dirname(target), '.immich-' + randomUUID() + '.tmp');
    const handle = await open(temporary, 'wx', 0o600);
    try {
      identity = await handle.stat({ bigint: true });
      await execute('/opt/immich-migration/bin/python', ['/opt/immich-migration/copy.py', source, temporary, String(original.birthtimeNs), ...(mediaBirth === undefined ? [] : [String(mediaBirth)])]);
      const current = await verifyIdentity(source, original);
      if (current.ctimeNs !== original.ctimeNs) throw new Error('Source changed while copying');
      verifyAttributes(original, await verifyIdentity(temporary, identity), true, mediaBirth !== undefined);
      await link(temporary, target);
      copied = true;
    } finally {
      await handle.close();
      await verifyIdentity(temporary, identity);
      await unlink(temporary);
    }
  }
  const staged = await verifyIdentity(target, identity);
  const verify = async () => {
    const current = await verifyIdentity(source, original);
    if (copied && current.ctimeNs !== original.ctimeNs) throw new Error('Source changed since verification');
    verifyAttributes(original, current);
    const retained = await verifyIdentity(target, identity);
    if (copied && retained.ctimeNs !== staged.ctimeNs) throw new Error('Destination changed since verification');
    verifyAttributes(staged, retained);
  };
  const rollback = async () => {
    await verifyIdentity(target, identity);
    await unlink(target);
  };
  try {
    await verify();
  } catch (error) {
    await rollback();
    throw error;
  }
  return { fallbackBirth: staged.birthtimeNs === original.birthtimeNs ? undefined : original.birthtimeNs, verify, rollback, finish: async () => {
    await verify();
    await unlink(source);
  } };
}


export async function stageGeneratedSidecar(target: string, birth: bigint) {
  const temporary = join(dirname(target), '.immich-' + randomUUID() + '.tmp');
  const handle = await open(temporary, 'wx', 0o600);
  const identity = await handle.stat({ bigint: true });
  try {
    await execute('/opt/immich-migration/bin/python', ['/opt/immich-migration/copy.py', '', temporary, '0', String(birth)]);
    await handle.sync();
    await link(temporary, target);
  } finally {
    await handle.close();
    await verifyIdentity(temporary, identity);
    await unlink(temporary);
  }
  const staged = await verifyIdentity(target, identity);
  const verify = async () => { verifyAttributes(staged, await verifyIdentity(target, identity)); };
  const rollback = async () => { await verifyIdentity(target, identity); await unlink(target); };
  return { fallbackBirth: undefined, verify, rollback, finish: verify };
}
