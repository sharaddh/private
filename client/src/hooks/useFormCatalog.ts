import { useEffect, useRef, useState } from 'react';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import { layerCount } from '../utils/visit';

export const optionLabels = {
  frameBrand: ['Frame brand', 'फ्रेम ब्रांड'],
  frameModel: ['Frame model', 'फ्रेम मॉडल'],
  frameColors: ['Frame color', 'फ्रेम का रंग'],
  frameSku: ['Frame SKU', 'फ्रेम SKU'],
  lensBrand: ['Lens brand', 'लेंस ब्रांड'],
  lensSku: ['Lens SKU', 'लेंस SKU'],
  lensDesigns: ['Lens design', 'लेंस प्रकार'],
  lensIndexes: ['Lens index', 'लेंस इंडेक्स'],
  lensCoatings: ['Lens coating', 'लेंस कोटिंग'],
  lensLayers: ['Layers', 'लेयर'],
  lensFeatures: ['Lens feature', 'लेंस फीचर'],
  accessoryNames: ['Accessory name', 'एक्सेसरी का नाम'],
} as const;
export type CatalogField = keyof typeof optionLabels;
type FormCatalog = Record<CatalogField, string[]>;
const empty = Object.fromEntries(
  Object.keys(optionLabels).map((k) => [k, [] as string[]])
) as FormCatalog;
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
export function cleanOption(field: CatalogField, raw: string) {
  return field === 'lensLayers' ? layerCount(raw) : raw.trim().replace(/\s+/g, ' ');
}
export const optionLimit = (field: CatalogField) => (field === 'lensDesigns' ? 60 : 180);

export function useFormCatalog(active = true) {
  const { currentBranchId } = useAuth();
  const { uiT } = useTranslate();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const [remote, setRemote] = useState<{ id: string; catalog: FormCatalog }>();
  const [result, setResult] = useState<{ branch: string; version: number; failed: boolean }>();
  const loading = active && (result?.branch !== currentBranchId || result?.version !== version);
  const failed = Boolean(!loading && result?.failed);
  const recent = useRef<{ branch: string; field: CatalogField; value: string }[]>([]);
  const [saved, setSaved] = useState('');
  const pending = useRef(new Set<string>());
  const catalog = remote?.id === currentBranchId && remote ? remote.catalog : empty;

  useEffect(() => {
    if (!active || !currentBranchId) return;
    let cancelled = false;
    recent.current = [];
    api
      .get<FormCatalog>('/api/workspace/catalog')
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.data) throw new Error();
        // A slow first load must not overwrite values saved while it was in flight.
        const data = { ...res.data };
        for (const entry of recent.current) {
          const { branch, field, value } = entry;
          if (branch === currentBranchId && !data[field].some((s) => key(s) === key(value)))
            data[field] = [value, ...data[field]];
        }
        setRemote({ id: currentBranchId, catalog: data });
        setResult({ branch: currentBranchId, version, failed: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ branch: currentBranchId, version, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [currentBranchId, version, active]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(''), 2600);
    return () => clearTimeout(timer);
  }, [saved]);

  function hasOption(field: string, value: string) {
    const expected = key(value);
    return catalog[field as CatalogField]?.some((item) => key(item) === expected);
  }
  function label(field: CatalogField) {
    const [en, hi] = optionLabels[field];
    return uiT(en, hi);
  }
  async function remember(field: CatalogField, raw: string) {
    const value = cleanOption(field, raw);
    if (!currentBranchId || !value || hasOption(field, value)) return;
    const token = [currentBranchId, field, key(value)].join(':');
    if (pending.current.has(token)) return;
    pending.current.add(token);
    try {
      const res = await api.post<{ created: boolean; value: string }>('/api/workspace/options', {
        field,
        value,
      });
      if (!res.success || !res.data) throw new Error();
      const stored = res.data.value;
      recent.current.push({ branch: currentBranchId, field, value: stored });
      setRemote((prev) => {
        const before = prev?.id === currentBranchId ? prev.catalog : empty;
        if (before[field].some((s) => key(s) === key(stored))) return prev;
        return { id: currentBranchId, catalog: { ...before, [field]: [stored, ...before[field]] } };
      });
      if (res.data.created) {
        const name =
          field === 'lensLayers'
            ? 'layer count'
            : optionLabels[field][0].toLowerCase().replace('sku', 'SKU');
        setSaved(
          uiT(
            'Saved new ' + name + ' · ' + stored,
            'नया ' + optionLabels[field][1] + ' सहेजा · ' + stored
          )
        );
      }
    } catch {
      toast.error(
        uiT(
          'Could not save ' + label(field) + ' as a suggestion. Your entry is still here.',
          label(field) + ' का सुझाव नहीं सहेजा गया। जानकारी फ़ॉर्म में है।'
        )
      );
    } finally {
      pending.current.delete(token);
    }
  }
  return {
    catalog,
    hasOption,
    remember,
    label,
    saved,
    loading,
    failed,
    reload: () => setVersion((v) => v + 1),
  };
}
export type FormOptions = ReturnType<typeof useFormCatalog>;
export const CATALOG_OPTION_HINDI: Record<string, string> = {
  Black: 'काला',
  Brown: 'भूरा',
  Tortoise: 'टॉर्टोइज़',
  Gold: 'गोल्ड',
  Silver: 'सिल्वर',
  'Rose Gold': 'रोज़ गोल्ड',
  Blue: 'नीला',
  Grey: 'ग्रे',
  Transparent: 'पारदर्शी',
  'Anti-Glare': 'एंटी-ग्लेयर',
  'Blue Cut': 'ब्लू कट',
  'Scratch Resistant': 'स्क्रैच रेज़िस्टेंट',
  'UV Protection': 'यूवी प्रोटेक्शन',
  Photochromic: 'फोटोक्रोमिक',
  Hydrophobic: 'हाइड्रोफोबिक',
  'Cleaning Cloth': 'क्लीनिंग कपड़ा',
  'Lens Spray': 'लेंस स्प्रे',
  Case: 'केस',
  Chain: 'चेन',
  'Screwdriver Kit': 'स्क्रूड्राइवर किट',
  'Nose Pads': 'नोज़ पैड',
};
