import { useQuery } from '@tanstack/react-query';
import { log } from '@bookbingo/lib-util';
import {
  listEmulatorAccounts,
  signInAsEmulatorAccount,
} from '../lib/emulatorAuth';
import { Button } from './ui/Button';

export function EmulatorSignIn() {
  const { data: accounts, error } = useQuery({
    queryKey: ['emulatorAccounts'],
    queryFn: listEmulatorAccounts,
  });

  const signIn = (uid: string) => {
    signInAsEmulatorAccount(uid).catch((err) => {
      log.error('Emulator sign in error:', err);
    });
  };

  return (
    <section
      aria-labelledby="emulator-sign-in"
      className="mx-auto mt-10 max-w-sm rounded-lg border border-dashed border-outline p-4"
    >
      <h3
        id="emulator-sign-in"
        className="mb-3 text-body-sm font-bold text-on-surface-variant"
      >
        Sign in as a local test user
      </h3>
      {error && (
        <p className="text-body-sm text-error">
          Could not reach the Auth emulator.
        </p>
      )}
      {accounts?.length === 0 && (
        <p className="text-body-sm text-on-surface-variant">
          No accounts yet. Run pnpm run seed:local.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {accounts?.map((account) => (
          <li key={account.uid}>
            <Button
              variant="outline"
              className="w-full justify-center"
              onClick={() => signIn(account.uid)}
            >
              {account.displayName}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
