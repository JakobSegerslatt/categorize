import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  QueryList,
  ViewChildren,
  afterNextRender,
  inject,
  type OnDestroy,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Subscription, firstValueFrom } from 'rxjs';

import { FanfareComponent } from '../fanfare/fanfare.component';

@Component({
  selector: 'app-scan-receipt',
  imports: [
    CommonModule,
    FanfareComponent,
    MatButtonModule,
    MatCardModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './scan-receipt.component.html',
  styleUrl: './scan-receipt.component.scss',
})
export class ScanReceiptComponent implements OnDestroy, AfterViewInit {
  @ViewChildren('cameraPreview')
  private readonly cameraPreviews!: QueryList<ElementRef<HTMLVideoElement>>;

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly dialogRef = inject(MatDialogRef<unknown>, { optional: true });
  protected uploadError = '';
  protected uploadSuccess = '';
  protected showFanfare = false;
  protected isUploading = false;
  protected uploadStage = '';
  protected ocrProgress = 0;
  protected isCameraOpen = false;
  protected isStartingCamera = false;
  protected canRetryCategorization = false;

  /** Becomes true once the dialog view schedules the initial camera open (avoids a flash of "Öppna kamera igen"). */
  protected cameraFlowStarted = false;

  private readonly allowedMimeTypes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
  ]);
  private readonly maxFileSizeBytes = 10 * 1024 * 1024;
  private cameraStream: MediaStream | null = null;
  private cameraPreviewRef?: ElementRef<HTMLVideoElement>;
  private cameraStartRequestId = 0;
  private cameraPreviewChangesSub?: Subscription;
  private cdr = inject(ChangeDetectorRef);
  private retryReceiptId: string | null = null;

  constructor() {
    afterNextRender(() => {
      this.cameraFlowStarted = true;
      void this.openCamera();
    });
  }

  ngAfterViewInit(): void {
    this.cameraPreviewChangesSub = this.cameraPreviews.changes.subscribe(() => {
      this.updateCameraPreviewRef();
      this.attachStreamToPreview();
      this.syncView();
    });
    this.updateCameraPreviewRef();
    this.attachStreamToPreview();
    this.syncView();
  }

  ngOnDestroy(): void {
    this.cameraPreviewChangesSub?.unsubscribe();
    this.stopCameraStream();
  }

  protected async openCamera(): Promise<void> {
    if (this.isStartingCamera || this.isUploading) {
      return;
    }
    this.uploadError = '';
    this.uploadSuccess = '';
    this.showFanfare = false;
    this.isStartingCamera = true;
    this.syncView();
    const requestId = ++this.cameraStartRequestId;

    try {
      this.stopCameraStream();
      const stream = await this.getCameraStream();
      if (requestId !== this.cameraStartRequestId) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }
      this.cameraStream = stream;
      this.isCameraOpen = true;
      this.syncView();
      this.attachStreamToPreview();
    } catch (error) {
      const err = error as { name?: string };
      if (err?.name === 'NotAllowedError') {
        this.uploadError =
          'Kameratillstand nekades. Tillat kamera i webblasaren och prova igen.';
      } else if (err?.name === 'NotFoundError') {
        this.uploadError = 'Ingen kamera hittades pa enheten.';
      } else if (err?.name === 'TimeoutError') {
        this.uploadError = 'Kameran svarade inte i tid. Prova igen.';
      } else {
        this.uploadError =
          'Kunde inte starta kameran. Kontrollera behorigheter eller prova en annan enhet.';
      }
      this.isCameraOpen = false;
      this.stopCameraStream();
      this.syncView();
    } finally {
      if (requestId === this.cameraStartRequestId) {
        this.isStartingCamera = false;
        this.syncView();
      }
    }
  }

  protected closeCamera(): void {
    this.isCameraOpen = false;
    this.stopCameraStream();
    this.syncView();
  }

  protected async captureReceipt(): Promise<void> {
    const video = this.cameraPreviewRef?.nativeElement;
    if (!video || !this.isCameraOpen) {
      this.uploadError = 'Kameran ar inte redo.';
      this.syncView();
      return;
    }

    if (!video.videoWidth || !video.videoHeight) {
      this.uploadError = 'Kamerabilden ar inte redo an.';
      this.syncView();
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      this.uploadError = 'Kunde inte läsa kamerabilden.';
      this.syncView();
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((value) => resolve(value), 'image/jpeg', 0.92);
    });

    if (!blob) {
      this.uploadError = 'Kunde inte skapa bild från kameran.';
      this.syncView();
      return;
    }

    const file = new File([blob], `receipt-${Date.now()}.jpg`, {
      type: 'image/jpeg',
    });
    this.closeCamera();
    await this.processReceiptFile(file);
  }

  protected async retryCategorization(): Promise<void> {
    if (!this.retryReceiptId || this.isUploading) {
      return;
    }

    this.uploadError = '';
    this.uploadSuccess = '';
    this.showFanfare = false;
    this.isUploading = true;
    this.uploadStage = 'Försöker kategorisering igen...';
    this.syncView();

    try {
      await this.runCategorization(this.retryReceiptId);
    } finally {
      this.isUploading = false;
      this.syncView();
    }
  }

  private async processReceiptFile(file: File): Promise<void> {
    if (!this.allowedMimeTypes.has(file.type)) {
      this.uploadError = 'Fel filtyp. Välj en JPEG-, PNG- eller WEBP-bild.';
      this.syncView();
      return;
    }

    if (file.size > this.maxFileSizeBytes) {
      this.uploadError = 'Filen är för stor. Maxstorlek är 10 MB.';
      this.syncView();
      return;
    }

    this.uploadError = '';
    this.uploadSuccess = '';
    this.showFanfare = false;
    this.canRetryCategorization = false;
    this.retryReceiptId = null;
    this.isUploading = true;
    this.uploadStage = 'Laddar upp bild och läser kvitto...';
    this.ocrProgress = 0;
    this.syncView();

    const formData = new FormData();
    formData.append('receipt', file);
    let receiptId: string | null = null;

    try {
      const uploadResponse = await firstValueFrom(
        this.http.post<{ receipt: { id: string; status: string } }>(
          '/api/receipts',
          formData,
        ),
      );
      receiptId = uploadResponse.receipt.id;
      this.ocrProgress = 100;
      this.uploadStage = 'OCR klar. Kategoriserar och sparar utgiftsposter...';
      this.syncView();

      await this.runCategorization(receiptId);
    } catch (error) {
      const err = error as { error?: { message?: string } };
      const isCategorizationFailure = this.canRetryCategorization;
      if (!isCategorizationFailure) {
        this.uploadError = err.error?.message ?? 'Uppladdning misslyckades.';
        this.uploadStage = 'OCR misslyckades.';
        this.showFanfare = false;
        this.syncView();
      }
      if (receiptId && isCategorizationFailure) {
        return;
      }
    } finally {
      this.isUploading = false;
      this.syncView();
    }
  }

  private async runCategorization(receiptId: string): Promise<void> {
    this.uploadStage = 'Kategoriserar och sparar utgiftsposter...';
    this.syncView();
    try {
      const categorizedResponse = await firstValueFrom(
        this.http.post<{ receipt: { id: string; status: string } }>(
          `/api/receipts/${receiptId}/categorize`,
          {},
        ),
      );

      this.canRetryCategorization = false;
      this.retryReceiptId = null;
      this.uploadSuccess = this.dialogRef
        ? `Kvitto ${categorizedResponse.receipt.id} är sparat.`
        : `Kvitto ${categorizedResponse.receipt.id} är sparat. Omdirigerar till dashboard...`;
      this.uploadStage = 'Inläsning klar.';
      this.ocrProgress = 100;
      this.showFanfare = true;
      this.syncView();

      await this.delay(1200);
      await this.router.navigate(['/dashboard'], {
        queryParams: { receiptId: categorizedResponse.receipt.id },
      });
      this.dialogRef?.close({ receiptId: categorizedResponse.receipt.id });
    } catch (error) {
      const err = error as { error?: { message?: string } };
      this.uploadError = err.error?.message ?? 'Kategorisering misslyckades.';
      this.uploadStage = 'Kategorisering misslyckades.';
      this.showFanfare = false;
      this.canRetryCategorization = true;
      this.retryReceiptId = receiptId;
      this.syncView();
      throw error;
    }
  }

  private stopCameraStream(): void {
    if (!this.cameraStream) {
      return;
    }
    for (const track of this.cameraStream.getTracks()) {
      track.stop();
    }
    this.cameraStream = null;
    const video = this.cameraPreviewRef?.nativeElement;
    if (video) {
      video.srcObject = null;
    }
  }

  private attachStreamToPreview(): void {
    const video = this.cameraPreviewRef?.nativeElement;
    if (!video || !this.cameraStream) {
      return;
    }
    video.srcObject = this.cameraStream;
    void video.play();
    this.syncView();
  }

  private updateCameraPreviewRef(): void {
    this.cameraPreviewRef = this.cameraPreviews.first;
  }

  private async getCameraStream(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('getUserMedia is unavailable');
    }

    const primary = navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });

    try {
      return await primary;
    } catch {
      const fallback = navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
      return fallback;
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  private syncView(): void {
    this.cdr.detectChanges();
  }
}
