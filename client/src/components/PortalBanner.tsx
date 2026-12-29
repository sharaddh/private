import { useState } from 'react';
import { ImagePlus } from 'lucide-react';

async function compress(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    const scale = Math.max(960 / bitmap.width, 480 / bitmap.height);
    const width = bitmap.width * scale,
      height = bitmap.height * scale;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 960, 480);
    ctx.drawImage(bitmap, (960 - width) / 2, (480 - height) / 2, width, height);
    for (const q of [0.87, 0.75, 0.6, 0.45, 0.3]) {
      const data = canvas.toDataURL('image/jpeg', q);
      if (data.length <= 180000) return data;
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}

export default function PortalBanner({
  value,
  change,
  disabled,
  processing,
}: {
  value: string | null;
  change: (next: string | null) => void;
  disabled: boolean;
  processing: (busy: boolean) => void;
}) {
  const [error, setError] = useState('');
  async function pick(file?: File) {
    if (!file || disabled) return;
    processing(true);
    setError('');
    try {
      change(await compress(file));
    } catch {
      setError('Choose a JPG, PNG or WebP up to 10 MB. Try a smaller image if needed.');
    } finally {
      processing(false);
    }
  }
  return (
    <div>
      <label
        className="block cursor-pointer rounded-lg border border-dashed border-th-muted p-4 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files[0]);
        }}
      >
        {value ? (
          <img
            src={value}
            alt="Banner preview"
            className="rounded-lg w-full max-w-md mx-auto mb-3"
          />
        ) : (
          <ImagePlus className="mx-auto mb-2" />
        )}
        <strong>Drop a banner here or choose an image</strong>
        <span className="block text-th-muted text-sm">
          Optional · 2:1 centre crop · JPG, PNG or WebP up to 10 MB
        </span>
        <input
          className="block max-w-full mx-auto mt-3"
          type="file"
          disabled={disabled}
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {value && (
        <button
          type="button"
          disabled={disabled}
          className="p-2 underline"
          onClick={() => change(null)}
        >
          Clear image
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
