import { useState } from 'react';
import { Check, Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  useFormCatalog,
  type CatalogField,
  cleanOption,
  optionLimit,
} from '../../hooks/useFormCatalog';
import { useTranslate } from '../../context/TranslateContext';
import api from '../../api';

const sections = {
  frames: ['frameBrand', 'frameModel', 'frameColors', 'frameSku'],
  lenses: [
    'lensBrand',
    'lensDesigns',
    'lensIndexes',
    'lensCoatings',
    'lensLayers',
    'lensFeatures',
    'lensSku',
  ],
  accessories: ['accessoryNames'],
} as const;
const input =
  'min-w-0 w-full bg-th-base border border-th-border focus:outline-none focus:border-th-accent rounded-md text-sm px-3 h-10';
const action =
  'shrink-0 inline-flex h-10 w-10 justify-center items-center rounded-md hover:bg-th-hover text-th-secondary';
type Edit = { previous: string; value: string; remove?: boolean };
export default function StringListEditor({ section }: { section: keyof typeof sections }) {
  const { uiT } = useTranslate();
  const [notice, setNotice] = useState('');
  const { catalog, label, loading, failed, reload } = useFormCatalog();
  const [field, setField] = useState<CatalogField>(sections[section][0]);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState<Edit>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const filtered = catalog[field].filter((s) =>
    s.toLowerCase().includes(query.trim().toLowerCase())
  );
  function reset() {
    setNotice('');
    setEdit(undefined);
    setError('');
  }
  async function submit(change?: Edit) {
    if (saving) return;
    const value = change?.remove ? undefined : cleanOption(field, change?.value ?? draft);
    if (!value && !change?.remove) {
      setError(
        field === 'lensLayers'
          ? uiT('Enter a count such as 2 or 10L.', '2 या 10L जैसी संख्या भरें।')
          : uiT('Enter a value.', 'विकल्प भरें।')
      );
      return;
    }
    setNotice('');
    setSaving(true);
    setError('');
    try {
      const path = '/api/workspace/options';
      if (change) {
        const res = await api.put(path, { field, previous: change.previous, value });
        if (!res.success) throw new Error(res.message);
      } else {
        const res = await api.post<{ created: boolean }>(path, { field, value });
        if (!res.success) throw new Error(res.message);
        if (!res.data?.created)
          throw new Error(uiT('Already in this list.', 'यह पहले से सूची में है।'));
        setDraft('');
      }
      reset();
      setNotice(
        change?.remove
          ? uiT('Suggestion removed', 'सुझाव हटाया गया')
          : uiT('Suggestion saved', 'सुझाव सहेजा गया')
      );
      setQuery('');
      reload();
    } catch (e) {
      setError(
        (e instanceof Error && e.message) ||
          uiT('Could not save. Please retry.', 'सहेजा नहीं गया। फिर कोशिश करें।')
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <fieldset disabled={saving} className="min-w-0 space-y-4">
      {sections[section].length > 1 && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-1.5">
          {sections[section].map((f) => (
            <button
              type="button"
              key={f}
              aria-pressed={field === f}
              className={
                'min-h-10 rounded-md px-2 font-medium text-sm border ' +
                (field === f
                  ? 'border-th-accent bg-th-accent/10 text-th-text'
                  : 'border-th-border text-th-secondary hover:bg-th-hover')
              }
              onClick={() => {
                if (f === field) return;
                setField(f);
                reset();
                setDraft('');
                setQuery('');
              }}
            >
              {label(f)}{' '}
              <span className="ml-1 text-xs tabular-nums text-th-secondary">
                {catalog[f].length}
              </span>
            </button>
          ))}
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm inline-flex items-center gap-1.5 text-th-text">
          <Check size={14} className="text-th-accent" />
          {notice}
        </p>
      )}
      {failed ? (
        <p role="alert" className="text-sm">
          {uiT('Could not load suggestions.', 'सुझाव लोड नहीं हुए।')}{' '}
          <button type="button" className="underline" onClick={reload}>
            {uiT('Retry', 'फिर कोशिश करें')}
          </button>
        </p>
      ) : loading ? (
        <Loader2 className="animate-spin" size={20} />
      ) : (
        <>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input
              className={input}
              aria-label={uiT('New ', 'नया ') + label(field)}
              placeholder={
                field === 'lensLayers'
                  ? uiT('e.g. 10L', 'जैसे 10L')
                  : uiT('New ', 'नया ') + label(field).toLowerCase()
              }
              value={draft}
              maxLength={optionLimit(field)}
              disabled={!!edit}
              onChange={(e) => {
                setDraft(e.target.value);
                setError('');
              }}
            />
            <button
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-md text-sm font-semibold bg-[#1ed760] text-black shrink-0 disabled:opacity-50"
              disabled={!!edit}
              type="submit"
            >
              <Plus size={16} />
              {uiT('Add', 'जोड़ें')}
            </button>
          </form>
          {error && (
            <div role="alert" className="text-sm text-red-500">
              {error}{' '}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  reset();
                  reload();
                }}
              >
                {uiT('Reload list', 'सूची रीफ़्रेश करें')}
              </button>
            </div>
          )}
          {catalog[field].length > 0 && (
            <div className="relative">
              <Search size={16} className="absolute left-3 top-3 text-th-muted" />
              <input
                type="search"
                className={input + ' pl-10'}
                aria-label={uiT('Search suggestions', 'सुझाव खोजें')}
                placeholder={uiT('Search suggestions', 'सुझाव खोजें')}
                value={query}
                onChange={(e) => {
                  reset();
                  setQuery(e.target.value);
                }}
              />
            </div>
          )}
          <ul className="divide-y divide-th-border max-h-96 overflow-y-auto">
            {filtered.length === 0 && (
              <li className="py-5 text-sm text-th-secondary text-center">
                {query
                  ? uiT('No matching suggestions', 'कोई सुझाव नहीं मिला')
                  : uiT('No saved suggestions yet.', 'अभी कोई सुझाव नहीं है।')}
              </li>
            )}
            {filtered.map((v) => (
              <li className="py-1.5" key={v}>
                {edit?.previous === v ? (
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submit(edit);
                    }}
                  >
                    {edit.remove ? (
                      <span className="flex-1 text-sm break-all">
                        {uiT('Remove', 'हटाएँ')} “{v}”?
                      </span>
                    ) : (
                      <input
                        className={input}
                        autoFocus
                        aria-label={uiT('Edit ', 'बदलें ') + v}
                        value={edit.value}
                        maxLength={optionLimit(field)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') reset();
                        }}
                        onChange={(e) => {
                          setEdit({ ...edit, value: e.target.value });
                          setError('');
                        }}
                      />
                    )}
                    <button
                      type="submit"
                      className={
                        'inline-flex shrink-0 gap-1 items-center px-3 h-10 rounded-md text-sm font-semibold ' +
                        (edit.remove ? 'bg-red-500/10 text-red-500' : 'bg-[#1ed760] text-black')
                      }
                    >
                      {edit.remove ? (
                        uiT('Remove', 'हटाएँ')
                      ) : (
                        <>
                          <Check size={15} />
                          {uiT('Save', 'सहेजें')}
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={uiT('Cancel', 'रद्द करें')}
                      className={action}
                      onClick={reset}
                    >
                      <X size={16} />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center">
                    <span className="px-2 flex-1 break-all text-sm font-medium">{v}</span>
                    <button
                      type="button"
                      aria-label={uiT('Rename ', 'नाम बदलें ') + v}
                      className={action}
                      onClick={() => {
                        setError('');
                        setNotice('');
                        setEdit({ previous: v, value: v });
                      }}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={uiT('Remove ', 'हटाएँ ') + v}
                      className={action + ' hover:text-red-500'}
                      onClick={() => {
                        setError('');
                        setNotice('');
                        setEdit({ previous: v, value: v, remove: true });
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}
