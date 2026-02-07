/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DATA_MODE?: 'mock' | 'tauri' | 'auto';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
