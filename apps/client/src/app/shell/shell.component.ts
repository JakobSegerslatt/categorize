import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';

import { AuthService } from '../auth/auth.service';

@Component({
  selector: 'app-shell',
  imports: [CommonModule],
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  protected readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected uploadError = '';
  protected uploadSuccess = '';
  protected isUploading = false;

  onUploadSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.uploadError = '';
    this.uploadSuccess = '';
    this.isUploading = true;

    const formData = new FormData();
    formData.append('receipt', file);

    this.http
      .post<{ receipt: { id: string; status: string } }>('/api/receipts', formData)
      .pipe(
        finalize(() => {
          this.isUploading = false;
          input.value = '';
        })
      )
      .subscribe({
        next: (response) => {
          this.uploadSuccess = `Receipt ${response.receipt.id} saved with status "${response.receipt.status}".`;
        },
        error: (error: { error?: { message?: string } }) => {
          this.uploadError = error.error?.message ?? 'Upload failed.';
        },
      });
  }

  logout(): void {
    this.authService.logout();
    void this.router.navigateByUrl('/login');
  }
}
