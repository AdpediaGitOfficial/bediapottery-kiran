export interface FileCheck {
  valid: boolean;
  error: string | null;
}

const IMAGE_TYPES = [
  'application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif', 'image/bmp',
  'image/tiff', 'image/heic', 'image/heif', 'image/avif', 'image/x-icon',
];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];
const MAX_IMAGE = 4 * 1024 * 1024; // 4 MB, same limits as the legacy dashboard
const MAX_VIDEO = 50 * 1024 * 1024; // 50 MB

export function validateImage(file: File): FileCheck {
  if (!IMAGE_TYPES.includes(file.type)) {
    return { valid: false, error: 'Only PDF, JPEG, JPG, PNG, WEBP, SVG, GIF, BMP, TIFF, HEIC, HEIF, AVIF, and ICO files are allowed.' };
  }
  if (file.size > MAX_IMAGE) return { valid: false, error: 'File size should not exceed 4 MB.' };
  return { valid: true, error: null };
}

/** Banner and clay-type clip also take video; anything that isn't a video falls through to the image rules. */
export function validateMedia(file: File): FileCheck {
  if (!file.type.startsWith('video/')) return validateImage(file);
  if (!VIDEO_TYPES.includes(file.type)) return { valid: false, error: 'Only MP4, WEBM, MOV and M4V video files are allowed.' };
  if (file.size > MAX_VIDEO) return { valid: false, error: `Video size should not exceed ${MAX_VIDEO / (1024 * 1024)} MB.` };
  return { valid: true, error: null };
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const isVideoUrl = (url: string | null | undefined): boolean => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url ?? '');
