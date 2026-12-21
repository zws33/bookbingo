import { signInWithCustomToken } from 'firebase/auth';
import z from 'zod/v4';
import { auth, AUTH_EMULATOR_URL, firebaseProjectId } from './firebase';

export interface EmulatorAccount {
  uid: string;
  displayName: string;
}

const EmulatorAccountsSchema = z.object({
  userInfo: z
    .array(
      z.object({
        localId: z.string(),
        displayName: z.string().optional(),
      }),
    )
    .default([]),
});

export async function listEmulatorAccounts(): Promise<EmulatorAccount[]> {
  const response = await fetch(
    `${AUTH_EMULATOR_URL}/identitytoolkit.googleapis.com/v1/projects/${firebaseProjectId}/accounts:query`,
    {
      method: 'POST',
      headers: {
        authorization: 'Bearer owner',
        'content-type': 'application/json',
      },
      body: '{}',
    },
  );
  const { userInfo } = EmulatorAccountsSchema.parse(await response.json());
  return userInfo
    .map((info) => ({
      uid: info.localId,
      displayName: info.displayName ?? info.localId,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

// The Auth emulator does not check custom token signatures.
function unsignedCustomToken(uid: string): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'none', typ: 'JWT' });
  const payload = encode({
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    iss: 'emulator',
    sub: 'emulator',
    uid,
  });
  return `${header}.${payload}.`;
}

export async function signInAsEmulatorAccount(uid: string): Promise<void> {
  await signInWithCustomToken(auth, unsignedCustomToken(uid));
}
