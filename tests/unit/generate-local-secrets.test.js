import { describe, expect, it } from 'vitest';
import { replaceApplicationSecrets } from '../../scripts/generate-local-secrets.js';

describe('local secret generation', () => {
  it('replaces existing secrets without changing unrelated configuration', () => {
    const secrets = [
      'session-secret-with-more-than-32-characters',
      'cookie-secret-with-more-than-32-characters',
    ];
    const content = [
      'DATABASE_URL=mysql://localhost/leafy',
      'SESSION_SECRET=short',
      'COOKIE_SECRET=also-short',
      'PORT=3000',
      '',
    ].join('\n');

    const updated = replaceApplicationSecrets(content, () => secrets.shift());

    expect(updated).toContain('SESSION_SECRET=session-secret-with-more-than-32-characters');
    expect(updated).toContain('COOKIE_SECRET=cookie-secret-with-more-than-32-characters');
    expect(updated).toContain('DATABASE_URL=mysql://localhost/leafy');
    expect(updated).toContain('PORT=3000');
    expect(updated.match(/^SESSION_SECRET=/gm)).toHaveLength(1);
    expect(updated.match(/^COOKIE_SECRET=/gm)).toHaveLength(1);
  });

  it('adds missing secrets and guarantees different values', () => {
    const secrets = ['same-secret', 'same-secret', 'different-secret'];
    const updated = replaceApplicationSecrets('PORT=3000\n', () => secrets.shift());

    expect(updated).toContain('SESSION_SECRET=same-secret');
    expect(updated).toContain('COOKIE_SECRET=different-secret');
  });
});
