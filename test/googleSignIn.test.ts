import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { createNonce } from '../src/googleSignIn.ts';

test("Google gets the nonce's SHA-256 in hex, which is how Supabase checks it", async () => {
  const { raw, hashed } = await createNonce();
  expect(hashed).toBe(createHash('sha256').update(raw).digest('hex'));
});

test('every sign-in gets its own nonce', async () => {
  const nonces = await Promise.all(Array.from({ length: 20 }, createNonce));
  expect(new Set(nonces.map((nonce) => nonce.raw)).size).toBe(20);
});
