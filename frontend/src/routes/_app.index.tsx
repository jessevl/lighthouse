/**
 * @file _app.index.tsx
 * @description `/`: the app's views (Today, Feeds, Listen, Watch, Books). Which view shows is state (the entries store), not the URL, so this route has nothing of its own: the shell in `_app.tsx` draws it.
 */
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/')({});
