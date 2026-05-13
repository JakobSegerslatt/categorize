import { inject, Injectable } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';

import { ScanReceiptDialogComponent } from './scan-receipt-dialog.component';

const SCAN_DIALOG_PANEL_CLASS = 'scan-receipt-dialog-panel';

@Injectable({ providedIn: 'root' })
export class ScanReceiptDialogService {
  private readonly dialog = inject(MatDialog);

  open(): MatDialogRef<ScanReceiptDialogComponent, unknown> {
    const ref = this.dialog.open(ScanReceiptDialogComponent, {
      panelClass: SCAN_DIALOG_PANEL_CLASS,
      width: '100vw',
      maxWidth: '100vw',
      height: '100vh',
      maxHeight: '100vh',
      hasBackdrop: true,
      autoFocus: 'first-tabbable',
    });

    let closedByHistoryBack = false;

    const onPopState = (): void => {
      closedByHistoryBack = true;
      ref.close();
    };

    ref.afterOpened().subscribe(() => {
      history.pushState({ scanReceiptDialog: true }, '');
    });

    window.addEventListener('popstate', onPopState);

    ref.afterClosed().subscribe(() => {
      window.removeEventListener('popstate', onPopState);
      if (!closedByHistoryBack) {
        history.back();
      }
    });

    return ref;
  }
}
