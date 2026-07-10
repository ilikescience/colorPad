#!/usr/bin/env node

import { parseArgs } from 'node:util';
import process from 'node:process';
import { generateScale, fitScale, checkContrast, exportScales, colorToScale } from './src/color/api.js';

// ── Helpers ──

function die(msg) {
  process.stderr.write(`Error: ${msg}\n`);
  process.exit(1);
}

function output(result) {
  if (result?.error) {
    die(result.error);
  }
  const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  process.stdout.write(text + '\n');
}

function toNumber(value, label) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (Number.isNaN(n)) die(`${label} must be a number, got: ${value}`);
  return n;
}

// ── Help text ──

const HELP = `Usage: colorpad <command> [options]

Commands:
  generate <hue>         Generate a color scale from hue/saturation
  fit <hex...>           Fit a scale to existing colors
  contrast <hex1> <hex2> Check WCAG contrast ratio
  export <hue...>        Export scales as CSS/Tailwind/DTCG
  scale <hex...>         Map colors to scale positions

Run colorpad <command> --help for command-specific usage.`;

const HELP_GENERATE = `Usage: colorpad generate <hue> [options]

Generate an accessible color scale from a hue angle.

Arguments:
  hue                    Hue angle 0-360

Options:
  -s, --saturation <n>   Peak saturation 0-1 (default: 0.8)
  -n, --name <name>      Scale name (default: hue-<hue>)
  -b, --background <hex> Background color (default: #ffffff)
      --steps <list>     Comma-separated scale values (default: 0,50,...,1000)
  -f, --format <fmt>     Output format: hex, rgb, full (default: hex)
  -h, --help             Show this help`;

const HELP_FIT = `Usage: colorpad fit <hex...> [options]

Fit an accessible color scale to existing hex colors.

Arguments:
  hex                    One or more hex colors

Options:
  -n, --name <name>      Scale name
  -b, --background <hex> Background color (default: #ffffff)
  -f, --format <fmt>     Output format: hex, rgb, full (default: hex)
  -h, --help             Show this help`;

const HELP_CONTRAST = `Usage: colorpad contrast <hex1> <hex2>

Check the WCAG contrast ratio between two colors.

Arguments:
  hex1                   First hex color
  hex2                   Second hex color

Options:
  -h, --help             Show this help`;

const HELP_EXPORT = `Usage: colorpad export <scale...> [options]

Export one or more color scales.

Arguments:
  scale                  Scale definitions as hue:saturation:name
                         (saturation and name are optional)
                         Examples: 220  220:0.8  220:0.8:blue

Options:
  -f, --format <fmt>     Export format: css, tailwind, dtcg (default: css)
  -b, --background <hex> Background color (default: #ffffff)
  -h, --help             Show this help`;

const HELP_SCALE = `Usage: colorpad scale <hex...> [options]

Map hex colors to their scale positions (0-1000) against a background.

Arguments:
  hex                    One or more hex colors

Options:
  -b, --background <hex> Background color (default: #ffffff)
  -h, --help             Show this help`;

// ── Commands ──

function generate(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      saturation: { type: 'string', short: 's' },
      name: { type: 'string', short: 'n' },
      background: { type: 'string', short: 'b' },
      steps: { type: 'string' },
      format: { type: 'string', short: 'f' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help) { console.log(HELP_GENERATE); return; }
  if (positionals.length === 0) die('Missing required argument: hue\n\n' + HELP_GENERATE);

  const opts = {
    hue: toNumber(positionals[0], 'hue'),
    saturation: toNumber(values.saturation, 'saturation'),
    name: values.name,
    background: values.background,
    format: values.format,
  };

  if (values.steps) {
    opts.steps = values.steps.split(',').map((s) => toNumber(s.trim(), 'step'));
  }

  output(generateScale(opts));
}

function fit(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      name: { type: 'string', short: 'n' },
      background: { type: 'string', short: 'b' },
      format: { type: 'string', short: 'f' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help) { console.log(HELP_FIT); return; }
  if (positionals.length === 0) die('Missing required argument: hex colors\n\n' + HELP_FIT);

  output(fitScale(positionals, {
    name: values.name,
    background: values.background,
    format: values.format,
  }));
}

function contrast(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help) { console.log(HELP_CONTRAST); return; }
  if (positionals.length < 2) die('Missing required arguments: hex1 hex2\n\n' + HELP_CONTRAST);

  output(checkContrast(positionals[0], positionals[1]));
}

function exportCmd(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      format: { type: 'string', short: 'f' },
      background: { type: 'string', short: 'b' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help) { console.log(HELP_EXPORT); return; }
  if (positionals.length === 0) die('Missing required argument: scale definitions\n\n' + HELP_EXPORT);

  const scales = positionals.map((arg) => {
    const parts = arg.split(':');
    const scale = { hue: toNumber(parts[0], 'hue') };
    if (parts[1]) scale.saturation = toNumber(parts[1], 'saturation');
    if (parts[2]) scale.name = parts[2];
    if (values.background) scale.background = values.background;
    return scale;
  });

  output(exportScales(scales, values.format));
}

function scale(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      background: { type: 'string', short: 'b' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help) { console.log(HELP_SCALE); return; }
  if (positionals.length === 0) die('Missing required argument: hex colors\n\n' + HELP_SCALE);

  output(colorToScale(positionals, { background: values.background }));
}

// ── Dispatch ──

const COMMANDS = { generate, fit, contrast, export: exportCmd, scale };

const [subcommand, ...rest] = process.argv.slice(2);

if (!subcommand || subcommand === '--help' || subcommand === '-h') {
  console.log(HELP);
  process.exit(0);
}

const handler = COMMANDS[subcommand];
if (!handler) die(`Unknown command: ${subcommand}\n\n${HELP}`);

try {
  handler(rest);
} catch (err) {
  die(err.message);
}
