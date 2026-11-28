import crypto from 'node:crypto';
import * as webPush from 'web-push';

const vapid = webPush.generateVAPIDKeys();
process.stdout.write(`VAPID_PUBLIC_KEY=${vapid.publicKey}\n`);
process.stdout.write(`VAPID_PRIVATE_KEY=${vapid.privateKey}\n`);
process.stdout.write(
  `PUSH_SUBSCRIPTION_ENCRYPTION_KEY=${crypto.randomBytes(32).toString('base64')}\n`,
);
