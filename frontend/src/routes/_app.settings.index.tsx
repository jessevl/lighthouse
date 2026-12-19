/**
 * @file _app.settings.index.tsx
 * @description `/settings`: Settings without a section. The phone shell shows the list of sections here; the desktop shell, whose pane is that list, goes on to the first section (DesktopShell replaces the URL).
 */
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/settings/')({});
