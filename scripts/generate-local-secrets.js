import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const environmentPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');

function setEnvironmentValue(content, key, value) {
  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const updatedLines = [];
  let replaced = false;

  for (const line of lines) {
    if (line.startsWith(`${key}=`)) {
      if (!replaced) {
        updatedLines.push(`${key}=${value}`);
        replaced = true;
      }
      continue;
    }
    updatedLines.push(line);
  }

  if (!replaced) {
    if (updatedLines.at(-1) !== '') updatedLines.push('');
    updatedLines.push(`${key}=${value}`);
  }

  return `${updatedLines.join(newline).replace(/(?:\r?\n)+$/, '')}${newline}`;
}

export function replaceApplicationSecrets(content, createSecret) {
  const generate = createSecret ?? (() => crypto.randomBytes(48).toString('base64url'));
  const sessionSecret = generate();
  let cookieSecret = generate();
  while (cookieSecret === sessionSecret) cookieSecret = generate();

  return setEnvironmentValue(
    setEnvironmentValue(content, 'SESSION_SECRET', sessionSecret),
    'COOKIE_SECRET',
    cookieSecret,
  );
}

async function generateLocalSecrets() {
  let content;
  try {
    content = await fs.readFile(environmentPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error('Create .env from .env.example before generating secrets.', {
        cause: error,
      });
    }
    throw error;
  }

  await fs.writeFile(environmentPath, replaceApplicationSecrets(content), {
    encoding: 'utf8',
    mode: 0o600,
  });
  process.stdout.write('Generated new local session and cookie secrets in .env.\n');
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  generateLocalSecrets().catch((error) => {
    process.stderr.write(`Secret generation failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
