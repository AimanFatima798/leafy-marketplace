import { spawn } from 'node:child_process';

function runNodeScript(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          signal
            ? `${script} was terminated by ${signal}.`
            : `${script} exited with code ${code ?? 'unknown'}.`,
        ),
      );
    });
  });
}

if (process.env.RUN_DATABASE_MIGRATIONS_ON_BUILD === 'true') {
  await runNodeScript('scripts/migrate.js');
}

if (process.env.SEED_SAMPLE_PLANTS_ON_BUILD === 'true') {
  await runNodeScript('scripts/seed-sample-plants.js');
}

await runNodeScript('scripts/build-browser.js');
