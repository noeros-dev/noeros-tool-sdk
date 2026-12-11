import type { Stats } from 'node:fs';

/** Move managed Tool Creator state while keeping bundles and approvals byte-identical. */
export async function migrateToolStorage(workspace: string): Promise<void> {
  const fs = await import('node:fs/promises');
  const { join, resolve } = await import('node:path');
  const root = resolve(workspace);
  const legacy = join(root, '.z2q');
  const canonical = join(root, '.noeros');

  async function entry(path: string): Promise<Stats | undefined> {
    try {
      return await fs.lstat(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return undefined;
    }
  }

  async function directory(path: string): Promise<boolean> {
    const info = await entry(path);
    if (info === undefined) return false;
    if (!info.isDirectory()) throw new Error(`Tool storage must be a regular directory: ${path}`);
    return true;
  }

  if (!(await directory(legacy))) return;
  const hasCanonical = await directory(canonical);
  const moves: Array<{ from: string; to: string }> = [];
  const empty: string[] = [];

  for (const name of ['tools', 'proposals']) {
    const from = join(legacy, name);
    const to = join(canonical, name);
    if (!(await directory(from))) continue;
    if (!(await directory(to))) {
      moves.push({ from, to });
      continue;
    }
    for (const child of await fs.readdir(from)) {
      moves.push({ from: join(from, child), to: join(to, child) });
    }
    empty.push(from);
  }

  for (const { from, to } of moves) {
    if (await entry(to) !== undefined && await entry(from) !== undefined) {
      throw new Error(`Noeros Tool SDK storage overlaps at ${from} and ${to}; resolve the overlap before migrating.`);
    }
  }
  if (moves.length > 0 && !hasCanonical) {
    await fs.mkdir(canonical, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    await directory(canonical);
  }
  for (const { from, to } of moves) {
    if (await entry(from) === undefined && await entry(to) !== undefined) continue;
    if (await entry(to) !== undefined) throw new Error(`Tool storage destination already exists: ${to}`);
    await fs.rename(from, to);
  }
  for (const dir of [...empty, legacy]) {
    try {
      await fs.rmdir(dir);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTEMPTY') throw error;
    }
  }
}
