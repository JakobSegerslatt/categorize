import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

@Component({
  selector: 'app-dashboard',
  imports: [CommonModule],
  template: `
    <main class="app-shell">
      <h1>Dashboard</h1>
      <p>Receipt insights will appear here as dashboard views are expanded.</p>

      @if (newReceiptId) {
        <p class="upload-message upload-message--success">
          New receipt processed successfully: <strong>{{ newReceiptId }}</strong>
        </p>
      }

      <button type="button" (click)="goToUpload()">Upload another receipt</button>
    </main>
  `,
})
export class DashboardComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly newReceiptId = this.route.snapshot.queryParamMap.get('receiptId');

  goToUpload(): void {
    void this.router.navigateByUrl('/');
  }
}
