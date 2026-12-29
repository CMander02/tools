import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function resolveGlobalNodeModules() {
  // Windows runs npm.cmd through the command interpreter. The command is constant.
  const windows = process.platform === 'win32';
  const command = windows ? 'cmd.exe' : 'npm';
  const args = windows ? ['/d', '/c', 'npm root -g'] : ['root', '-g'];
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

function resolvePackageEntry(pkgDir) {
  const pkgJsonPath = join(pkgDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  const exp = pkg.exports;
  let rel = null;
  if (typeof exp === 'string') {
    rel = exp;
  } else if (exp && typeof exp === 'object') {
    const dot = exp['.'] ?? exp;
    if (typeof dot === 'string') {
      rel = dot;
    } else if (dot && typeof dot === 'object') {
      rel = dot.import ?? dot.default ?? dot.node ?? null;
    }
  }
  rel = rel ?? pkg.module ?? pkg.main ?? 'index.js';
  return pathToFileURL(resolve(pkgDir, rel)).href;
}

let globalRoot;

export async function importLocalOrGlobal(name) {
  try {
    return await import(name);
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    globalRoot ??= resolveGlobalNodeModules();
    const pkgDir = join(globalRoot, ...name.split('/'));
    if (!existsSync(join(pkgDir, 'package.json'))) {
      throw new Error('Missing ' + name + '. Run npm install in the general plugin directory.');
    }
    return import(resolvePackageEntry(pkgDir));
  }
}
