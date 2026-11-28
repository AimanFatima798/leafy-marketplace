import crypto from 'node:crypto';

function encryptionKey(encodedKey) {
  const encoding = /^[a-f0-9]{64}$/i.test(encodedKey) ? 'hex' : 'base64';
  const key = Buffer.from(encodedKey, encoding);
  if (key.length !== 32)
    throw new Error('PUSH_SUBSCRIPTION_ENCRYPTION_KEY must contain exactly 32 bytes');
  return key;
}

export function subscriptionEndpointHash(endpoint) {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

export function encryptPushSubscription(subscription, encodedKey) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(encodedKey), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(subscription), 'utf8'),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted].map((value) => value.toString('base64url')).join('.');
}

export function decryptPushSubscription(value, encodedKey) {
  const [ivText, tagText, encryptedText] = value.split('.');
  if (!ivText || !tagText || !encryptedText) throw new Error('Invalid encrypted push subscription');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(encodedKey),
    Buffer.from(ivText, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(encryptedText, 'base64url')),
      decipher.final(),
    ]).toString('utf8'),
  );
}
