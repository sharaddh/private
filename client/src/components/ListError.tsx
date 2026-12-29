import { useTranslate } from '../context/TranslateContext';

export default function ListError({ retry }: { retry: () => void }) {
  const { uiT } = useTranslate();
  return (
    <div role="alert" className="p-6 text-center text-th-secondary">
      {uiT('Could not load all records.', 'सभी रिकॉर्ड लोड नहीं हुए।')}
      <button
        type="button"
        className="ml-3 rounded-lg bg-th-elevated px-4 py-2 text-th-text"
        onClick={retry}
      >
        {uiT('Retry', 'फिर कोशिश करें')}
      </button>
    </div>
  );
}
