import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';

@Component({
  selector: 'app-receipt-delete-confirm-dialog',
  imports: [MatDialogModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title class="m-0">Ta bort kvitto</h2>
    <mat-dialog-content>
      <p class="mat-body-medium m-0">
        Vill du ta bort detta kvitto? Åtgärden kan inte ångras.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions
      align="end"
      class="pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
    >
      <button mat-button type="button" mat-dialog-close>Avbryt</button>
      <button
        mat-flat-button
        color="warn"
        type="button"
        [mat-dialog-close]="true"
      >
        Ta bort
      </button>
    </mat-dialog-actions>
  `,
})
export class ReceiptDeleteConfirmDialogComponent {}
