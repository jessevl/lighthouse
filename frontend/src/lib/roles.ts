/**
 * @file roles.ts
 * @description Who may change the server's own settings and the people: the owner and admins. A session can be saved without `role`, so `is_admin` still decides. The server enforces the same rule on every route; this only decides what the screens show.
 * Used by: stores/auth (useIsAdmin), Settings (the nav, the sections).
 */
import type { User } from '@/types/api';

export function isAdminUser(user: Pick<User, 'role' | 'is_admin'> | null | undefined): boolean {
  if (!user) return false;
  if (user.role) return user.role === 'owner' || user.role === 'admin';
  return user.is_admin;
}

export function isOwnerUser(user: Pick<User, 'role'> | null | undefined): boolean {
  return user?.role === 'owner';
}
