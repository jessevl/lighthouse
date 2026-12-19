import { describe, expect, it } from 'vitest';
import { isAdminUser, isOwnerUser } from './roles';

describe('roles', () => {
  it('lets the owner and admins administer, and no member', () => {
    expect(isAdminUser({ role: 'owner', is_admin: true })).toBe(true);
    expect(isAdminUser({ role: 'admin', is_admin: true })).toBe(true);
    expect(isAdminUser({ role: 'member', is_admin: false })).toBe(false);
    expect(isAdminUser(null)).toBe(false);
  });
  it('falls back to is_admin for a session saved before roles', () => {
    expect(isAdminUser({ is_admin: true })).toBe(true);
    expect(isAdminUser({ is_admin: false })).toBe(false);
  });
  it('knows the owner', () => {
    expect(isOwnerUser({ role: 'owner' })).toBe(true);
    expect(isOwnerUser({ role: 'admin' })).toBe(false);
  });
});
