import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  QueryList,
  ViewChild,
  ViewChildren,
  afterNextRender,
  inject,
  type OnDestroy,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Subscription } from 'rxjs';
import { ScanReceiptUploadStore } from 'web-data-access';

import { FanfareComponent } from '../fanfare/fanfare.component';

@Component({
  selector: 'app-scan-receipt',
  providers: [ScanReceiptUploadStore],
  host: { class: 'flex min-h-0 flex-1 flex-col self-stretch' },
  imports: [
    CommonModule,
    FanfareComponent,
    MatButtonModule,
    MatCardModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './scan-receipt.component.html',
})
export class ScanReceiptComponent implements OnDestroy, AfterViewInit {
  @ViewChild('manualFileInput')
  private readonly manualFileInput?: ElementRef<HTMLInputElement>;

  @ViewChildren('cameraPreview')
  private readonly cameraPreviews!: QueryList<ElementRef<HTMLVideoElement>>;

  protected readonly upload = inject(ScanReceiptUploadStore);
  protected isCameraOpen = false;
  protected isStartingCamera = false;

  /** Becomes true once the dialog view schedules the initial camera open (avoids a flash of "Öppna kamera igen"). */
  protected cameraFlowStarted = false;

  private cameraStream: MediaStream | null = null;
  private cameraPreviewRef?: ElementRef<HTMLVideoElement>;
  private cameraStartRequestId = 0;
  private cameraPreviewChangesSub?: Subscription;
  private cdr = inject(ChangeDetectorRef);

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
    if (this.isStartingCamera || this.upload.isUploading()) {
      return;
    }
    this.upload.clearUploadMessages();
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
        this.upload.setCameraError(
          'Kameratillstand nekades. Tillat kamera i webblasaren och prova igen.',
        );
      } else if (err?.name === 'NotFoundError') {
        this.upload.setCameraError('Ingen kamera hittades pa enheten.');
      } else if (err?.name === 'TimeoutError') {
        this.upload.setCameraError('Kameran svarade inte i tid. Prova igen.');
      } else {
        this.upload.setCameraError(
          'Kunde inte starta kameran. Kontrollera behorigheter eller prova en annan enhet.',
        );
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

  protected openManualUpload(): void {
    if (this.upload.isUploading()) {
      return;
    }
    this.upload.clearUploadMessages();
    this.cancelCameraFlow();
    this.manualFileInput?.nativeElement.click();
    this.syncView();
  }

  protected onManualFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (!file || this.upload.isUploading()) {
      return;
    }
    void this.processReceiptFile(file);
  }

  protected async captureReceipt(): Promise<void> {
    const video = this.cameraPreviewRef?.nativeElement;
    if (!video || !this.isCameraOpen) {
      this.upload.setCameraError('Kameran ar inte redo.');
      this.syncView();
      return;
    }

    if (!video.videoWidth || !video.videoHeight) {
      this.upload.setCameraError('Kamerabilden ar inte redo an.');
      this.syncView();
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      this.upload.setCameraError('Kunde inte läsa kamerabilden.');
      this.syncView();
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((value) => resolve(value), 'image/jpeg', 0.92);
    });

    if (!blob) {
      this.upload.setCameraError('Kunde inte skapa bild från kameran.');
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
    await this.upload.retryCategorization();
    this.syncView();
  }

  private async processReceiptFile(file: File): Promise<void> {
    await this.upload.processReceiptFile(file);
    this.syncView();
  }

  /** Stops the camera and supersedes any in-flight `openCamera` so the UI does not stay stuck on "starting". */
  private cancelCameraFlow(): void {
    this.cameraStartRequestId++;
    this.isCameraOpen = false;
    this.isStartingCamera = false;
    this.stopCameraStream();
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

  private syncView(): void {
    this.cdr.detectChanges();
  }
}
