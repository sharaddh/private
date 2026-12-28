import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, QrCode } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import CommunicationsConsent from './CommunicationsConsent';

export default function CustomerSignup({ url }: { url?: string | null }) {
  const [poster, setPoster] = useState('');
  const [failed, setFailed] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (!url) return;
    let active = true;
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1220;
    const ctx = canvas.getContext('2d');
    async function draw() {
      if (!ctx || !url) throw new Error();
      const code = document.createElement('canvas');
      await QRCode.toCanvas(code, url, { width: 780, margin: 4, errorCorrectionLevel: 'M' });
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 900, 1220);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#075e54';
      ctx.font = 'bold 50px sans-serif';
      ctx.fillText('KMJ Optical', 450, 83);
      ctx.fillStyle = '#172820';
      ctx.font = 'bold 43px sans-serif';
      ctx.fillText('WhatsApp order & payment updates', 450, 158, 835);
      ctx.drawImage(code, 60, 185);
      ctx.font = 'bold 38px sans-serif';
      ctx.fillText('Scan and send the prepared message', 450, 1008, 830);
      ctx.font = '32px sans-serif';
      ctx.fillText('Use the number on your order.', 450, 1070);
      ctx.fillText('Send STOP anytime to unsubscribe.', 450, 1140);
      if (active) {
        setFailed(false);
        setPoster(canvas.toDataURL('image/png'));
      }
    }
    void draw().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <div className="card p-4 md:p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-xl space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <QrCode size={21} /> Customer signup
          </h2>
          <p className="text-sm text-th-secondary">
            Display this QR at the counter. Before you mark an order as Ordered, ask the customer to
            scan it once and send the prepared message from the mobile number on their order.
          </p>
          <p className="text-sm text-th-secondary">
            This signs customers up for order and payment updates only. They can reply STOP at any
            time.
          </p>
          {url ? (
            <div className="flex flex-wrap items-center gap-2">
              {poster && (
                <a
                  className="btn btn-primary btn-sm !gap-2"
                  href={poster}
                  download="KMJ-WhatsApp-signup.png"
                >
                  <Download size={16} />
                  Download poster
                </a>
              )}
              <button
                className="btn btn-ghost btn-sm !gap-2"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    toast.success('Signup link copied');
                  } catch {
                    window.prompt('Copy the signup link', url);
                  }
                }}
              >
                <Copy size={16} />
                Copy link
              </button>
              {failed && <p role="alert">QR unavailable. Use the signup link.</p>}
            </div>
          ) : (
            <p className="text-sm text-th-secondary">
              Refresh after connecting the Meta sender to generate the QR.
            </p>
          )}
        </div>
        {poster && (
          <img
            className="mx-auto w-48 shrink-0 rounded-md border border-th-border sm:mx-0"
            src={poster}
            alt="Scan to request WhatsApp order and payment updates from KMJ Optical"
          />
        )}
      </div>
      <details className="mt-4 border-t border-th-border pt-3">
        <summary className="cursor-pointer text-sm font-medium">
          Review a customer's preferences or record an opt-out
        </summary>
        <div className="pt-4">
          <CommunicationsConsent />
        </div>
      </details>
    </div>
  );
}
