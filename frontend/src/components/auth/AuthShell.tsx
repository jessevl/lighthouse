/**
 * @file AuthShell.tsx
 * @description The layout every signed-out screen sits in, on Frameer's AuthShell in its default `split` layout (the one Drift, Harbour and Yard use): the form on the left under the Lighthouse brand (Frameer's AuthBrand) and a chip naming this server ("news.home.lan · online · v1.2", Frameer's serverStatusLine from the health probe), a footnote at the foot, and on wide screens the art on the right (SignInArt). The footnote and the art are Lighthouse's; the layout, the brand and the heading order are Frameer's.
 * Used by: LoginForm and ClaimForm.
 */
import type { ReactNode } from 'react';
import { AuthBrand, AuthShell as FrameerAuthShell, ServerStatusChip, serverStatusLine } from '@frameer/shell';
import { SignInArt } from './SignInArt';
import type { ServerConnection } from './useServerConnection';

interface AuthShellProps {
  title: string;
  subtitle?: string;
  connection: ServerConnection;
  children: ReactNode;
}

const BRAND = <AuthBrand app="lighthouse" name="Lighthouse" />;

export function AuthShell({ title, subtitle, connection, children }: AuthShellProps) {
  const line = serverStatusLine({ name: connection.host, version: connection.version, loading: connection.state === 'checking', failed: connection.state === 'failed' });
  return (
    <FrameerAuthShell
      brand={BRAND}
      status={<ServerStatusChip online={line.online}>{line.text}</ServerStatusChip>}
      title={title}
      subtitle={subtitle}
      footnote="Your feeds, shows and books stay on this server."
      art={<SignInArt />}
    >
      {children}
    </FrameerAuthShell>
  );
}
