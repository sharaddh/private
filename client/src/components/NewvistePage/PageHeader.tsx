import { motion } from 'framer-motion';
import { ArrowLeft, ReceiptIndianRupee, Phone, User, Loader2 } from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';

interface Customer {
  name?: string;
  mobile?: string;
}

interface Props {
  children?: React.ReactNode;
  customer: Customer;
  id: string;
  navigate: (path: string) => void;
  visitType: string;
  loading: boolean;
  saving: boolean;
}

export default function PageHeader({
  children,
  customer,
  id,
  navigate,
  visitType,
  loading,
  saving,
}: Props) {
  const { uiT } = useTranslate();

  const VISIT_TYPE_LABELS: Record<string, string> = {
    new: uiT('New Glasses', 'नई चश्मा'),
    frame_change: uiT('Frame Change', 'फ्रेम बदलें'),
    new_lens: uiT('New Lens', 'नया लेंस'),
    contact_lens: uiT('Contact Lens', 'कॉन्टैक्ट लेंस'),
    service: uiT('Service', 'सेवा'),
    other: uiT('Other', 'अन्य'),
    direct_sell: uiT('Direct Sell', 'सीधी बिक्री'),
  };

  const direct = visitType === 'direct_sell';
  return (
    <header className="sticky rounded-lg top-0 z-40 bg-th-surface border border-th-border">
      <div className="h-16 px-2 sm:px-4  flex items-center justify-between">
        {/* Left */}

        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <motion.button
            whileTap={{ scale: 0.95 }}
            onClick={() => navigate(`/customers/${id}`)}
            disabled={saving}
            aria-label={
              id ? uiT('Back to customer', 'ग्राहक पर वापस') : uiT('Back to search', 'खोज पर वापस')
            }
            className="h-11 w-11 shrink-0 rounded-lg text-th-text flex items-center justify-center transition hover:bg-th-elevated"
          >
            <ArrowLeft size={18} />
          </motion.button>

          <div
            className={
              'h-10 w-10 shrink-0 rounded-lg flex items-center justify-center font-bold text-lg ' +
              (direct
                ? 'bg-[#fff1da] text-[#88400d] dark:bg-[#36291e] dark:text-[#ffca89]'
                : 'bg-[#1ed760] text-black')
            }
          >
            {direct ? (
              <ReceiptIndianRupee size={21} />
            ) : customer.name ? (
              customer.name.charAt(0).toUpperCase()
            ) : (
              <User size={20} />
            )}
          </div>

          <div className="min-w-0">
            <h1 className="text-lg font-bold text-th-text truncate">
              {direct
                ? VISIT_TYPE_LABELS.direct_sell
                : customer.name || uiT('Loading...', 'लोड हो रहा है...')}
            </h1>

            <div className="flex items-center gap-3 text-xs text-th-secondary">
              {direct && customer.name}
              {customer.mobile && (
                <span className="flex items-center gap-1">
                  <Phone size={14} />

                  {customer.mobile}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right */}

        <div className="flex items-center gap-3">
          {children}
          {!loading && !direct && (
            <span className="hidden md:flex items-center rounded-md px-3 py-2 text-sm font-semibold bg-th-elevated text-th-text">
              {VISIT_TYPE_LABELS[visitType]}
            </span>
          )}

          {saving && (
            <div className="hidden lg:flex items-center gap-2 text-sm text-th-accent">
              <Loader2 size={16} className="animate-spin" />

              {uiT('Saving...', 'सेव हो रहा है...')}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
