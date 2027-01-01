import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import { useApi } from '../hooks';
import api from '../api';
import ListError from './ListError';
import type { Todo } from '../types';
const url = '/api/workspace/todos';
export default function DashboardTasks() {
  const { uiT: t } = useTranslate();
  const toast = useToast();
  const { data, loading, error, refetch } = useApi<Todo[]>(() => api.get<Todo[]>(url));
  const [text, setText] = useState('');
  const [editing, setEditing] = useState('');
  const [saving, setSaving] = useState(false);
  const disabled = saving || loading;
  function reset() {
    setText('');
    setEditing('');
  }
  async function change(id: string, action: 'save' | 'toggle' | 'delete', done?: boolean) {
    if (disabled) return;
    if (action === 'delete' && !confirm(t('Delete this task?', 'यह काम हटाएं?'))) return;
    const [task, ...rest] = text.trim().split('\n');
    const payload = { task: task.trim(), notes: rest.join('\n').trim() };
    setSaving(true);
    try {
      const path = url + '/' + id;
      const result =
        action === 'delete'
          ? await api.del(path)
          : action === 'toggle'
            ? await api.patch(path, { done })
            : id
              ? await api.patch(path, payload)
              : await api.post(url, payload);
      if (!result.success) throw Error();
      if (action === 'save' || (action === 'delete' && id === editing)) reset();
      refetch();
    } catch {
      toast.error(
        t('Could not update task. Please retry.', 'काम अपडेट नहीं हुआ। फिर प्रयास करें।')
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="desk-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void change(editing, 'save');
        }}
      >
        <textarea
          rows={2}
          disabled={disabled}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t('Task', 'काम')}
          placeholder={t('Task on the first line, notes below', 'पहली पंक्ति में काम, नीचे नोट्स')}
        />
        <div className="flex justify-end gap-2">
          {editing && (
            <button type="button" className="desk-btn" disabled={disabled} onClick={reset}>
              {t('Cancel', 'रद्द करें')}
            </button>
          )}
          <button className="desk-btn desk-primary" disabled={!text.trim() || disabled}>
            {editing ? t('Save changes', 'परिवर्तन सहेजें') : t('Add task', 'काम जोड़ें')}
          </button>
        </div>
      </form>
      {error ? (
        <ListError retry={refetch} />
      ) : loading ? (
        <p>{t('Loading…', 'लोड हो रहा है…')}</p>
      ) : !data?.length ? (
        <p>{t('No tasks yet.', 'अभी कोई काम नहीं।')}</p>
      ) : (
        [...data]
          .sort((a, b) => Number(a.done) - Number(b.done))
          .map((item) => (
            <div key={item._id} className="desk-task">
              <label>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={item.done}
                  onChange={(e) => change(item._id, 'toggle', e.target.checked)}
                />
                <span className={item.done ? 'line-through text-th-secondary' : ''}>
                  {item.task}
                  <small>{item.notes}</small>
                </span>
              </label>
              <button
                className="desk-btn"
                aria-label={t('Edit task', 'काम संपादित करें') + ' ' + item.task}
                disabled={disabled}
                onClick={() => {
                  setText([item.task, item.notes].filter(Boolean).join('\n'));
                  setEditing(item._id);
                  document.querySelector<HTMLTextAreaElement>('.desk-dialog textarea')?.focus();
                }}
              >
                <Pencil size={15} />
              </button>
              <button
                className="desk-btn"
                aria-label={t('Delete task', 'काम हटाएं') + ' ' + item.task}
                disabled={disabled}
                onClick={() => change(item._id, 'delete')}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))
      )}
    </div>
  );
}
