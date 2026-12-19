/**
 * @file suite.callback.tsx
 * @description `/suite/callback`: Yard's sign-in comes back here with a token in the address fragment. Public: the token is the credential.
 */
import { createFileRoute } from '@tanstack/react-router';
import { SuiteCallback } from '@/components/auth/SuiteCallback';

export const Route = createFileRoute('/suite/callback')({
  component: SuiteCallback,
});
