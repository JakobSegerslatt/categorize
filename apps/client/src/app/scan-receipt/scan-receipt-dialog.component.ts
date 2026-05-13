import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';

import { ScanReceiptComponent } from './scan-receipt.component';

@Component({
  selector: 'app-scan-receipt-dialog',
  imports: [MatDialogModule, MatButtonModule, ScanReceiptComponent],
  template: `
    <div class="h-full flex flex-col justify-between">
      <h2 mat-dialog-title>Skanna kvitto</h2>
      <mat-dialog-content class="scan-dialog-body grow shrink !max-h-full">
        <app-scan-receipt />
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Stäng</button>
      </mat-dialog-actions>
    </div>
  `,
  styles: `
    h2[mat-dialog-title] {
      flex: 0 0 auto;
      margin: 0;
    }

    .scan-dialog-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding-top: 0.25rem;
    }

    .dialog-hint {
      margin: 0 0 0.75rem;
    }

    mat-dialog-actions {
      flex: 0 0 auto;
      padding-bottom: max(0.5rem, env(safe-area-inset-bottom, 0px));
    }
  `,
})
export class ScanReceiptDialogComponent {}
