import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';

import { ScanReceiptComponent } from './scan-receipt.component';

@Component({
  selector: 'app-scan-receipt-dialog',
  imports: [MatDialogModule, MatButtonModule, ScanReceiptComponent],
  template: `
    <div class="h-full flex flex-col justify-between">
      <h2 mat-dialog-title class="m-0 flex-none">Skanna kvitto</h2>
      <mat-dialog-content
        class="min-h-0 flex-auto overflow-auto pt-1 max-h-full!"
      >
        <app-scan-receipt />
      </mat-dialog-content>
      <mat-dialog-actions
        align="end"
        class="flex-none pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
      >
        <button mat-button type="button" mat-dialog-close>Stäng</button>
      </mat-dialog-actions>
    </div>
  `,
  styles: `
    .dialog-hint {
      margin: 0 0 0.75rem;
    }
  `,
})
export class ScanReceiptDialogComponent {}
