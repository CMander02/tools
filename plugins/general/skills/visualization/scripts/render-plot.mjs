#!/usr/bin/env node
import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { importLocalOrGlobal } from './load-package.mjs';

function serialize(node) {
  // HTML serializers can omit the namespace required by a standalone SVG file.
  if (node.localName === 'svg') node.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return node.outerHTML;
}

export async function createPlotRunner() {
  const Plot = await importLocalOrGlobal('@observablehq/plot');
  const { parseHTML } = await importLocalOrGlobal('linkedom');
  const { document } = parseHTML('<!DOCTYPE html><html><body></body></html>');

  function renderSvg(options) {
    const mergedStyle = {
      background: 'transparent',
      color: 'var(--foreground, currentColor)',
      fontSize: '12px',
      ...(options.style ?? {}),
    };
    const node = Plot.plot({
      ...options,
      document,
      style: mergedStyle,
    });
    return serialize(node);
  }

  return { Plot, document, renderSvg };
}

function parseArgs(argv) {
  const opts = { spec: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && i + 1 < argv.length) {
      opts.out = argv[++i];
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (!arg.startsWith('-') && !opts.spec) {
      opts.spec = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.spec) {
    console.log(
      'Usage:\n' +
      '  node render-plot.mjs <spec.mjs> [--out <chart.svg>]\n\n' +
      'Where <spec.mjs> exports a default function: export default (Plot) => ({ width: 640, marks: [...] })'
    );
    if (!opts.help) process.exitCode = 1;
    return;
  }

  const { Plot, document, renderSvg } = await createPlotRunner();
  const mod = await import(pathToFileURL(resolve(opts.spec)).href);
  if (typeof mod.default !== 'function') {
    throw new Error(`${opts.spec} must export a default function: export default (Plot, { document }) => plotOptions`);
  }

  const result = await mod.default(Plot, { document, renderSvg });
  const svg = typeof result === 'string'
    ? result
    : result && typeof result.outerHTML === 'string'
      ? serialize(result)
      : renderSvg(result);

  if (opts.out) {
    writeFileSync(opts.out, svg, 'utf8');
  } else {
    process.stdout.write(svg);
  }
}

if (existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`[render-plot] ${err.message}`);
    process.exitCode = 1;
  });
}
