import { create } from 'zustand';
import type { ProcessingEngine, QueueStatus, SessionOperation, WorkspaceFileItem } from '@/types';
import { detectMagicFormatInBrowser, readImageDimensions } from '@/utils/format';

type ThemeMode = 'light' | 'dark';
type EnginePreference = 'hybrid' | 'server';

interface PreferencesState {
  theme: ThemeMode;
  enginePreference: EnginePreference;
}

const PREFS_KEY = 'pixelforge_preferences_v1';

function loadPreferences(): PreferencesState {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PreferencesState>;
      return {
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        enginePreference: parsed.enginePreference === 'server' ? 'server' : 'hybrid',
      };
    }
  } catch {
    // Ignore storage errors in private browsing
  }
  return { theme: 'light', enginePreference: 'hybrid' };
}

function savePreferences(prefs: PreferencesState): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

interface WorkspaceStore {
  files: WorkspaceFileItem[];
  activeFileId: string | null;
  recentOps: SessionOperation[];
  totalProcessedCount: number;
  totalBytesSaved: number;
  theme: ThemeMode;
  enginePreference: EnginePreference;
  addFiles: (incoming: File[]) => Promise<WorkspaceFileItem[]>;
  setActiveFile: (id: string | null) => void;
  updateFileStatus: (id: string, status: QueueStatus, error?: string) => void;
  removeFile: (id: string) => void;
  clearWorkspace: () => void;
  recordOperation: (op: Omit<SessionOperation, 'id' | 'timestamp'>) => void;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setEnginePreference: (pref: EnginePreference) => void;
}

const initialPrefs = loadPreferences();

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  files: [],
  activeFileId: null,
  recentOps: [],
  totalProcessedCount: 0,
  totalBytesSaved: 0,
  theme: initialPrefs.theme,
  enginePreference: initialPrefs.enginePreference,

  addFiles: async (incoming) => {
    const added: WorkspaceFileItem[] = [];
    for (const file of incoming) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const previewUrl = URL.createObjectURL(file);
      const [dims, detected] = await Promise.all([
        readImageDimensions(file),
        detectMagicFormatInBrowser(file),
      ]);

      added.push({
        id,
        file,
        name: file.name,
        size: file.size,
        type: file.type,
        previewUrl,
        width: dims?.width,
        height: dims?.height,
        detectedFormat: detected ?? undefined,
        status: 'waiting',
      });
    }

    if (added.length > 0) {
      set((state) => ({
        files: [...state.files, ...added],
        activeFileId: state.activeFileId ?? added[0].id,
      }));
    }

    return added;
  },

  setActiveFile: (id) => set({ activeFileId: id }),

  updateFileStatus: (id, status, error) =>
    set((state) => ({
      files: state.files.map((item) => (item.id === id ? { ...item, status, error } : item)),
    })),

  removeFile: (id) =>
    set((state) => {
      const target = state.files.find((f) => f.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      const nextFiles = state.files.filter((f) => f.id !== id);
      return {
        files: nextFiles,
        activeFileId:
          state.activeFileId === id ? (nextFiles[0]?.id ?? null) : state.activeFileId,
      };
    }),

  clearWorkspace: () => {
    for (const item of get().files) {
      URL.revokeObjectURL(item.previewUrl);
    }
    set({
      files: [],
      activeFileId: null,
      recentOps: [],
      totalProcessedCount: 0,
      totalBytesSaved: 0,
    });
  },

  recordOperation: (op) =>
    set((state) => {
      const entry: SessionOperation = {
        ...op,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
      };
      const saved = Math.max(0, op.originalSize - op.outputSize);
      return {
        recentOps: [entry, ...state.recentOps].slice(0, 20),
        totalProcessedCount: state.totalProcessedCount + 1,
        totalBytesSaved: state.totalBytesSaved + saved,
      };
    }),

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
    savePreferences({ theme: next, enginePreference: get().enginePreference });
    set({ theme: next });
  },

  setTheme: (theme) => {
    savePreferences({ theme, enginePreference: get().enginePreference });
    set({ theme });
  },

  setEnginePreference: (enginePreference) => {
    savePreferences({ theme: get().theme, enginePreference });
    set({ enginePreference });
  },
}));

export function getEngineBadgeColor(engine: ProcessingEngine): string {
  return engine === 'browser'
    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
    : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20';
}
