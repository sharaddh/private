import SectionHeader from './SectionHeader';
import { eventLabel } from './eventLabel';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle, Pencil } from 'lucide-react';
import Modal from '../Modal';
import { useToast } from '../../context/ToastContext';
import {
  communicationsService,
  type WhatsAppTemplateMapping,
} from '../../services/communications.service';

const STATUS_OPTIONS = [
  'unconfigured',
  'configured',
  'awaiting_external_confirmation',
  'approved_confirmed',
  'rejected',
];

const STATUS_LABELS: Record<string, string> = {
  unconfigured: 'Not configured',
  configured: 'Configured',
  awaiting_external_confirmation: 'Awaiting Meta approval',
  approved_confirmed: 'Approved in Meta',
  rejected: 'Rejected',
};

interface ParameterRow {
  key: string;
  source: string;
}

interface TemplateForm {
  id: string;
  eventKey: string;
  metaTemplateName: string;
  languageCode: string;
  category: 'utility' | 'marketing';
  localStatus: string;
  headerType: string;
  notes: string;
  parameters: ParameterRow[];
}

function toForm(template: WhatsAppTemplateMapping): TemplateForm {
  const raw = Array.isArray(template.parameterMap) ? template.parameterMap : [];
  return {
    id: template.id,
    eventKey: template.eventKey,
    metaTemplateName: template.metaTemplateName,
    languageCode: template.languageCode,
    category: template.category,
    localStatus: template.localStatus,
    headerType: ['INVOICE_GENERATED', 'PRESCRIPTION_DOCUMENT'].includes(template.eventKey)
      ? 'document'
      : 'none',
    notes: template.notes || '',
    parameters: raw.map((row) => ({ key: row.key, source: row.source })),
  };
}

function statusClasses(status: string): string {
  if (status === 'approved_confirmed') return 'bg-th-accent/10 text-th-accent';
  if (status === 'rejected') return 'bg-red-500/10 text-red-700 dark:text-red-300';
  if (status === 'awaiting_external_confirmation') return 'bg-th-warning/10 text-th-warning';
  return 'bg-th-elevated text-th-secondary';
}

export default function CommunicationsTemplates() {
  const { success: showSuccess, error: showError } = useToast();
  const [templates, setTemplates] = useState<WhatsAppTemplateMapping[]>([]);
  const [otp, setOtp] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<TemplateForm | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [res, settings] = await Promise.all([
        communicationsService.getTemplates(),
        communicationsService.getSettings(),
      ]);
      setOtp(settings.data?.portalOtpEnabled ?? null);
      if (res.success && res.data) {
        setTemplates(res.data);
      } else {
        setLoadError(res.message || 'Unable to load templates');
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load templates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  function updateParameter(index: number, field: 'key' | 'source', value: string) {
    setForm((current) =>
      current
        ? {
            ...current,
            parameters: current.parameters.map((row, rowIndex) =>
              rowIndex === index ? { ...row, [field]: value } : row
            ),
          }
        : current
    );
  }

  function addParameter() {
    setForm((current) =>
      current
        ? {
            ...current,
            parameters: [
              ...current.parameters,
              { key: `param_${current.parameters.length + 1}`, source: '' },
            ],
          }
        : current
    );
  }

  function removeParameter(index: number) {
    setForm((current) =>
      current
        ? {
            ...current,
            parameters: current.parameters.filter((_, rowIndex) => rowIndex !== index),
          }
        : current
    );
  }

  async function save() {
    if (!form) return;
    if (!form.metaTemplateName.trim()) {
      showError('Meta template name is required');
      return;
    }
    if (form.parameters.some((row) => !row.key.trim() || !row.source.trim())) {
      showError('Every parameter needs a key and a source');
      return;
    }
    setSaving(true);
    try {
      const res = await communicationsService.patchTemplate(form.id, {
        metaTemplateName: form.metaTemplateName.trim(),
        languageCode: form.languageCode.trim(),
        category: form.category,
        localStatus: form.localStatus,
        headerType: form.headerType,
        bodyParamCount: form.parameters.length,
        parameterMap: form.parameters,
        notes: form.notes.trim() || null,
      });
      if (res.success) {
        showSuccess('Template mapping saved');
        setForm(null);
        await load();
      } else {
        showError(res.message || 'Unable to save template');
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to save template');
    } finally {
      setSaving(false);
    }
  }

  const [verifying, setVerifying] = useState<string | null>(null);
  async function toggleOtp() {
    setSaving(true);
    try {
      const r = await communicationsService.patchSettings({ portalOtpEnabled: !otp });
      if (!r.success || !r.data) throw new Error(r.message || 'Cannot update sign-in');
      setOtp(!!r.data.portalOtpEnabled);
      showSuccess(
        r.data.portalOtpEnabled ? 'WhatsApp sign-in enabled' : 'WhatsApp sign-in disabled'
      );
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Could not update sign-in');
    } finally {
      setSaving(false);
    }
  }
  async function markApproved(template: WhatsAppTemplateMapping, usePlan = false) {
    const plan = usePlan ? template.proposal : null;
    if (
      plan &&
      !window.confirm(
        'Verify ' +
          plan.name +
          ' with Meta and use it across all branches? Enabled automations will use this template immediately.'
      )
    )
      return;

    setVerifying(template.id);
    try {
      const res = await communicationsService.patchTemplate(template.id, {
        localStatus: 'approved_confirmed',
        ...(plan
          ? {
              metaTemplateName: plan.name,
              bodyParamCount: plan.fields.length,
              headerType: plan.header === 'DOCUMENT' ? 'document' : 'none',
              parameterMap: plan.fields.map((key) => ({ key, source: key })),
            }
          : {}),
      });
      if (res.success) {
        showSuccess('Template approval verified');
        await load();
      } else {
        showError(res.message || 'Unable to update template');
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to update template');
    } finally {
      setVerifying(null);
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Message templates"
        description="Match the name, language and fields in WhatsApp Manager. Verify approval before using a template."
        loading={loading}
        onReload={load}
        error={loadError}
      />
      {otp !== null && (
        <section className="wa-panel flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="max-w-xl">
            <h3 className="text-sm font-semibold">Portal sign-in · {otp ? 'On' : 'Off'}</h3>
            <p className="text-sm text-th-secondary mt-1">
              kmj_portal_login · Authentication · Copy code
            </p>
            <p className="text-sm text-th-secondary mt-1">
              Customers request a five-minute code on WhatsApp, then choose a profile linked to
              their registered number.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={saving || loading}
            onClick={() => void toggleOtp()}
          >
            {otp ? 'Turn off WhatsApp login' : 'Verify & enable login'}
          </button>
        </section>
      )}
      {!loadError && (!loading || templates.length > 0) && (
        <div className="wa-group wa-panel divide-y divide-th-border">
          {templates.map((template) => (
            <div key={template.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{eventLabel(template.eventKey)}</span>
                  <span
                    className={`rounded-sm px-2 py-0.5 text-xs ${statusClasses(template.localStatus)}`}
                  >
                    {STATUS_LABELS[template.localStatus] || template.localStatus}
                  </span>
                  <span className="rounded-sm bg-th-elevated px-2 py-0.5 text-xs text-th-secondary">
                    {template.category}
                  </span>
                </div>
                <p className="mt-1 text-sm text-th-secondary">
                  <span className="font-mono text-xs">
                    {template.metaTemplateName || '(no template)'}
                  </span>
                  {' · '}
                  {template.languageCode}
                  {' · '}
                  <span className="whitespace-nowrap">
                    {template.parameterMap?.length === 1
                      ? '1 field'
                      : (template.parameterMap?.length ?? 0) + ' fields'}
                  </span>
                </p>
                {template.proposal && (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer font-medium text-th-accent">
                      Portal template · {template.proposal.name}
                    </summary>
                    <p className="mt-2 text-th-secondary">{template.proposal.description}</p>
                    <div className="max-w-lg my-3 rounded-lg border border-th-border p-3 space-y-2 bg-th-elevated">
                      <strong>
                        {template.proposal.header === 'DOCUMENT'
                          ? template.eventKey === 'PRESCRIPTION_DOCUMENT'
                            ? 'Prescription PDF'
                            : 'Invoice PDF'
                          : template.proposal.header}
                      </strong>
                      <p>
                        {template.proposal.body.replace(
                          /\{\{(\d+)\}\}/g,
                          (_, n) => template.proposal!.samples[Number(n) - 1]
                        )}
                      </p>
                      <p className="text-xs text-th-secondary">{template.proposal.footer}</p>
                      <a
                        className="block border-t border-th-border pt-2 text-center text-th-accent"
                        href={template.proposal.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {template.proposal.button} ↗
                      </a>
                    </div>
                    <p className="text-xs text-th-secondary">
                      Example only · {template.proposal.fields.join(' / ')}
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm mt-3"
                      disabled={!!verifying || loading}
                      onClick={() => void markApproved(template, true)}
                    >
                      {verifying === template.id
                        ? 'Checking Meta…'
                        : 'Verify & use portal template'}
                    </button>
                  </details>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {template.localStatus !== 'approved_confirmed' && (
                  <button
                    className="btn btn-ghost btn-sm"
                    disabled={!!verifying || loading}
                    onClick={() => void markApproved(template)}
                  >
                    <CheckCircle size={16} />{' '}
                    {verifying === template.id ? 'Verifying…' : 'Verify approval'}
                  </button>
                )}
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={!!verifying || loading}
                  onClick={() => setForm(toForm(template))}
                >
                  <Pencil size={16} /> Edit
                </button>
              </div>
            </div>
          ))}
          {!loading && templates.length === 0 && (
            <div className="card p-6 text-sm text-th-secondary">No template mappings found.</div>
          )}
        </div>
      )}

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form ? `Edit · ${eventLabel(form.eventKey)}` : 'Template mapping'}
        size="lg"
      >
        {form && (
          <div className="wa-page space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-th-secondary">Meta template name</span>
                <input
                  className="input-field"
                  value={form.metaTemplateName}
                  onChange={(event) => setForm({ ...form, metaTemplateName: event.target.value })}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-th-secondary">Language code</span>
                <input
                  className="input-field"
                  value={form.languageCode}
                  onChange={(event) => setForm({ ...form, languageCode: event.target.value })}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-th-secondary">Category</span>
                <select className="input-field" value={form.category} disabled>
                  <option value="utility">utility</option>
                  <option value="marketing">marketing</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-th-secondary">Local status</span>
                <select
                  className="input-field"
                  value={form.localStatus}
                  onChange={(event) => setForm({ ...form, localStatus: event.target.value })}
                >
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status] || status}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-th-secondary">Header type</span>
                <div className="input-field">
                  {form.headerType === 'document'
                    ? 'PDF document'
                    : 'No media (fixed text allowed)'}
                </div>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-th-secondary">Notes</span>
                <input
                  className="input-field"
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">Body parameters</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={addParameter}>
                  Add parameter
                </button>
              </div>
              {form.parameters.map((row, index) => (
                <fieldset
                  key={index}
                  className="grid min-w-0 gap-2 rounded-xl border border-th-border p-3 sm:grid-cols-2"
                >
                  <legend className="px-1 text-sm font-semibold">Field {index + 1}</legend>
                  <label className="text-sm">
                    Template key
                    <input
                      className="input-field mt-1"
                      placeholder="customer_name"
                      value={row.key}
                      onChange={(event) => updateParameter(index, 'key', event.target.value)}
                    />
                  </label>
                  <label className="text-sm">
                    Data source
                    <input
                      className="input-field mt-1"
                      placeholder="customer_name"
                      value={row.source}
                      onChange={(event) => updateParameter(index, 'source', event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-ghost btn-sm justify-self-end sm:col-span-2"
                    aria-label={'Remove field ' + (index + 1)}
                    onClick={() => removeParameter(index)}
                  >
                    Remove
                  </button>
                </fieldset>
              ))}
              {form.parameters.length === 0 && (
                <p className="text-xs text-th-secondary">
                  No body parameters. Add rows in the same order as the variables in the Meta
                  template.
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn btn-ghost" onClick={() => setForm(null)} disabled={saving}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>
                {saving ? 'Saving...' : 'Save mapping'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
