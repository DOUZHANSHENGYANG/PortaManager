import { createMockGateway } from './mockGateway';
import { createTauriGateway } from './tauriGateway';
import type { ActiveMode, DataMode, ToolboxGateway } from './types';

const requestedMode = normalizeMode(import.meta.env.VITE_DATA_MODE);
const tauriAvailable = isTauriRuntime();

function selectMode(): ActiveMode {
  if (requestedMode === 'mock') {
    return 'mock';
  }

  if (requestedMode === 'tauri') {
    return tauriAvailable ? 'tauri' : 'mock';
  }

  return tauriAvailable ? 'tauri' : 'mock';
}

const activeMode = selectMode();

export const toolboxGateway: ToolboxGateway =
  activeMode === 'tauri' ? createTauriGateway() : createMockGateway();

export function getGatewayMode(): ActiveMode {
  return activeMode;
}

export function getRequestedMode(): DataMode {
  return requestedMode;
}

function normalizeMode(rawMode: string | undefined): DataMode {
  if (rawMode === 'mock' || rawMode === 'tauri' || rawMode === 'auto') {
    return rawMode;
  }
  return 'auto';
}

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const runtimeWindow = window as Window & {
    __TAURI_INTERNALS__?: unknown;
    __TAURI__?: unknown;
  };

  return Boolean(runtimeWindow.__TAURI_INTERNALS__ ?? runtimeWindow.__TAURI__);
}
