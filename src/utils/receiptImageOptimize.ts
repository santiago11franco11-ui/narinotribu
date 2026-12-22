/**
 * Compresses a payment receipt image into a compact JPEG for fast verification
 * while keeping text and numbers (amount, phone, reference) razor-sharp.
 * Also returns the file's original base64 payload for storage.
 */
export interface PreparedReceiptPayload {
  filename: string;
  mimeType: string;
  dataBase64: string;
  verifyMimeType: string;
  verifyDataBase64: string;
  previewUrl: string;
}

const VERIFY_MAX_DIM = 960;
const VERIFY_JPEG_QUALITY = 0.74;
const STORE_MAX_DIM = 1440;
const STORE_JPEG_QUALITY = 0.85;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen seleccionada.'));
    img.src = objectUrl;
  });
}

function canvasToJpegBase64(
  img: HTMLImageElement,
  maxDim: number,
  quality: number
): Promise<string> {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const longest = Math.max(natW, natH, 1);
  const scale = longest > maxDim ? maxDim / longest : 1;
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo preparar la vista previa del comprobante.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return Promise.resolve(dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl);
}

export async function prepareReceiptForFastVerification(
  file: File,
  fallbackMimeType?: string
): Promise<PreparedReceiptPayload> {
  const previewUrl = URL.createObjectURL(file);
  const rawMime = (file.type || fallbackMimeType || 'image/jpeg').trim().toLowerCase();
  const safeBaseName = (file.name || 'comprobante')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 48);

  try {
    const img = await loadImageElement(previewUrl);
    const [verifyDataBase64, storeDataBase64] = await Promise.all([
      canvasToJpegBase64(img, VERIFY_MAX_DIM, VERIFY_JPEG_QUALITY),
      file.size > 450 * 1024
        ? canvasToJpegBase64(img, STORE_MAX_DIM, STORE_JPEG_QUALITY)
        : blobToBase64(file),
    ]);
    const compressedStore = file.size > 450 * 1024;
    return {
      filename: compressedStore ? `${safeBaseName}.jpg` : file.name || `${safeBaseName}.jpg`,
      mimeType: compressedStore ? 'image/jpeg' : rawMime,
      dataBase64: storeDataBase64,
      verifyMimeType: 'image/jpeg',
      verifyDataBase64,
      previewUrl,
    };
  } catch {
    const dataBase64 = await blobToBase64(file);
    return {
      filename: file.name || `${safeBaseName}.jpg`,
      mimeType: rawMime,
      dataBase64,
      verifyMimeType: rawMime,
      verifyDataBase64: dataBase64,
      previewUrl,
    };
  }
}
