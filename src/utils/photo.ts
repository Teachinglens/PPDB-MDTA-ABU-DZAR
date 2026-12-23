export const MAX_RAW_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PHOTO_DATA_URL_LENGTH = 250000;
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export interface ProcessedPhoto {
  dataUrl: string;
  contentType: 'image/jpeg';
}

/**
 * Validates, center-crops to 3:4 passport ratio (300x400px), and compresses
 * an uploaded student photo as a compact JPEG data URL suitable for Firestore.
 */
export async function processRedBgPhoto(file: File): Promise<ProcessedPhoto> {
  if (!ALLOWED_PHOTO_TYPES.includes(file.type as (typeof ALLOWED_PHOTO_TYPES)[number])) {
    throw new Error('Format foto harus JPG, PNG, atau WebP.');
  }

  if (file.size > MAX_RAW_PHOTO_BYTES) {
    throw new Error('Ukuran file foto maksimal 5 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const targetWidth = 300;
    const targetHeight = 400;
    const targetRatio = targetWidth / targetHeight; // 3:4
    const srcRatio = img.naturalWidth / img.naturalHeight;

    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;

    if (srcRatio > targetRatio) {
      sw = Math.round(img.naturalHeight * targetRatio);
      sx = Math.round((img.naturalWidth - sw) / 2);
    } else if (srcRatio < targetRatio) {
      sh = Math.round(img.naturalWidth / targetRatio);
      // Slight upward bias so faces stay centered in passport photos
      sy = Math.round((img.naturalHeight - sh) * 0.25);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }

    // Fill transparent areas (e.g. cutout PNGs) with passport red
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (dataUrl.length > 180000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.58);
    }
    if (dataUrl.length > MAX_PHOTO_DATA_URL_LENGTH) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.42);
    }
    if (dataUrl.length > MAX_PHOTO_DATA_URL_LENGTH) {
      throw new Error('Ukuran foto terlalu besar setelah dikompres. Silakan pilih foto lain.');
    }

    return { dataUrl, contentType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
