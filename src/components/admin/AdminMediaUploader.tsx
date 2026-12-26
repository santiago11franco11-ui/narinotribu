import { useRef, useState } from 'react';
import { Film, Image as ImageIcon, Music, Upload } from 'lucide-react';
import {
  ImageCropModal,
  type CropAspectPreset,
  type CroppedImageResult,
  type PendingCropImage,
} from '../ImageCropModal';
import { tribuApi } from '../../utils/api';
import { canWriteToCloud, uploadImageToCloudMedia } from '../../utils/cloudStore';
import { isCloudMediaRef } from '../../utils/cloudSyncHelpers';
import { validateMediaFileMeta } from '../../utils/tribuLogic';
import type { MediaAsset } from '../../types/tribu';

interface AdminMediaUploaderProps {
  accept?: 'image' | 'video' | 'audio' | 'both';
  label: string;
  onUploaded: (asset: MediaAsset, library: MediaAsset[]) => void;
  compact?: boolean;
  defaultCropPreset?: CropAspectPreset;
  circularGuide?: boolean;
  uploadFn?: (payload: {
    filename: string;
    mimeType: string;
    dataBase64: string;
  }) => Promise<{ asset: MediaAsset; mediaLibrary: MediaAsset[] }>;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function inferMimeTypeFromFilename(file: File): string {
  if (file.type && file.type.trim()) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return '';
}

export function AdminMediaUploader({
  accept = 'both',
  label,
  onUploaded,
  compact = false,
  defaultCropPreset = 'original',
  circularGuide = false,
  uploadFn,
}: AdminMediaUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [pendingCrop, setPendingCrop] = useState<PendingCropImage | null>(null);

  const acceptAttr =
    accept === 'image'
      ? 'image/jpeg,image/png,image/webp'
      : accept === 'video'
      ? 'video/mp4,video/webm'
      : accept === 'audio'
      ? 'audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac,.mp3,.wav,.ogg,.m4a'
      : 'image/jpeg,image/png,image/webp,video/mp4,video/webm';

  const closePendingCrop = () => {
    setPendingCrop((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const uploadEncodedPayload = async (payload: CroppedImageResult) => {
    setUploading(true);
    setError('');
    try {
      const uploader = uploadFn || tribuApi.adminUploadMedia;
      const { asset, mediaLibrary } = await uploader(payload);
      let finalAsset = asset;
      let finalLibrary = mediaLibrary;
      if (asset.kind === 'image' && isCloudMediaRef(asset.url) && canWriteToCloud()) {
        try {
          const cloudRef = await uploadImageToCloudMedia(
            payload.dataBase64,
            payload.filename,
            payload.mimeType
          );
          finalAsset = { ...asset, url: cloudRef };
          finalLibrary = mediaLibrary.map((m) => (m.id === asset.id ? finalAsset : m));
        } catch {
          // Keep returned asset if cloud upload fails transiently
        }
      }
      onUploaded(finalAsset, finalLibrary);
      closePendingCrop();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir archivo.');
      closePendingCrop();
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    const mimeType = inferMimeTypeFromFilename(file);
    const validation = validateMediaFileMeta({
      mimeType,
      sizeBytes: file.size,
    });
    if (!validation.ok) {
      setError(validation.error || 'Archivo no válido.');
      e.target.value = '';
      return;
    }
    if (accept === 'image' && validation.kind !== 'image') {
      setError('Selecciona una imagen JPG, PNG o WebP (máx. 5 MB).');
      e.target.value = '';
      return;
    }
    if (accept === 'video' && validation.kind !== 'video') {
      setError('Selecciona un video corto MP4 o WebM (máx. 15 MB).');
      e.target.value = '';
      return;
    }
    if (accept === 'audio' && validation.kind !== 'audio') {
      setError('Selecciona un archivo de audio MP3, WAV, OGG o M4A (máx. 15 MB).');
      e.target.value = '';
      return;
    }
    if (accept === 'both' && validation.kind === 'audio') {
      setError('Aquí solo se permiten imágenes (JPG/PNG/WebP) o videos cortos (MP4/WebM).');
      e.target.value = '';
      return;
    }

    // Intercept images so admin can preview, zoom, and crop before uploading
    if (validation.kind === 'image') {
      const previewUrl = URL.createObjectURL(file);
      setPendingCrop({ file, mimeType, previewUrl });
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const { asset, mediaLibrary } = await tribuApi.adminUploadMedia({
        filename: file.name,
        mimeType,
        dataBase64,
      });
      onUploaded(asset, mediaLibrary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir archivo.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <input
        ref={inputRef}
        type="file"
        accept={acceptAttr}
        onChange={handleFileChange}
        className="sr-only"
        aria-label={label}
      />
      <button
        type="button"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#D99B26]/50 bg-[#181F1C] text-[#EAB344] hover:bg-[#D99B26] hover:text-[#0B0E0D] transition-colors disabled:opacity-60 ${
          compact ? 'px-3 py-2 text-xs font-semibold' : 'px-4 py-2.5 text-xs font-semibold'
        }`}
      >
        {accept === 'image' ? (
          <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : accept === 'video' ? (
          <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : accept === 'audio' ? (
          <Music className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{uploading ? 'Subiendo...' : label}</span>
      </button>

      {!compact && (
        <p className="text-[11px] font-mono text-[#9AA59F]">
          {accept === 'audio'
            ? 'Formatos de audio: MP3, WAV, OGG o M4A · máx. 15 MB por canción.'
            : 'Límites: Imágenes JPG/PNG/WebP máx. 5 MB (con vista previa y recorte) · Videos MP4/WebM máx. 15 MB.'}
        </p>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}

      <ImageCropModal
        pending={pendingCrop}
        defaultAspect={defaultCropPreset}
        circularGuide={circularGuide}
        title={label}
        uploading={uploading}
        onCancel={closePendingCrop}
        onConfirm={(res) => void uploadEncodedPayload(res)}
      />
    </div>
  );
}
