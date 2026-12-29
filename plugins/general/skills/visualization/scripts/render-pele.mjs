#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { importLocalOrGlobal } from './load-package.mjs';

export function loadPele() {
  return importLocalOrGlobal('pele');
}

function parseArgs(argv) {
  const opts = { input: null, code: null, out: null, idPrefix: 'pele' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--code' && i + 1 < argv.length) {
      opts.code = argv[++i];
    } else if (arg === '--out' && i + 1 < argv.length) {
      opts.out = argv[++i];
    } else if (arg === '--id-prefix' && i + 1 < argv.length) {
      opts.idPrefix = argv[++i];
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (!arg.startsWith('-') && !opts.input) {
      opts.input = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage:\n' +
      '  node render-pele.mjs <diagram.mmd> [--out <diagram.svg>] [--id-prefix <prefix>]\n' +
      '  node render-pele.mjs --code "flowchart LR; A-->B" [--out <diagram.svg>]\n' +
      '  cat diagram.mmd | node render-pele.mjs'
    );
    return;
  }

  let source = opts.code;
  if (source == null && opts.input) {
    source = readFileSync(opts.input, 'utf8');
  }
  if (source == null) {
    if (process.stdin.isTTY) {
      throw new Error('Pass <diagram.mmd>, --code "<mermaid>", or pipe Mermaid source via stdin.');
    }
    source = readFileSync(0, 'utf8');
  }

  const { render } = await loadPele();
  const { svg } = render(source, {
    idPrefix: opts.idPrefix,
    links: false,
    images: false,
  });

  if (opts.out) {
    writeFileSync(opts.out, svg, 'utf8');
  } else {
    process.stdout.write(svg);
  }
}

if (existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[render-pele] ${err.message}`);
    process.exitCode = 1;
  });
}
