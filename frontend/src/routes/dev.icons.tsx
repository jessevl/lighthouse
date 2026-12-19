/* eslint-disable react-refresh/only-export-components -- a route module exports Route next to its page component, as TanStack Router requires */
import { Suspense, lazy } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';

// Dev-only gallery of the Lighthouse line icons and hues, and (with ?edition) of Today's pages. Production builds
// redirect to `/`, and both galleries are lazy-loaded so they never reach the main bundle.
const IconGallery = lazy(() => import('@/icons/IconGallery'));
const EditionGallery = lazy(() => import('@/components/edition/dev/EditionGallery'));

function DevGallery() {
  const edition = new URLSearchParams(window.location.search).has('edition');
  return <Suspense fallback={null}>{edition ? <EditionGallery /> : <IconGallery />}</Suspense>;
}

export const Route = createFileRoute('/dev/icons')({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw redirect({ to: '/' });
  },
  component: DevGallery,
});
