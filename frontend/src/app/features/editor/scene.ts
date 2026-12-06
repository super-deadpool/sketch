// Converting between Excalidraw's live state and what we persist.
//
// Content (elements, embedded images, background, grid) goes to the server.
// The viewport (scroll + zoom) is view state, see view-state.ts.

import { getNonDeletedElements, hashElementsVersion } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
} from '@excalidraw/excalidraw/types';
import type { DrawingScene } from '@contract';
import type { ViewState } from './view-state';

/** appState keys that are part of the drawing's content. */
const CONTENT_APP_STATE = ['viewBackgroundColor', 'gridModeEnabled', 'gridSize', 'gridStep'] as const;

export function toDrawingScene(
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
): DrawingScene {
  const live = getNonDeletedElements(elements);
  // Only keep images still used by an element.
  const usedFileIds = new Set(
    live.flatMap((el) => (el.type === 'image' && el.fileId ? [el.fileId] : [])),
  );
  const keptFiles = Object.fromEntries(
    Object.entries(files).filter(([id]) => usedFileIds.has(id as never)),
  );
  const state: Record<string, unknown> = {};
  for (const key of CONTENT_APP_STATE) state[key] = appState[key];
  // Excalidraw mutates elements in place, so snapshot them.
  return { elements: structuredClone([...live]), appState: state, files: keptFiles };
}

/**
 * Cheap fingerprint of the content, computed on every Excalidraw onChange
 * (which also fires for selection, hover, panning…) to detect real edits.
 */
export function contentKey(
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
): string {
  const state = CONTENT_APP_STATE.map((k) => String(appState[k])).join('|');
  return `${hashElementsVersion(elements)}|${state}|${Object.keys(files).length}`;
}

export function toInitialData(
  scene: DrawingScene | null,
  view: ViewState | null,
): ExcalidrawInitialDataState {
  const appState: Record<string, unknown> = { ...(scene?.appState ?? {}) };
  if (view) {
    appState['scrollX'] = view.scrollX;
    appState['scrollY'] = view.scrollY;
    appState['zoom'] = { value: view.zoom };
  }
  return {
    elements: (scene?.elements ?? []) as ExcalidrawElement[],
    appState: appState as ExcalidrawInitialDataState['appState'],
    files: (scene?.files ?? {}) as BinaryFiles,
    // First open (no saved viewport): fit the content on screen.
    scrollToContent: !view,
  };
}
