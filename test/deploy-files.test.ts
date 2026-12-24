import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('.github/workflows/remind.yml', () => {
  it('runs every 15 minutes and on demand', () => {
    const workflow = read('.github/workflows/remind.yml');

    expect(workflow).toContain('- cron: "*/15 * * * *"');
    expect(workflow).toContain('workflow_dispatch:');
  });

  it('POSTs to the production endpoint and fails on an error status', () => {
    // The endpoint answers 405 to anything but POST.
    const workflow = read('.github/workflows/remind.yml');

    expect(workflow).toContain('curl -fsS -X POST ');
    expect(workflow).toContain(
      '-H "Authorization: Bearer $CRON_SECRET" https://www.cyberkids.uz/api/cron/remind\n',
    );
  });

  it('hands the secret to the shell as a variable, never as script text', () => {
    const [before, script] = read('.github/workflows/remind.yml').split('run: |');

    expect(before).toMatch(/env:\n\s+CRON_SECRET: \$\{\{ secrets\.CRON_SECRET \}\}\n/);
    expect(script).not.toContain('${{');
  });

  it('logs only the status code: the run logs of a public repo are public', () => {
    expect(read('.github/workflows/remind.yml')).toContain(' -o /dev/null -w "%{http_code}\\n" ');
  });

  it('has no token permissions, a time limit and no overlapping runs', () => {
    const workflow = read('.github/workflows/remind.yml');

    expect(workflow).toContain('\npermissions: {}\n');
    expect(workflow).toContain('timeout-minutes: 2\n');
    expect(workflow).toContain('concurrency:\n  group: remind\n  cancel-in-progress: false\n');
  });
});

describe('docs/lead-bot.md', () => {
  it('fetches the branch before checking it out', () => {
    expect(read('docs/lead-bot.md')).toContain('git fetch origin\ngit checkout feat/lead-bot\n');
  });
});

describe('.vercelignore', () => {
  it('keeps non-site files off the deployment and nothing the site needs', () => {
    expect(read('.vercelignore').split('\n').filter(Boolean)).toEqual([
      'test/',
      'scripts/',
      'docs/',
      'vitest.config.ts',
      '.superpowers/',
      '*.md',
    ]);
  });
});
