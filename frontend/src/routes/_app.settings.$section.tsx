/**
 * @file _app.settings.$section.tsx
 * @description `/settings/<section>`: one section of Settings, drawn by the shell in `_app.tsx` (the pane lists the sections, the stage shows this one). A slug that is not a section (settingsModel) goes to `/settings` instead.
 */
import { createFileRoute, redirect } from '@tanstack/react-router';
import { isSettingsSection, settingsSection } from '@/components/settings/settingsModel';
import { useAuthStore } from '@/stores/auth';
import { isAdminUser } from '@/lib/roles';

export const Route = createFileRoute('/_app/settings/$section')({
  beforeLoad: ({ params }) => {
    if (!isSettingsSection(params.section)) throw redirect({ to: '/settings', replace: true });
    // A section for admins is not there for a member.
    if (settingsSection(params.section).only === 'admins' && !isAdminUser(useAuthStore.getState().user)) throw redirect({ to: '/settings', replace: true });
  },
});
