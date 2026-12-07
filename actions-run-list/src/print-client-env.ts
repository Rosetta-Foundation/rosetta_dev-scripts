import { homedir } from 'node:os';
import {
  resolveClientTarget,
  shellSingleQuote
} from './utils/instance-boundary.js';

const target = resolveClientTarget(process.env, process.cwd(), homedir());
process.stdout.write(
  `URL=${shellSingleQuote(target.url)}\nTOKEN_FILE=${shellSingleQuote(target.tokenFile)}\n`
);
