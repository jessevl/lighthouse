/**
 * Module Status Store
 *
 * Fetches module enabled/disabled status from the /health endpoint.
 * Used to conditionally show module-specific UI (the Books rail button, Feed settings' archive.today switch).
 */

import { create } from 'zustand';
import { api } from '@/api/client';

interface ModuleStatus {
  nrc: boolean;
  books: boolean;
  archiveToday: boolean;
}

interface ModulesState {
  modules: ModuleStatus;
  loaded: boolean;
  fetchModules: () => Promise<void>;
}

export const useModulesStore = create<ModulesState>((set) => ({
  modules: { nrc: false, books: false, archiveToday: false },
  loaded: false,

  fetchModules: async () => {
    try {
      const health = await api.getHealth();
      set({
        modules: {
          nrc: health.modules.nrc.enabled,
          books: health.modules.books.enabled,
          archiveToday: health.modules.archive_today?.enabled === true,
        },
        loaded: true,
      });
    } catch {
      // Silently fail — modules defaults to all disabled
      set({ loaded: true });
    }
  },
}));
