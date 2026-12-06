// The viewport (scroll + zoom) of each drawing is view state, like a scroll
// position in VS Code: remembered per drawing in localStorage, never sent to
// the server and never marks a drawing dirty.
//
// Keep this file free of Excalidraw imports: the explorer uses it, and it must
// not pull Excalidraw into the initial bundle.

import { safeStorage } from '../../core/utils/storage';

export interface ViewState {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

const viewKey = (id: string) => `sketch.view.${id}`;

export function readViewState(id: string): ViewState | null {
  try {
    const parsed = JSON.parse(safeStorage.get(viewKey(id)) ?? 'null') as ViewState | null;
    return parsed && Number.isFinite(parsed.zoom) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeViewState(id: string, view: ViewState): void {
  safeStorage.set(viewKey(id), JSON.stringify(view));
}

export function clearViewState(id: string): void {
  safeStorage.remove(viewKey(id));
}
