import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

const RECEIPT_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function inferReceiptMimeTypeFromName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) {
    return 'application/pdf';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  return '';
}

@Injectable()
export class ScanReceiptUploadStore {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly dialogRef = inject(MatDialogRef<unknown>, {
    optional: true,
  });

  private readonly _uploadError = signal('');
  private readonly _uploadSuccess = signal('');
  private readonly _showFanfare = signal(false);
  private readonly _isUploading = signal(false);
  private readonly _uploadStage = signal('');
  private readonly _ocrProgress = signal(0);
  private readonly _canRetryCategorization = signal(false);
  private readonly _retryReceiptId = signal<string | null>(null);

  readonly uploadError = this._uploadError.asReadonly();
  readonly uploadSuccess = this._uploadSuccess.asReadonly();
  readonly showFanfare = this._showFanfare.asReadonly();
  readonly isUploading = this._isUploading.asReadonly();
  readonly uploadStage = this._uploadStage.asReadonly();
  readonly ocrProgress = this._ocrProgress.asReadonly();
  readonly canRetryCategorization = this._canRetryCategorization.asReadonly();
  readonly retryReceiptId = this._retryReceiptId.asReadonly();

  setCameraError(message: string): void {
    this._uploadError.set(message);
  }

  clearUploadMessages(): void {
    this._uploadError.set('');
    this._uploadSuccess.set('');
    this._showFanfare.set(false);
  }

  async processReceiptFile(file: File): Promise<void> {
    const resolvedMime =
      file.type.trim() || inferReceiptMimeTypeFromName(file.name);

    if (!RECEIPT_ALLOWED_MIME_TYPES.has(resolvedMime)) {
      this._uploadError.set(
        'Fel filtyp. Välj en JPEG-, PNG-, WEBP-bild eller PDF.',
      );
      return;
    }

    const fileToUpload =
      file.type.trim() === resolvedMime
        ? file
        : new File([file], file.name, { type: resolvedMime });

    const maxFileSizeBytes = 10 * 1024 * 1024;

    if (fileToUpload.size > maxFileSizeBytes) {
      this._uploadError.set('Filen är för stor. Maxstorlek är 10 MB.');
      return;
    }

    this._uploadError.set('');
    this._uploadSuccess.set('');
    this._showFanfare.set(false);
    this._canRetryCategorization.set(false);
    this._retryReceiptId.set(null);
    this._isUploading.set(true);
    this._uploadStage.set('Laddar upp fil och läser kvitto...');
    this._ocrProgress.set(0);

    const formData = new FormData();
    formData.append('receipt', fileToUpload);
    let receiptId: string | null = null;

    try {
      const uploadResponse = await firstValueFrom(
        this.http.post<{ receipt: { id: string; status: string } }>(
          '/api/receipts',
          formData,
        ),
      );
      receiptId = uploadResponse.receipt.id;
      this._ocrProgress.set(100);
      this._uploadStage.set(
        'OCR klar. Kategoriserar och sparar utgiftsposter...',
      );

      await this.runCategorization(receiptId);
    } catch (error) {
      const err = error as { error?: { message?: string } };
      const isCategorizationFailure = this._canRetryCategorization();
      if (!isCategorizationFailure) {
        this._uploadError.set(
          err.error?.message ?? 'Uppladdning misslyckades.',
        );
        this._uploadStage.set('OCR misslyckades.');
        this._showFanfare.set(false);
      }
      if (receiptId && isCategorizationFailure) {
        return;
      }
    } finally {
      this._isUploading.set(false);
    }
  }

  async retryCategorization(): Promise<void> {
    const id = this._retryReceiptId();
    if (!id || this._isUploading()) {
      return;
    }

    this._uploadError.set('');
    this._uploadSuccess.set('');
    this._showFanfare.set(false);
    this._isUploading.set(true);
    this._uploadStage.set('Försöker kategorisering igen...');

    try {
      await this.runCategorization(id);
    } finally {
      this._isUploading.set(false);
    }
  }

  private async runCategorization(receiptId: string): Promise<void> {
    this._uploadStage.set('Kategoriserar och sparar utgiftsposter...');
    try {
      const categorizedResponse = await firstValueFrom(
        this.http.post<{
          receipt: {
            id: string;
            status: string;
            purchasedAt?: string | null;
          };
        }>(`/api/receipts/${receiptId}/categorize`, {}),
      );

      this._canRetryCategorization.set(false);
      this._retryReceiptId.set(null);
      this._uploadSuccess.set(
        this.dialogRef
          ? `Kategorisering färdig!`
          : `Kategorisering färdig! Omdirigerar till dashboard...`,
      );
      this._uploadStage.set('Inläsning klar.');
      this._ocrProgress.set(100);
      this._showFanfare.set(true);

      await this.delay(3000);
      const { id: savedId, purchasedAt: purchasedAtIso } =
        categorizedResponse.receipt;
      let year = new Date().getUTCFullYear();
      let month = new Date().getUTCMonth() + 1;
      if (typeof purchasedAtIso === 'string' && purchasedAtIso.trim()) {
        const d = new Date(purchasedAtIso);
        if (!Number.isNaN(d.getTime())) {
          year = d.getUTCFullYear();
          month = d.getUTCMonth() + 1;
        }
      }
      await this.router.navigate(['/dashboard'], {
        queryParams: { receiptId: savedId, year, month },
      });
      this.dialogRef?.close({ receiptId: savedId });
    } catch (error) {
      const err = error as { error?: { message?: string } };
      this._uploadError.set(
        err.error?.message ?? 'Kategorisering misslyckades.',
      );
      this._uploadStage.set('Kategorisering misslyckades.');
      this._showFanfare.set(false);
      this._canRetryCategorization.set(true);
      this._retryReceiptId.set(receiptId);
      throw error;
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
