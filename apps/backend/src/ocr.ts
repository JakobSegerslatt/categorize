import { existsSync } from 'node:fs';

import { DocumentProcessorServiceClient } from '@google-cloud/documentai';

import { AppConfig } from './config';

export interface OcrResult {
  rawText: string;
  confidence: number | null;
  metadata: Record<string, unknown>;
}

export interface OcrAdapter {
  extractText(imageBuffer: Buffer, mimeType: string): Promise<OcrResult>;
}

export class OcrUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OcrUnavailableError';
  }
}

export class OcrOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OcrOutputError';
  }
}

export class GoogleDocumentAiOcrAdapter implements OcrAdapter {
  private client: DocumentProcessorServiceClient | null = null;

  constructor(private readonly config: AppConfig) {}

  async extractText(imageBuffer: Buffer, mimeType: string): Promise<OcrResult> {
    const {
      GOOGLE_DOCUMENT_AI_PROJECT_ID,
      GOOGLE_DOCUMENT_AI_LOCATION,
      GOOGLE_DOCUMENT_AI_PROCESSOR_ID,
    } = this.config;

    if (
      !GOOGLE_DOCUMENT_AI_PROJECT_ID ||
      !GOOGLE_DOCUMENT_AI_LOCATION ||
      !GOOGLE_DOCUMENT_AI_PROCESSOR_ID
    ) {
      throw new OcrUnavailableError('Google Document AI is not configured');
    }

    const client = this.getClient();
    const name = client.processorPath(
      GOOGLE_DOCUMENT_AI_PROJECT_ID,
      GOOGLE_DOCUMENT_AI_LOCATION,
      GOOGLE_DOCUMENT_AI_PROCESSOR_ID,
    );

    try {
      const [response] = await client.processDocument({
        name,
        rawDocument: {
          content: imageBuffer.toString('base64'),
          mimeType,
        },
      });
      const text = response.document?.text?.trim() ?? '';
      if (!text) {
        throw new OcrOutputError('Google Document AI returned empty OCR text');
      }

      return {
        rawText: text,
        confidence: null,
        metadata: {
          provider: 'google_document_ai',
          processorName: name,
          pageCount: response.document?.pages?.length ?? 0,
          mimeType,
        },
      };
    } catch (error) {
      if (error instanceof OcrOutputError) {
        throw error;
      }
      const details =
        error instanceof Error ? error.message : 'Unknown OCR provider error';
      throw new OcrUnavailableError(
        `Google Document AI OCR failed: ${details}`,
      );
    }
  }

  private getClient(): DocumentProcessorServiceClient {
    if (this.client) {
      return this.client;
    }

    const { GOOGLE_APPLICATION_CREDENTIALS, GOOGLE_DOCUMENT_AI_LOCATION } =
      this.config;
    const apiEndpoint = `${GOOGLE_DOCUMENT_AI_LOCATION ?? 'eu'}-documentai.googleapis.com`;
    const clientOptions: ConstructorParameters<
      typeof DocumentProcessorServiceClient
    >[0] = {
      apiEndpoint,
    };

    const credentialsPath = GOOGLE_APPLICATION_CREDENTIALS;
    if (credentialsPath) {
      if (!existsSync(credentialsPath)) {
        throw new OcrUnavailableError(
          `Google application credentials file not found: ${credentialsPath}`,
        );
      }

      clientOptions.keyFilename = credentialsPath;
      this.client = new DocumentProcessorServiceClient(clientOptions);
      return this.client;
    }

    this.client = new DocumentProcessorServiceClient(clientOptions);
    return this.client;
  }
}
