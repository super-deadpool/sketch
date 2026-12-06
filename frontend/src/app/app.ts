import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LoginModalComponent } from './features/auth/login-modal.component';
import { WorkbenchComponent } from './layout/workbench/workbench.component';
import { ToastContainerComponent } from './shared/ui';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, WorkbenchComponent, LoginModalComponent, ToastContainerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-workbench>
      <router-outlet />
    </app-workbench>
    <app-login-modal />
    <ui-toast-container />
  `,
})
export class App {}
