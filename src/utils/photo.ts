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

export interface ProcessedLogo {
  dataUrl: string;
  contentType: 'image/png' | 'image/jpeg';
}

/**
 * Validates and fits a madrasah logo onto a square transparent canvas (max 360x360)
 * without cropping, keeping PNG transparency whenever possible and staying <= 250 KB.
 */
export async function processMadrasahLogo(file: File): Promise<ProcessedLogo> {
  if (!ALLOWED_PHOTO_TYPES.includes(file.type as (typeof ALLOWED_PHOTO_TYPES)[number])) {
    throw new Error('Format logo harus PNG, JPG, atau WebP.');
  }

  if (file.size > MAX_RAW_PHOTO_BYTES) {
    throw new Error('Ukuran file logo maksimal 5 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file logo.'));
      el.src = objectUrl;
    });

    const renderFitted = (maxDim: number, fillBg: string | null): HTMLCanvasElement => {
      const canvas = document.createElement('canvas');
      canvas.width = maxDim;
      canvas.height = maxDim;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser tidak mendukung pemrosesan gambar.');
      }
      if (fillBg) {
        ctx.fillStyle = fillBg;
        ctx.fillRect(0, 0, maxDim, maxDim);
      } else {
        ctx.clearRect(0, 0, maxDim, maxDim);
      }
      const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight);
      const drawW = Math.round(img.naturalWidth * scale);
      const drawH = Math.round(img.naturalHeight * scale);
      const dx = Math.round((maxDim - drawW) / 2);
      const dy = Math.round((maxDim - drawH) / 2);
      ctx.drawImage(img, dx, dy, drawW, drawH);
      return canvas;
    };

    // Prefer PNG to keep transparent backgrounds on school crests/seals
    if (file.type === 'image/png' || file.type === 'image/webp') {
      const png360 = renderFitted(360, null).toDataURL('image/png');
      if (png360.length <= MAX_PHOTO_DATA_URL_LENGTH) {
        return { dataUrl: png360, contentType: 'image/png' };
      }
      const png240 = renderFitted(240, null).toDataURL('image/png');
      if (png240.length <= MAX_PHOTO_DATA_URL_LENGTH) {
        return { dataUrl: png240, contentType: 'image/png' };
      }
    }

    // Fallback to clean white-background JPEG for large photos
    const jpgCanvas = renderFitted(360, '#ffffff');
    let jpgUrl = jpgCanvas.toDataURL('image/jpeg', 0.85);
    if (jpgUrl.length > MAX_PHOTO_DATA_URL_LENGTH) {
      jpgUrl = jpgCanvas.toDataURL('image/jpeg', 0.65);
    }
    if (jpgUrl.length > MAX_PHOTO_DATA_URL_LENGTH) {
      throw new Error('Ukuran logo terlalu besar setelah dikompres. Silakan pilih file lain.');
    }
    return { dataUrl: jpgUrl, contentType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
