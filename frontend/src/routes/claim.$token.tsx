/**
 * @file claim.$token.tsx
 * @description `/claim/<secret>`: the one-hour link Yard hands out after setting Lighthouse up. Public: the secret is the credential.
 */
/* eslint-disable react-refresh/only-export-components -- a route module exports Route next to its page component, as TanStack Router requires */
import { createFileRoute } from '@tanstack/react-router';
import { ClaimForm } from '@/components/auth/ClaimForm';

function ClaimPage() {
  const { token } = Route.useParams();
  return <ClaimForm secret={token} />;
}

export const Route = createFileRoute('/claim/$token')({
  component: ClaimPage,
});
