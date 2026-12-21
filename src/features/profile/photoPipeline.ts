import {
  DomainError,
  DomainErrorCode,
  MAX_COMPRESSED_PHOTO_BYTES,
  validateImageUploadInput,
} from '../../domain';

export interface ProcessedPhotoResult {
  blob: Blob;
  mimeType: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
  byteSize: number;
  originalByteSize: number;
}

const MAX_DIMENSION_PX = 1080;

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new DomainError(
          DomainErrorCode.VALIDATION_ERROR,
          'Could not decode image file.',
          { field: 'photo' }
        )
      );
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Validates raw file MIME/size (JPG, PNG, WebP), strips EXIF/GPS metadata by
 * redrawing onto an HTML5 <canvas>, and loops dimensions + quality until the
 * compressed blob is strictly under 500 KB.
 */
export async function processProfilePhotoForUpload(
  file: File
): Promise<ProcessedPhotoResult> {
  validateImageUploadInput(file.type, file.size);

  const img = await loadImageFromFile(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Invalid image dimensions.',
      { field: 'photo' }
    );
  }

  const targetMaxEdge = Math.min(MAX_DIMENSION_PX, Math.max(srcWidth, srcHeight));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new DomainError(
      DomainErrorCode.VALIDATION_ERROR,
      'Image processing canvas is unavailable.',
      { field: 'photo' }
    );
  }

  const edgeSteps = Array.from(
    new Set([targetMaxEdge, 900, 720, 560, 420].filter((e) => e > 0))
  ).sort((a, b) => b - a);
  const qualitySteps = [0.85, 0.72, 0.6, 0.48, 0.36];

  for (const edge of edgeSteps) {
    const scale = Math.min(1, edge / Math.max(srcWidth, srcHeight));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const mimeCandidate of ['image/webp', 'image/jpeg'] as const) {
      for (const quality of qualitySteps) {
        const blob = await canvasToBlob(canvas, mimeCandidate, quality);
        if (!blob) continue;
        const actualMime =
          blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        if (blob.size < MAX_COMPRESSED_PHOTO_BYTES) {
          return {
            blob,
            mimeType: actualMime,
            width,
            height,
            byteSize: blob.size,
            originalByteSize: file.size,
          };
        }
      }
    }
  }

  throw new DomainError(
    DomainErrorCode.VALIDATION_ERROR,
    'Compressed image is still 500 KB or larger. Please choose a smaller or simpler photo.',
    { field: 'photo' }
  );
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read compressed image blob.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);base64/);
  const mimeType = mimeMatch?.[1] ?? 'image/webp';
  const binary = atob(base64 ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
