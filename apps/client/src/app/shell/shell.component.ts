import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { createWorker, type LoggerMessage } from 'tesseract.js';

import { AuthService } from '../auth/auth.service';
import { FanfareComponent } from '../fanfare/fanfare.component';

@Component({
  selector: 'app-shell',
  imports: [CommonModule, FanfareComponent],
  templateUrl: './shell.component.html',
})
export class ShellComponent {
  protected readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected uploadError = '';
  protected uploadSuccess = '';
  protected showFanfare = false;
  protected isUploading = false;
  protected uploadStage = '';
  protected ocrProgress = 0;

  async onUploadSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.uploadError = '';
    this.uploadSuccess = '';
    this.showFanfare = false;
    this.isUploading = true;
    this.uploadStage = 'Uploading receipt image...';
    this.ocrProgress = 0;

    const formData = new FormData();
    formData.append('receipt', file);
    let receiptId: string | null = null;

    try {
      const uploadResponse = await firstValueFrom(
        this.http.post<{ receipt: { id: string; status: string } }>('/api/receipts', formData)
      );
      receiptId = uploadResponse.receipt.id;

      await firstValueFrom(
        this.http.patch(`/api/receipts/${receiptId}/ocr`, {
          status: 'ocr_processing_client',
          ocrMetadata: {
            fileName: file.name,
            fileType: file.type,
            fileSize: file.size,
          },
        })
      );

      this.uploadStage = 'Running OCR in browser worker...';
      const ocrResult = await this.extractReceiptText(file);

      await firstValueFrom(
        this.http.patch<{ receipt: { id: string; status: string } }>(`/api/receipts/${receiptId}/ocr`, {
          status: 'ocr_done',
          rawOcrText: ocrResult.rawText,
          ocrConfidence: ocrResult.confidence,
          ocrMetadata: ocrResult.metadata,
        })
      );

      this.uploadStage = 'Categorizing and persisting expense items...';
      const categorizedResponse = await firstValueFrom(
        this.http.post<{ receipt: { id: string; status: string } }>(`/api/receipts/${receiptId}/categorize`, {})
      );

      this.uploadSuccess = `Receipt ${categorizedResponse.receipt.id} is ready and saved. Redirecting to dashboard...`;
      this.uploadStage = 'Ingestion complete.';
      this.ocrProgress = 100;
      this.showFanfare = true;

      await this.delay(1200);
      await this.router.navigate(['/dashboard'], {
        queryParams: { receiptId: categorizedResponse.receipt.id },
      });
    } catch (error) {
      const err = error as { error?: { message?: string } };
      this.uploadError = err.error?.message ?? 'Upload failed.';
      this.uploadStage = 'OCR failed.';
      this.showFanfare = false;
      if (receiptId) {
        try {
          await firstValueFrom(
            this.http.patch(`/api/receipts/${receiptId}/ocr`, {
              status: 'ocr_failed',
              ocrMetadata: {
                reason: err.error?.message ?? 'Unknown OCR error',
              },
            })
          );
        } catch {
          // Keep the original error surfaced to the user.
        }
      }
    } finally {
      this.isUploading = false;
      input.value = '';
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  private async extractReceiptText(file: File): Promise<{
    rawText: string;
    confidence: number;
    metadata: Record<string, unknown>;
  }> {
    const preprocessedImage = await this.preprocessImage(file);
    const worker = await createWorker(['swe', 'eng'], 1, {
      logger: (message: LoggerMessage) => {
        if (message.status === 'recognizing text') {
          this.ocrProgress = Math.round(message.progress * 100);
          this.uploadStage = `OCR in progress (${this.ocrProgress}%)`;
        }
      },
    });

    try {
      const result = await worker.recognize(preprocessedImage);
      return {
        rawText: result.data.text.trim(),
        confidence: Number(result.data.confidence.toFixed(2)),
        metadata: {
          preprocess: {
            grayscale: true,
            contrastMultiplier: 1.35,
          },
          image: {
            width: preprocessedImage.width,
            height: preprocessedImage.height,
          },
        },
      };
    } finally {
      await worker.terminate();
    }
  }

  private async preprocessImage(file: File): Promise<HTMLCanvasElement> {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const scale = bitmap.width < 1400 ? 2 : 1;
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Unable to preprocess image for OCR.');
    }

    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;

    for (let index = 0; index < data.length; index += 4) {
      const grayscale = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
      const contrasted = Math.max(0, Math.min(255, (grayscale - 128) * 1.35 + 128));
      data[index] = contrasted;
      data[index + 1] = contrasted;
      data[index + 2] = contrasted;
    }

    context.putImageData(imageData, 0, 0);
    return canvas;
  }

  logout(): void {
    this.authService.logout();
    void this.router.navigateByUrl('/login');
  }
}
