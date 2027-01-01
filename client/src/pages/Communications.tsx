import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  CreditCard,
  FileText,
  LayoutDashboard,
  Megaphone,
  MessageCircle,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import CommunicationsTemplates from '../components/communications/CommunicationsTemplates';
import CommunicationsAutomation from '../components/communications/CommunicationsAutomation';
import CommunicationsCampaigns from '../components/communications/CommunicationsCampaigns';
import CommunicationsBilling from '../components/communications/CommunicationsBilling';
import CommunicationsLogs from '../components/communications/CommunicationsLogs';
import CommunicationsOverview from '../components/communications/CommunicationsOverview';
import { useAuth } from '../context/AuthContext';
import { useTranslate } from '../context/TranslateContext';
import {
  communicationsService,
  type WhatsAppStatusPayload,
} from '../services/communications.service';
import '../components/communications/communications.css';

const tabs = [
  { key: 'overview', label: 'Overview', hi: 'सारांश', icon: LayoutDashboard },
  { key: 'logs', label: 'Messages', hi: 'संदेश', icon: MessageCircle },
  { key: 'campaigns', label: 'Announcements', hi: 'घोषणाएँ', icon: Megaphone },
  { key: 'automation', label: 'Automation', hi: 'ऑटोमेशन', icon: BellRing },
  { key: 'templates', label: 'Templates', hi: 'टेम्पलेट', icon: FileText },
  { key: 'billing', label: 'Billing', hi: 'बिलिंग', icon: CreditCard },
] as const;
type Tab = (typeof tabs)[number]['key'];

export default function Communications() {
  const { currentBranch, user } = useAuth();
  const { uiT: t } = useTranslate();
  if (!user) return null;
  if (!currentBranch)
    return (
      <p role="status">
        {t('Select an active branch in Settings.', 'सेटिंग्स में सक्रिय शाखा चुनें।')}
      </p>
    );
  return <BranchCommunications key={user._id + ':' + currentBranch._id} />;
}

function BranchCommunications() {
  const { currentBranch, user } = useAuth();
  const { uiT: t } = useTranslate();
  const [params, setParams] = useSearchParams();
  const tab =
    tabs.find(
      (item) => item.key === params.get('tab') && (item.key !== 'billing' || user?.role === 'owner')
    )?.key ?? 'overview';
  const [data, setData] = useState<WhatsAppStatusPayload | null>(null);
  const [pending, setPending] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [refresh, setRefresh] = useState(0);
  const sequence = useRef(0);
  const select = (key: Tab, status?: string) =>
    setParams(key === 'overview' ? {} : { tab: key, ...(status ? { status } : {}) }, {
      replace: true,
    });
  const load = useCallback(async () => {
    const request = ++sequence.current;
    setPending(true);
    try {
      const res = await communicationsService.getStatus();
      if (request !== sequence.current) return;
      if (!res.success || !res.data) throw new Error();
      setData(res.data);
      setCheckedAt(new Date());
      setFailed(false);
    } catch {
      if (request === sequence.current) setFailed(true);
    } finally {
      if (request === sequence.current) setPending(false);
    }
  }, []);
  const needsStatus = tab === 'overview' || tab === 'campaigns';
  useEffect(() => {
    if (!needsStatus) return;
    const timer = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load, needsStatus]);

  return (
    <div className="wa-page min-w-0 space-y-4 pt-2 pb-6 text-th-text">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">WhatsApp</h1>
          <p className="mt-0.5 flex flex-wrap gap-x-1 text-[13px] text-th-secondary">
            <span>
              {tab === 'automation' || tab === 'templates'
                ? t('Shared by all branches', 'सभी शाखाओं के लिए साझा')
                : currentBranch?.name}
            </span>
            {tab === 'overview' && checkedAt && (
              <span className="whitespace-nowrap">
                · {t('Updated', 'अपडेट')}{' '}
                {checkedAt.toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                  timeZone: 'Asia/Kolkata',
                })}
              </span>
            )}
          </p>
        </div>
        {(tab === 'overview' || tab === 'billing') && (
          <button
            className="btn-secondary btn-sm shrink-0"
            disabled={tab === 'overview' && (pending || saving)}
            onClick={() => {
              setRefresh((n) => n + 1);
              if (tab === 'overview') void load();
            }}
          >
            <RefreshCw
              size={16}
              className={tab === 'overview' && pending ? 'motion-safe:animate-spin' : ''}
            />
            {t('Refresh', 'रीफ़्रेश')}
          </button>
        )}
      </header>

      <nav className="wa-navigation" aria-label={t('WhatsApp sections', 'WhatsApp अनुभाग')}>
        {tabs.map(({ key, label, hi, icon: Icon }) =>
          key === 'billing' && user?.role !== 'owner' ? null : (
            <button
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              className="flex items-center justify-center gap-2 text-sm font-semibold transition-colors"
              onClick={() => select(key)}
            >
              <Icon size={16} aria-hidden />
              {t(label, hi)}
            </button>
          )
        )}
      </nav>
      {failed && (tab === 'overview' || tab === 'campaigns') && (
        <div role="alert" className="wa-panel flex flex-wrap items-center gap-3 p-4 text-sm">
          <AlertCircle className="text-th-warning" size={20} />
          <p className="min-w-40 flex-1">
            {t('Could not refresh WhatsApp status.', 'WhatsApp की स्थिति नहीं मिली।')}{' '}
            {data && t('Showing the last update.', 'पिछला अपडेट दिख रहा है।')}
          </p>
          <button disabled={pending} className="btn-secondary btn-sm" onClick={() => void load()}>
            {t('Try again', 'फिर कोशिश करें')}
          </button>
        </div>
      )}
      {tab === 'overview' && pending && !data && (
        <div role="status" className="wa-panel space-y-4 p-5 motion-safe:animate-pulse">
          <p className="text-sm text-th-secondary">
            {t('Checking WhatsApp…', 'WhatsApp की जाँच हो रही है…')}
          </p>
          <div className="h-20 rounded-xl bg-th-elevated" />
          <div className="h-48 rounded-xl bg-th-elevated" />
        </div>
      )}
      {tab === 'overview' && data && (
        <CommunicationsOverview
          data={data}
          refresh={refresh}
          locked={pending || failed || saving}
          setSaving={setSaving}
          reload={load}
          onMessages={(status) => select('logs', status)}
          onAutomation={() => select('automation')}
        />
      )}
      {tab === 'logs' && (
        <CommunicationsLogs
          status={params.get('status') ?? ''}
          onFilter={(status) => select('logs', status)}
        />
      )}
      {tab === 'billing' && user?.role === 'owner' && currentBranch && (
        <div className="wa-panel p-4 sm:p-6">
          <CommunicationsBilling
            key={user._id}
            owner={user._id || user.username}
            branchId={currentBranch._id}
            refresh={refresh}
          />
        </div>
      )}
      {tab === 'templates' && <CommunicationsTemplates />}
      {tab === 'automation' && <CommunicationsAutomation />}
      {tab === 'campaigns' && (
        <CommunicationsCampaigns
          enabled={!pending && !failed && !!data?.effectiveCampaignSendEnabled}
          onTemplates={() => select('templates')}
        />
      )}
    </div>
  );
}
