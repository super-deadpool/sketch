import type { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guards';

// Every page needs a session. The guard waits for login (via the global login
// modal) rather than redirecting, since there is no login page.
// The workbench frame (explorer, tabs) lives outside the router; these routes
// only fill the editor area.
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Welcome',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/editor/welcome.component').then((m) => m.WelcomeComponent),
  },
  {
    // Lazy: this chunk carries Excalidraw + React.
    path: 'd/:id',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/editor/drawing-editor.component').then((m) => m.DrawingEditorComponent),
  },
  { path: '**', redirectTo: '' },
];
