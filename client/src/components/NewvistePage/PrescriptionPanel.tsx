import { motion } from 'framer-motion';
import PrescriptionEditor from '../PrescriptionEditor';
import PrescriptionDetails from '../PrescriptionDetails';

interface Prescription {
  rightEye: { dv: any; nv: any; pc: any };
  leftEye: { dv: any; nv: any; pc: any };
  pd: string;
  pdLeft: string;
  pdRight: string;
  notes: string;
  problems: string;
}

interface Props {
  prescription: Prescription;
  setPrescription: (p: Prescription | ((prev: Prescription) => Prescription)) => void;
  usePrescription?: boolean;
  setUsePrescription?: (v: boolean | ((prev: boolean) => boolean)) => void;
}

export default function PrescriptionPanel({
  prescription,
  setPrescription,
  usePrescription,
  setUsePrescription,
}: Props) {
  function autoEnable() {
    if (!usePrescription && setUsePrescription) setUsePrescription(true);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-3"
    >
      <PrescriptionEditor
        rx={prescription}
        onChange={(side, eye) => {
          autoEnable();
          setPrescription((p) => ({ ...p, [side]: eye }));
        }}
      />
      <PrescriptionDetails
        value={prescription}
        onChange={(patch) => {
          autoEnable();
          setPrescription((p) => ({ ...p, ...patch }));
        }}
      />
    </motion.div>
  );
}
