import { createNodeFs } from './node-fs';
import { runCli } from './run';

process.exitCode = await runCli(process.argv.slice(2), createNodeFs(), { out: line => console.log(line), err: line => console.error(line) });
