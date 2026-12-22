// Renders docs/architecture/architecture.json into a standalone HTML diagram with Archify.
// Usage: node .github/scripts/build-architecture.mjs <archify.mjs> [output.html]
// The candidate is the source of truth; this only stamps the current commit so
// "open source" links in the diagram point at the code that was actually rendered.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [archify, output = '_site/index.html'] = process.argv.slice(2);
if (!archify) {
  console.error('Usage: node .github/scripts/build-architecture.mjs <path/to/archify.mjs> [output.html]');
  process.exit(2);
}

const candidate = JSON.parse(readFileSync('docs/architecture/architecture.json', 'utf8'));
const revision = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
candidate.meta.output = output;
candidate.meta.repository.revision = revision;

mkdirSync(dirname(output), { recursive: true });
const stamped = join(dirname(output), 'architecture.candidate.json');
writeFileSync(stamped, JSON.stringify(candidate, null, 2));

const run = (args) => execFileSync(process.execPath, [archify, ...args], { stdio: 'inherit' });
// --repo-root checks every source path/line in the candidate still exists, so a
// refactor that moves code fails here and tells the team to refresh the diagram.
run(['deliver', 'architecture', stamped, output, '--repo-root', '.', '--quality', 'showcase', '--json']);
run(['check', output, '--require-provenance', '--json']);
console.log(`Architecture diagram for ${revision.slice(0, 7)} -> ${output}`);
