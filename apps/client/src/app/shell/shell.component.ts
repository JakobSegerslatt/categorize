import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { ScanReceiptComponent } from '../scan-receipt/scan-receipt.component';

@Component({
  selector: 'app-shell',
  imports: [CommonModule, ScanReceiptComponent],
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  protected readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  logout(): void {
    this.authService.logout();
    void this.router.navigateByUrl('/login');
  }
}
