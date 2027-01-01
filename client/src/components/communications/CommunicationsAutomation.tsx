import SectionHeader from './SectionHeader';
import { eventLabel } from './eventLabel';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Plus, Zap } from 'lucide-react';
import Modal from '../Modal';
import { useToast } from '../../context/ToastContext';
import {
  communicationsService,
  type ReminderRule,
  type WhatsAppTemplateMapping,
  type WhatsAppTrigger,
} from '../../services/communications.service';

interface ReminderDraft {
  name: string;
  enabled: boolean;
  daysAfterBill: number;
  templateId: string;
}

export default function CommunicationsAutomation() {
  const { success: showSuccess, error: showError } = useToast();
  const [triggers, setTriggers] = useState<WhatsAppTrigger[]>([]);
  const [reminders, setReminders] = useState<ReminderRule[]>([]);
  const [templates, setTemplates] = useState<WhatsAppTemplateMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [reminderModal, setReminderModal] = useState<ReminderDraft | null>(null);
  const [savingReminder, setSavingReminder] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [triggerRes, reminderRes, templateRes] = await Promise.all([
        communicationsService.getTriggers(),
        communicationsService.getReminderRules(),
        communicationsService.getTemplates(),
      ]);
      if (
        !triggerRes.success ||
        !reminderRes.success ||
        !templateRes.success ||
        !triggerRes.data ||
        !reminderRes.data ||
        !templateRes.data
      )
        throw new Error('Could not load automation rules.');
      setTriggers(triggerRes.data);
      setReminders(reminderRes.data);
      setTemplates(templateRes.data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load automation settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const templatesByEvent = useMemo(() => {
    const map = new Map<string, WhatsAppTemplateMapping[]>();
    for (const template of templates) {
      const list = map.get(template.eventKey) || [];
      list.push(template);
      map.set(template.eventKey, list);
    }
    return map;
  }, [templates]);

  const reminderTemplates = templatesByEvent.get('PAYMENT_BALANCE_DUE') || [];

  async function updateTrigger(
    trigger: WhatsAppTrigger,
    patch: { enabled?: boolean; templateId?: string | null }
  ) {
    setSavingId(trigger.id);
    try {
      const res = await communicationsService.patchTrigger(trigger.id, patch);
      if (res.success && res.data) {
        setTriggers((current) =>
          current.map((row) => (row.id === trigger.id ? { ...row, ...res.data } : row))
        );
        showSuccess('Automation updated');
      } else {
        showError(res.message || 'Unable to update automation');
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to update automation');
    } finally {
      setSavingId(null);
    }
  }

  function toggleTrigger(trigger: WhatsAppTrigger, enabled: boolean) {
    if (enabled && !trigger.templateId) {
      showError('Select a template before enabling this automation');
      return;
    }
    void updateTrigger(trigger, { enabled });
  }

  async function updateReminder(
    rule: ReminderRule,
    patch: { enabled?: boolean; daysAfterBill?: number; templateId?: string | null; name?: string }
  ) {
    setSavingId(rule.id);
    try {
      const res = await communicationsService.patchReminderRule(rule.id, patch);
      if (res.success && res.data) {
        setReminders((current) =>
          current.map((row) => (row.id === rule.id ? { ...row, ...res.data } : row))
        );
        showSuccess('Reminder rule updated');
      } else {
        showError(res.message || 'Unable to update reminder rule');
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to update reminder rule');
    } finally {
      setSavingId(null);
    }
  }

  async function saveReminder() {
    if (!reminderModal) return;
    if (!reminderModal.name.trim()) {
      showError('Reminder name is required');
      return;
    }
    setSavingReminder(true);
    try {
      const res = await communicationsService.createReminderRule({
        name: reminderModal.name.trim(),
        enabled: reminderModal.enabled,
        daysAfterBill: reminderModal.daysAfterBill,
        templateId: reminderModal.templateId || null,
      });
      if (res.success) {
        showSuccess('Reminder rule created');
        setReminderModal(null);
        await load();
      } else {
        showError(res.message || 'Unable to create reminder rule');
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to create reminder rule');
    } finally {
      setSavingReminder(false);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Automation"
        description="Rules apply to all branches. Verify a template before enabling its rule."
        loading={loading}
        onReload={load}
        error={loadError}
      />
      {!loadError && (!loading || triggers.length > 0) && (
        <>
          <section className="space-y-3">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <Zap size={16} /> Order updates, payments and customer reminders
            </h3>
            <div className="wa-group wa-panel divide-y divide-th-border">
              {triggers
                .filter((t) => t.eventKey !== 'PAYMENT_BALANCE_DUE')
                .map((trigger) => {
                  const options = templatesByEvent.get(trigger.eventKey) || [];
                  const selected = options.find((row) => row.id === trigger.templateId);
                  const selectedApproved = selected?.localStatus === 'approved_confirmed';
                  return (
                    <div
                      key={trigger.id}
                      className="flex flex-col gap-3 p-4 xl:flex-row xl:items-center"
                    >
                      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">{eventLabel(trigger.eventKey)}</p>
                          {trigger.eventKey.startsWith('CUSTOMER_') && (
                            <p className="text-xs text-th-secondary">
                              Manual only. Enables verified languages on customer cards.
                            </p>
                          )}
                          {!selectedApproved && (
                            <p className="mt-1 text-sm text-th-warning">
                              {selected ? 'Verify template approval' : 'Select a template'}
                            </p>
                          )}
                        </div>
                        <label className="flex shrink-0 items-center gap-2 text-sm">
                          <span className="text-th-secondary">
                            {trigger.enabled ? 'On' : 'Off'}
                          </span>
                          <input
                            role="switch"
                            type="checkbox"
                            aria-label={eventLabel(trigger.eventKey)}
                            checked={trigger.enabled}
                            disabled={
                              !!savingId || loading || (!trigger.enabled && !selectedApproved)
                            }
                            onChange={(event) => toggleTrigger(trigger, event.target.checked)}
                          />
                        </label>
                      </div>
                      <select
                        aria-label={eventLabel(trigger.eventKey) + ' template'}
                        className="input-field xl:max-w-[48%]"
                        value={trigger.templateId || ''}
                        disabled={!!savingId || loading}
                        onChange={(event) =>
                          void updateTrigger(trigger, { templateId: event.target.value || null })
                        }
                      >
                        <option value="">Select a template…</option>
                        {options.map((template) => (
                          <option
                            key={template.id}
                            value={template.id}
                            disabled={
                              trigger.enabled && template.localStatus !== 'approved_confirmed'
                            }
                          >
                            {template.metaTemplateName} ({template.languageCode})
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              {!loading && triggers.length === 0 && (
                <div className="card p-6 text-sm text-th-secondary">No triggers found.</div>
              )}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                <BellRing size={16} /> Payment reminder rules
              </h3>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  setReminderModal({
                    name: '',
                    enabled: false,
                    daysAfterBill: 7,
                    templateId: reminderTemplates[0]?.id || '',
                  })
                }
              >
                <Plus size={16} /> Add rule
              </button>
            </div>
            <div className="wa-group wa-panel divide-y divide-th-border">
              {reminders.map((rule) => (
                <div key={rule.id} className="flex flex-col gap-3 p-4 xl:flex-row xl:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{rule.name}</p>
                    <p className="text-xs text-th-secondary">
                      {reminderTemplates.find((t) => t.id === rule.templateId)?.metaTemplateName ||
                        'No template selected'}
                    </p>
                  </div>
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-th-secondary">Days after bill</span>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      className="input-field max-w-24"
                      defaultValue={rule.daysAfterBill}
                      disabled={savingId === rule.id}
                      onBlur={(event) => {
                        const value = Number(event.target.value);
                        if (!event.target.validity.valid || !Number.isInteger(value) || value < 1) {
                          event.target.value = String(rule.daysAfterBill);
                          showError('Enter a whole number between 1 and 365 days');
                          return;
                        }
                        if (value !== rule.daysAfterBill) {
                          void updateReminder(rule, { daysAfterBill: value });
                        }
                      }}
                    />
                  </label>
                  <select
                    aria-label={rule.name + ' template'}
                    className="input-field w-full md:w-64"
                    value={rule.templateId || ''}
                    disabled={savingId === rule.id}
                    onChange={(event) =>
                      void updateReminder(rule, { templateId: event.target.value || null })
                    }
                  >
                    <option value="">Select a template…</option>
                    {reminderTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.metaTemplateName} ({template.languageCode})
                      </option>
                    ))}
                  </select>
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-th-secondary">Enabled</span>
                    <input
                      role="switch"
                      type="checkbox"
                      className="toggle h-4 w-8"
                      aria-label={rule.name}
                      checked={rule.enabled}
                      disabled={
                        savingId === rule.id ||
                        (!rule.enabled &&
                          !reminderTemplates.some(
                            (t) =>
                              t.id === rule.templateId && t.localStatus === 'approved_confirmed'
                          ))
                      }
                      onChange={(event) =>
                        void updateReminder(rule, { enabled: event.target.checked })
                      }
                    />
                  </label>
                </div>
              ))}
              {!loading && reminders.length === 0 && (
                <div className="card p-6 text-sm text-th-secondary">No reminder rules yet.</div>
              )}
            </div>
          </section>
        </>
      )}
      <Modal
        open={!!reminderModal}
        onClose={() => setReminderModal(null)}
        title="Add payment reminder rule"
      >
        {reminderModal && (
          <div className="wa-page space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block text-th-secondary">Rule name</span>
              <input
                className="input-field"
                value={reminderModal.name}
                onChange={(event) =>
                  setReminderModal({ ...reminderModal, name: event.target.value })
                }
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-th-secondary">Days after bill</span>
              <input
                type="number"
                min={1}
                max={365}
                className="input-field"
                value={reminderModal.daysAfterBill}
                onChange={(event) =>
                  setReminderModal({
                    ...reminderModal,
                    daysAfterBill: Number(event.target.value) || 1,
                  })
                }
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-th-secondary">Template</span>
              <select
                className="input-field"
                value={reminderModal.templateId}
                onChange={(event) =>
                  setReminderModal({ ...reminderModal, templateId: event.target.value })
                }
              >
                <option value="">Select a template…</option>
                {reminderTemplates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.metaTemplateName} ({template.languageCode})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="toggle h-4 w-8"
                checked={reminderModal.enabled}
                onChange={(event) =>
                  setReminderModal({ ...reminderModal, enabled: event.target.checked })
                }
              />
              <span>Enable immediately</span>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                className="btn btn-ghost"
                onClick={() => setReminderModal(null)}
                disabled={savingReminder}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => void saveReminder()}
                disabled={savingReminder}
              >
                {savingReminder ? 'Saving…' : 'Create rule'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
