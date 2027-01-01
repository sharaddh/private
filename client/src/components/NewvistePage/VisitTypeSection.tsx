import { motion } from 'framer-motion';
import {
  Eye,
  RefreshCw,
  Maximize2,
  Circle,
  Wrench,
  Grid3X3,
  Calendar,
  User,
  MessageSquare,
  Activity,
  Check,
} from 'lucide-react';
import { useTranslate } from '../../context/TranslateContext';

interface Props {
  visitType: string;
  setVisitType: (v: string) => void;
  visitDate: string;
  setVisitDate: (v: string) => void;
  visitDoctor: string;
  setVisitDoctor: (v: string) => void;
  visitRemarks: string;
  setVisitRemarks: (v: string) => void;
}

export default function VisitTypeSection({
  visitType,
  setVisitType,
  visitDate,
  setVisitDate,
  visitDoctor,
  setVisitDoctor,
  visitRemarks,
  setVisitRemarks,
}: Props) {
  const { uiT } = useTranslate();

  const VISIT_TYPES = [
    {
      value: 'new',
      label: uiT('New Glasses', 'नई चश्मा'),
      description: uiT('Full prescription glasses', 'पूर्ण प्रिस्क्रिप्शन चश्मा'),
      icon: Eye,
      color: 'bg-th-elevated',
    },
    {
      value: 'frame_change',
      label: uiT('Frame Change', 'फ्रेम बदलें'),
      description: uiT('Replace existing frame', 'मौजूदा फ्रेम बदलें'),
      icon: RefreshCw,
      color: 'bg-th-elevated',
    },
    {
      value: 'new_lens',
      label: uiT('New Lens', 'नया लेंस'),
      description: uiT('Replace existing lens', 'मौजूदा लेंस बदलें'),
      icon: Maximize2,
      color: 'bg-th-elevated',
    },
    {
      value: 'contact_lens',
      label: uiT('Contact Lens', 'कॉन्टैक्ट लेंस'),
      description: uiT('Contact lens fitting', 'कॉन्टैक्ट लेंस फिटिंग'),
      icon: Circle,
      color: 'bg-th-elevated',
    },
    {
      value: 'service',
      label: uiT('Service', 'सेवा'),
      description: uiT('Repair & adjustments', 'मरम्मत और समायोजन'),
      icon: Wrench,
      color: 'bg-th-elevated',
    },
    {
      value: 'other',
      label: uiT('Other', 'अन्य'),
      description: uiT('General visit', 'सामान्य यात्रा'),
      icon: Grid3X3,
      color: 'bg-th-elevated',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', damping: 24, stiffness: 120 }}
      className="space-y-3"
    >
      {/* Visit Type Selection */}
      <section className="bg-th-surface rounded-lg border border-th-border p-3">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-sm bg-[#1ed760]/10 flex items-center justify-center">
            <Activity size={18} className="text-th-accent" />
          </div>
          <div>
            <h2 className="text-base font-bold text-th-text">
              {uiT('Visit Type', 'यात्रा प्रकार')}
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
          {VISIT_TYPES.map((vt) => {
            const Icon = vt.icon;
            const selected = visitType === vt.value;

            return (
              <motion.button
                key={vt.value}
                onClick={() => setVisitType(vt.value)}
                whileTap={{ scale: 0.95 }}
                className={`relative flex items-center gap-2 min-h-12 overflow-hidden rounded-md px-2 py-2 text-left transition-all ${
                  selected
                    ? 'bg-th-card shadow-[0_0_0_2px_#1ed760]'
                    : 'bg-th-elevated hover:bg-th-card'
                }`}
                title={vt.description}
                aria-pressed={selected}
              >
                <div
                  className={`w-5 h-5 rounded-sm shrink-0 ${vt.color} flex items-center justify-center`}
                >
                  <Icon size={20} className="text-th-text" />
                </div>
                <div className="text-xs sm:text-sm font-semibold text-th-text">{vt.label}</div>
                <div className="hidden text-xs text-th-secondary leading-tight">
                  {vt.description}
                </div>

                {selected && (
                  <motion.div
                    layoutId="visitTypeCheck"
                    className="ml-auto shrink-0 w-4 h-4 rounded-md bg-[#1ed760] flex items-center justify-center"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', damping: 18, stiffness: 300 }}
                  >
                    <Check size={14} className="text-black" strokeWidth={3} />
                  </motion.div>
                )}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Visit Details */}
      <section className="bg-th-surface rounded-lg border border-th-border p-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {/* Date Input */}
          <div className="relative group">
            <Calendar
              size={16}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-th-secondary pointer-events-none transition-colors group-focus-within:text-th-accent"
            />
            <input
              type="date"
              aria-label="Visit date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              className="w-full pl-11 pr-4 py-3 bg-th-elevated text-th-text rounded-md text-sm border border-th-border focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20 transition-all"
            />
          </div>

          {/* Doctor Input */}
          <div className="relative group">
            <User
              size={16}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-th-secondary pointer-events-none transition-colors group-focus-within:text-th-accent"
            />
            <input
              placeholder={uiT('Doctor name (optional)', 'डॉक्टर का नाम (वैकल्पिक)')}
              value={visitDoctor}
              onChange={(e) => setVisitDoctor(e.target.value)}
              className="w-full pl-11 pr-4 py-3 bg-th-elevated text-th-text rounded-md text-sm placeholder-th-secondary border border-th-border focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20 transition-all"
            />
          </div>

          {/* Remarks Input */}
          <div className="relative group">
            <MessageSquare
              size={16}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-th-secondary pointer-events-none transition-colors group-focus-within:text-th-accent"
            />
            <input
              placeholder={uiT('Remarks (optional)', 'टिप्पणी (वैकल्पिक)')}
              value={visitRemarks}
              onChange={(e) => setVisitRemarks(e.target.value)}
              className="w-full pl-11 pr-4 py-3 bg-th-elevated text-th-text rounded-md text-sm placeholder-th-secondary border border-th-border focus:outline-none focus:border-th-accent focus:ring-2 focus:ring-th-accent/20 transition-all"
            />
          </div>
        </div>
      </section>
    </motion.div>
  );
}
