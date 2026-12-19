import './lib/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createRouter } from '@tanstack/react-router';

import { routeTree } from './routeTree.gen';
import { dropRetiredKeys } from './lib/storage-keys';
import { watchAppUpdates } from './lib/app-update';
import './index.css';

// What earlier versions kept and nothing reads now goes before anything starts.
dropRetiredKeys();
// A new version that takes over a running page loads at a quiet moment, so no device keeps running the old one.
watchAppUpdates();

// Create a new router instance
const router = createRouter({ routeTree });

// Register the router instance for type safety
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('index.html has no #root element');

createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
