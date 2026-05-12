import { Route } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { DashboardComponent } from './dashboard/dashboard.component';
import { LoginComponent } from './login/login.component';
import { ScanReceiptComponent } from './scan-receipt/scan-receipt.component';
import { ShellComponent } from './shell/shell.component';

export const appRoutes: Route[] = [
  {
    path: 'login',
    component: LoginComponent,
  },
  {
    path: '',
    canActivate: [authGuard],
    component: ShellComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', component: DashboardComponent },
      { path: 'scan', component: ScanReceiptComponent },
    ],
  },
  {
    path: '**',
    redirectTo: '',
  },
];
