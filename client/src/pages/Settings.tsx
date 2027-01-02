import { PortalOffer } from '../components/PortalAdmin';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';

import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import {
  Pencil,
  User,
  Shield,
  Upload,
  MessageCircle,
  LogOut,
  Trash2,
  X,
  Building2,
  Globe,
  Phone,
  Mail,
  MapPin,
  Smartphone,
  Key,
  AtSign,
  UserPlus,
  Search,
  RefreshCw,
  Loader2,
  ArrowRight,
  Glasses,
  PanelsTopLeft,
  Crown,
  Layers,
  Grid3X3,
} from 'lucide-react';
import type { User as AppUser } from '../types';
import { directoryRows, branchOwner } from './settings/directory';
import './settings/settings.css';
import SettingsHeader from './settings/SettingsHeader';
import SectionNav from './settings/SectionNav';

import SectionCard from './settings/SectionCard';
import { Input, Textarea, Select } from './settings/FormField';
import AccountPanel, { PasswordEditor } from './settings/AccountPanel';
import StringListEditor from './settings/StringListEditor';
import {
  communicationsService,
  type WhatsAppStatusPayload,
} from '../services/communications.service';

interface Branch {
  _id: string;
  name: string;
  code: string;
  dbName: string;
  address: string;
  phone: string;
  email: string;
  isActive: boolean;
  settings: {
    shopName: string;
    shopAddress: string;
    shopPhone: string;
    shopEmail: string;
    adminWhatsApp: string;
    logo: string;
    ownerName: string;
    ownerPhone: string;
    ownerEmail: string;
  };
}

export default function Settings() {
  const { user, currentBranchId } = useAuth();
  const { uiT } = useTranslate();
  if (!user)
    return (
      <div role="status" className="flex items-center gap-2 py-6 text-sm text-th-secondary">
        <Loader2 className="animate-spin" size={18} />
        {uiT('Loading settings…', 'सेटिंग्स लोड हो रही हैं…')}
      </div>
    );
  return <SettingsContent key={currentBranchId} />;
}

function SettingsContent() {
  const { user, setUser, logout, isStaff, setCurrentBranch, currentBranch } = useAuth();
  const { uiT } = useTranslate();
  const toast = useToast();
  const navigate = useNavigate();
  const [waStatus, setWaStatus] = useState<WhatsAppStatusPayload | null>(null);
  const [waError, setWaError] = useState('');
  const [waLoading, setWaLoading] = useState(true);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [staffForm, setStaffForm] = useState({ username: '', password: '', name: '', mobile: '' });
  const [staffBranch, setStaffBranch] = useState('');
  const [staffSaving, setStaffSaving] = useState(false);

  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [branchForm, setBranchForm] = useState({
    name: '',
    code: '',
    dbName: '',
    address: '',
    phone: '',
    email: '',
    logo: '',
    ownerName: '',
    ownerPhone: '',
    ownerEmail: '',
    ownerUsername: '',
    ownerPassword: '',
  });
  const branchLogoPreview = branchForm.logo;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [branchSaving, setBranchSaving] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const visibleSections = [
    { id: 'account', label: uiT('Account', 'खाता'), icon: <User size={17} /> },
    { id: 'branches', label: uiT('Branches', 'शाखाएँ'), icon: <Building2 size={17} /> },
    { id: 'staff', label: uiT('Staff', 'स्टाफ'), icon: <Shield size={17} /> },
    {
      id: 'portal',
      label: uiT('Customer portal', 'ग्राहक पोर्टल'),
      icon: <PanelsTopLeft size={17} />,
    },
    { id: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle size={17} /> },
    { id: 'frames', label: uiT('Frames', 'फ्रेम'), icon: <Glasses size={17} /> },
    { id: 'lenses', label: uiT('Lenses', 'लेंस'), icon: <Layers size={17} /> },
    { id: 'accessories', label: uiT('Accessories', 'एक्सेसरीज़'), icon: <Grid3X3 size={17} /> },
  ].filter((s) => !isStaff || s.id === 'account');
  const [params, setParams] = useSearchParams();
  const activeSection =
    visibleSections.find((s) => s.id === params.get('section'))?.id ?? 'account';

  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState<'loading' | 'ready' | 'failed'>('loading');
  const loadVersion = useRef(0);
  const needsUsers = !isStaff && ['branches', 'staff'].includes(activeSection);
  const loadDirectory = useCallback(async () => {
    const version = ++loadVersion.current;
    setDirectory('loading');
    try {
      const [branches, team] = await Promise.all([
        directoryRows<Branch>('/api/branches'),
        directoryRows<AppUser>('/api/auth/users'),
      ]);
      if (version !== loadVersion.current) return;
      setAllBranches(branches);
      setUsers(team);
      setDirectory('ready');
    } catch {
      if (version === loadVersion.current) setDirectory('failed');
    }
  }, []);
  useEffect(() => {
    if (!needsUsers) return;
    const timer = setTimeout(() => void loadDirectory(), 0);
    return () => clearTimeout(timer);
  }, [needsUsers, loadDirectory]);
  const loadWhatsAppStatus = useCallback(async () => {
    try {
      const res = await communicationsService.getStatus();
      if (res.success && res.data) {
        setWaError('');
        setWaStatus(res.data);
      } else {
        setWaStatus(null);
        setWaError(res.message || 'Unable to read WhatsApp status');
      }
    } catch (err) {
      setWaStatus(null);
      setWaError(err instanceof Error ? err.message : 'Unable to read WhatsApp status');
    } finally {
      setWaLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSection !== 'whatsapp' || isStaff || !currentBranch?._id) return;
    const timer = setTimeout(() => {
      setWaLoading(true);
      void loadWhatsAppStatus();
    }, 0);
    return () => clearTimeout(timer);
  }, [isStaff, activeSection, currentBranch?._id, loadWhatsAppStatus]);

  useEffect(() => {
    if (showAddStaff || showAddBranch || showLogoutConfirm) {
      document.body.style.overflow = 'hidden';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [showAddStaff, showAddBranch, showLogoutConfirm]);

  const logoRead = useRef<FileReader | null>(null);
  function readLogo(file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/'))
      return toast.error(uiT('Choose an image file', 'एक चित्र चुनें'));
    logoRead.current?.abort();
    const reader = new FileReader();
    logoRead.current = reader;
    reader.onload = () => setBranchForm((f) => ({ ...f, logo: String(reader.result) }));
    reader.onerror = () => toast.error(uiT('Could not read the logo', 'लोगो नहीं पढ़ सके'));
    reader.readAsDataURL(file);
  }
  useEffect(() => {
    if (!showAddStaff && !showAddBranch && !showLogoutConfirm) return;
    function close(event: KeyboardEvent) {
      if (event.key !== 'Escape' || staffSaving || branchSaving) return;
      setShowAddStaff(false);
      setShowAddBranch(false);
      setEditingBranch(null);
      setShowLogoutConfirm(false);
    }
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('keydown', close);
      logoRead.current?.abort();
    };
  }, [showAddStaff, showAddBranch, showLogoutConfirm, staffSaving, branchSaving]);
  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    readLogo(e.target.files?.[0]);
    e.target.value = '';
  }
  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    readLogo(e.dataTransfer.files?.[0]);
  }
  function handleLogout() {
    logout();
    toast.success('Logged out successfully');
    navigate('/login', { replace: true });
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffForm.username.trim() || !staffForm.password.trim()) {
      toast.error('Username and password required');
      return;
    }
    if (!staffBranch) {
      toast.error('Please select a branch for this staff member');
      return;
    }
    if (staffSaving) return;
    setStaffSaving(true);
    const res = await api.post('/api/auth/register', {
      ...staffForm,
      username: staffForm.username.trim(),
      role: 'staff',
      branchId: staffBranch,
    });
    setStaffSaving(false);
    if (res.success) {
      toast.success('Staff account created');
      setShowAddStaff(false);
      setStaffForm({ username: '', password: '', name: '', mobile: '' });
      setStaffBranch('');
      setQuery('');
      void loadDirectory();
    } else {
      toast.error(res.message || 'Failed to create staff');
    }
  }

  async function handleDeleteUser(id: string) {
    if (
      !confirm(
        uiT('Delete staff account', 'स्टाफ खाता हटाएँ') +
          ' @' +
          users.find((u) => u._id === id)?.username +
          '?'
      )
    )
      return;
    const res = await api.del(`/api/auth/users/${id}`);
    if (res.success) {
      toast.success('User deleted');
      setUsers((prev) => prev.filter((u) => u._id !== id));
    } else {
      toast.error(res.message || 'Failed to delete user');
    }
  }

  async function handleAddBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!branchForm.name.trim() || !branchForm.code.trim() || !branchForm.dbName.trim()) {
      toast.error('Name, code, and database name are required');
      return;
    }
    if (!branchForm.ownerUsername.trim() || !branchForm.ownerPassword.trim()) {
      toast.error('Owner username and password are required');
      return;
    }
    if (branchSaving) return;
    if (logoRead.current?.readyState === FileReader.LOADING)
      return toast.error(uiT('Wait for the logo to finish loading', 'लोगो लोड होने दें'));
    setBranchSaving(true);
    const res = await api.post('/api/branches', {
      ...branchForm,
      name: branchForm.name.trim(),
      ownerUsername: branchForm.ownerUsername.trim(),
    });
    setBranchSaving(false);
    if (res.success) {
      setQuery('');
      toast.success('Branch created');
      setShowAddBranch(false);
      setBranchForm({
        name: '',
        code: '',
        dbName: '',
        address: '',
        phone: '',
        email: '',
        logo: '',
        ownerName: '',
        ownerPhone: '',
        ownerEmail: '',
        ownerUsername: '',
        ownerPassword: '',
      });
      void loadDirectory();
    } else {
      toast.error(res.message || 'Failed to create branch');
    }
  }

  const initialOwnerUsername = editingBranch
    ? (branchOwner(users, editingBranch._id)?.username ?? '')
    : '';
  function handleEditBranch(branch: Branch) {
    setEditingBranch(branch);
    const ownerUser = branchOwner(users, branch._id);

    setBranchForm({
      name: branch.name,
      code: branch.code,
      dbName: branch.dbName,
      address: branch.address || '',
      phone: branch.phone || '',
      email: branch.email || '',
      logo: branch.settings?.logo || '',
      ownerName: branch.settings?.ownerName || ownerUser?.name || '',
      ownerPhone: branch.settings?.ownerPhone || '',
      ownerEmail: branch.settings?.ownerEmail || '',
      ownerUsername: ownerUser?.username ?? '',
      ownerPassword: '',
    });

    setShowAddBranch(true);
  }

  async function handleUpdateBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBranch || !branchForm.name.trim()) return;
    if (branchSaving) return;
    if (logoRead.current?.readyState === FileReader.LOADING)
      return toast.error(uiT('Wait for the logo to finish loading', 'लोगो लोड होने दें'));
    setBranchSaving(true);
    const res = await api.put<Branch>(`/api/branches/${editingBranch._id}`, {
      ...branchForm,
      name: branchForm.name.trim(),
      ownerName: branchForm.ownerName.trim(),
      expectedOwnerId: branchOwner(users, editingBranch._id)?._id,
      ownerUsername:
        branchForm.ownerUsername === initialOwnerUsername ? undefined : branchForm.ownerUsername,
      ownerPassword: branchForm.ownerPassword || undefined,
    });
    setBranchSaving(false);
    if (res.success) {
      const saved = res.data;
      if (user && saved) {
        setUser({
          ...user,
          name:
            branchOwner(users, saved._id)?._id === user._id
              ? branchForm.ownerName.trim()
              : user.name,
          username:
            branchOwner(users, saved._id)?._id === user._id
              ? branchForm.ownerUsername.trim() || user.username
              : user.username,
          branches: user.branches.map((branch) =>
            branch._id === saved._id
              ? { ...branch, name: saved.name, code: saved.code, settings: saved.settings }
              : branch
          ),
        });
      }
      toast.success('Branch updated');
      setShowAddBranch(false);
      setEditingBranch(null);
      setBranchForm({
        name: '',
        code: '',
        dbName: '',
        address: '',
        phone: '',
        email: '',
        logo: '',
        ownerName: '',
        ownerPhone: '',
        ownerEmail: '',
        ownerUsername: '',
        ownerPassword: '',
      });
      void loadDirectory();
    } else {
      toast.error(res.message || 'Failed to update branch');
    }
  }

  async function handleDeleteBranch(id: string) {
    if (
      !confirm(
        uiT('Deactivate branch', 'शाखा निष्क्रिय करें') +
          ' ' +
          allBranches.find((b) => b._id === id)?.name +
          '?'
      )
    )
      return;
    const res = await api.del(`/api/branches/${id}`);
    if (res.success) {
      if (user?.branches.some((b) => b._id === id)) {
        const remaining = user.branches.filter((b) => b._id !== id);
        if (!remaining.length) {
          handleLogout();
          return;
        }
        setUser({ ...user, branches: remaining });
        if (currentBranch?._id === id) setCurrentBranch(remaining[0]._id);
      }
      toast.success('Branch deactivated');
      void loadDirectory();
    } else {
      toast.error(res.message || 'Failed to deactivate branch');
    }
  }

  function handleSwitchBranch(branchId: string) {
    if (
      !user?.branches.some((b) => b._id === branchId && b.isActive) ||
      branchId === currentBranch?._id
    )
      return;
    setCurrentBranch(branchId);
    toast.success('Branch switched');
  }

  const matches = (...fields: (string | undefined)[]) =>
    fields.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const branchStaff = users.filter(
    (u) =>
      u.role === 'staff' &&
      u.branches.some((b) => b._id === currentBranch?._id) &&
      matches(u.name, u.mobile, u.username)
  );
  const branches = allBranches
    .filter((b) =>
      matches(
        b.name,
        b.code,
        b.settings?.ownerName,
        b.address,
        b.phone,
        branchOwner(users, b._id)?.username
      )
    )
    .sort((a, b) => Number(b._id === currentBranch?._id) - Number(a._id === currentBranch?._id));
  const directorySearch = (
    <div className="settings-search">
      <Search size={16} />
      <input
        type="search"
        value={query}
        aria-label={uiT('Search settings list', 'सूची खोजें')}
        placeholder={
          activeSection === 'staff'
            ? uiT('Name, phone or username', 'नाम, फोन या यूज़रनेम')
            : uiT('Branch, owner, code or phone', 'शाखा, मालिक, कोड या फोन')
        }
        onChange={(e) => setQuery(e.target.value)}
      />
      <button
        aria-label={uiT('Refresh list', 'सूची रीफ़्रेश करें')}
        onClick={() => void loadDirectory()}
      >
        <RefreshCw size={16} />
      </button>
    </div>
  );

  const waNumberStatus = waStatus?.health?.status?.toUpperCase();
  const waWebhookReady = Boolean(
    waStatus?.webhook?.appSecretSet && waStatus?.webhook?.verifyTokenSet
  );
  const waNumberConnected = waNumberStatus === 'CONNECTED';
  const waReady = Boolean(
    waStatus?.providerConfigured &&
    waWebhookReady &&
    waNumberConnected &&
    waStatus?.effectiveSendEnabled
  );
  const waProviderLabel =
    waStatus?.provider === 'meta'
      ? 'Meta Cloud API'
      : waStatus?.provider === 'mock'
        ? uiT('Mock / local', 'मॉक / लोकल')
        : uiT('Unknown', 'अज्ञात');
  const waStatusLabel = waLoading
    ? uiT('Checking...', 'जाँच रहे हैं...')
    : waError
      ? uiT('Status unavailable', 'स्थिति उपलब्ध नहीं')
      : waStatus?.provider === 'mock'
        ? uiT('Test mode', 'टेस्ट मोड')
        : waReady
          ? uiT('Connected', 'कनेक्टेड और काम कर रहा है')
          : !waStatus?.providerConfigured
            ? uiT('Not configured', 'कॉन्फ़िगर नहीं है')
            : !waNumberConnected
              ? uiT('Number not connected', 'नंबर कनेक्ट नहीं है')
              : !waStatus?.effectiveSendEnabled
                ? uiT('Configured, sending paused', 'कॉन्फ़िगर है, भेजना रुका है')
                : uiT('Needs attention', 'ध्यान देने की जरूरत है');

  return (
    <div className={'kmj-settings pb-6 text-th-text ' + (isStaff ? 'max-w-3xl mx-auto' : '')}>
      <SettingsHeader onSwitchBranch={handleSwitchBranch} />
      <div className={isStaff ? '' : 'settings-layout'}>
        {!isStaff && (
          <SectionNav
            sections={visibleSections}
            activeSection={activeSection}
            onSectionClick={(id) => {
              setQuery('');
              setParams({ section: id });
            }}
          />
        )}
        <div key={activeSection} className="min-w-0 space-y-4 motion-safe:animate-fade-in">
          {/* ──────────────── WHATSAPP ──────────────── */}
          {activeSection === 'portal' && !isStaff && <PortalOffer key={currentBranch?._id} />}
          {activeSection === 'whatsapp' && !isStaff && (
            <div className="space-y-4">
              <SectionCard
                icon={<MessageCircle size={16} />}
                title={uiT('WhatsApp Integration', 'WhatsApp इंटीग्रेशन')}
                subtitle={uiT(
                  'Live status of your Meta WhatsApp connection',
                  'आपके Meta WhatsApp कनेक्शन की लाइव स्थिति'
                )}
              >
                <div className="space-y-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{waStatusLabel}</strong>
                    <span className="text-th-secondary">
                      {waStatus?.health?.displayPhoneNumber || waProviderLabel}
                    </span>
                  </div>
                  {waError ? (
                    <p role="alert">{waError}</p>
                  ) : (
                    !waLoading && (
                      <dl className="settings-facts">
                        {[
                          [
                            uiT('Sender', 'प्रेषक'),
                            waStatus?.health?.verifiedName || waProviderLabel,
                          ],
                          [
                            uiT('Webhook setup', 'वेबहुक सेटअप'),
                            waWebhookReady
                              ? uiT('Configured', 'कॉन्फ़िगर है')
                              : uiT('Not configured', 'सेटअप बाकी'),
                          ],
                          [
                            uiT('Sending', 'भेजना'),
                            waStatus?.provider === 'mock'
                              ? uiT('Test only', 'केवल टेस्ट')
                              : waStatus?.effectiveSendEnabled
                                ? uiT('Enabled', 'सक्रिय')
                                : uiT('Paused', 'रुका हुआ'),
                          ],
                          [uiT('In queue', 'कतार में'), String(waStatus?.queue?.pending ?? '—')],
                        ].map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )
                  )}
                  <div className="flex gap-2 flex-wrap">
                    <button className="btn-primary" onClick={() => navigate('/communications')}>
                      {uiT('Open WhatsApp', 'WhatsApp खोलें')}
                      <ArrowRight size={16} />
                    </button>
                    <button
                      className="btn-secondary"
                      disabled={waLoading}
                      onClick={() => {
                        setWaLoading(true);
                        void loadWhatsAppStatus();
                      }}
                    >
                      <RefreshCw size={16} />
                      {uiT('Refresh', 'रीफ़्रेश')}
                    </button>
                  </div>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ──────────────── BRANCHES ──────────────── */}
          {needsUsers && directory !== 'ready' && (
            <div className="p-4 rounded-lg bg-th-surface text-sm" role="status">
              {directory === 'loading' ? (
                uiT('Loading…', 'लोड हो रहा है…')
              ) : (
                <button className="btn-secondary" onClick={() => void loadDirectory()}>
                  {uiT('Could not load records. Try again', 'रिकॉर्ड लोड नहीं हुए। फिर कोशिश करें')}
                </button>
              )}
            </div>
          )}
          {activeSection === 'branches' && !isStaff && directory === 'ready' && (
            <div>
              <SectionCard
                icon={<Globe size={16} />}
                title={uiT('Branches', 'शाखा प्रबंधन')}
                subtitle={uiT(
                  'Manage branch details and owner logins',
                  'अपने सभी व्यापार स्थान प्रबंधित करें'
                )}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-th-secondary">
                      {allBranches.length}{' '}
                      {allBranches.length === 1 ? uiT('branch', 'शाखा') : uiT('branches', 'शाखाएँ')}{' '}
                      {uiT('configured', 'कॉन्फ़िगर किए गए')}
                    </p>
                    <motion.button
                      onClick={() => {
                        setEditingBranch(null);
                        setBranchForm({
                          name: '',
                          code: '',
                          dbName: '',
                          address: '',
                          phone: '',
                          email: '',
                          logo: '',
                          ownerName: '',
                          ownerPhone: '',
                          ownerEmail: '',
                          ownerUsername: '',
                          ownerPassword: '',
                        });
                        setShowAddBranch(true);
                      }}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      className="btn-primary btn-sm"
                    >
                      <UserPlus size={14} />
                      {uiT('Add Branch', 'शाखा जोड़ें')}
                    </motion.button>
                  </div>

                  {directorySearch}
                  {!branches.length && (
                    <p className="text-th-secondary text-sm">
                      {uiT('No matching branches', 'कोई शाखा नहीं मिली')}
                    </p>
                  )}
                  <div className="settings-records">
                    {branches.map((b) => {
                      const owner = branchOwner(users, b._id);
                      const current = b._id === currentBranch?._id;
                      const accessible = user?.branches.some((item) => item._id === b._id);
                      return (
                        <article key={b._id}>
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center flex-wrap gap-2">
                              <strong>{b.name}</strong>
                              <span className="text-xs text-th-secondary">{b.code}</span>
                              {(current || !b.isActive) && (
                                <span className="settings-badge">
                                  {current
                                    ? uiT('Current', 'वर्तमान')
                                    : uiT('Inactive', 'निष्क्रिय')}
                                </span>
                              )}
                            </div>
                            <p className="text-th-secondary">
                              {b.settings?.ownerName?.trim()
                                ? uiT('Owner', 'मालिक') + ' · ' + b.settings.ownerName
                                : uiT('Owner name not set', 'मालिक का नाम दर्ज नहीं है')}
                            </p>
                            {owner && <p className="text-sm font-medium">@{owner.username}</p>}
                            {(b.phone || b.address) && (
                              <p className="text-th-secondary text-[13px]">
                                {[b.phone, b.address].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>
                          <div className="settings-actions">
                            {b.isActive && accessible && !current && (
                              <button onClick={() => handleSwitchBranch(b._id)}>
                                <ArrowRight size={15} />
                                {uiT('Switch', 'बदलें')}
                              </button>
                            )}
                            <button title="Edit branch" onClick={() => handleEditBranch(b)}>
                              <Pencil size={15} />
                              {uiT('Edit', 'संपादित करें')}
                            </button>
                            {b.isActive && (
                              <button
                                title="Deactivate branch"
                                aria-label={
                                  uiT('Deactivate branch', 'शाखा निष्क्रिय करें') + ' ' + b.name
                                }
                                onClick={() => handleDeleteBranch(b._id)}
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                          {owner && b.isActive && (
                            <div className="w-full border-t border-th-border">
                              <PasswordEditor
                                key={owner._id}
                                target={{
                                  branchId: b._id,
                                  ownerId: owner._id,
                                  username: owner.username,
                                  branchName: b.name,
                                }}
                              />
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ──────────────── STAFF & SECURITY ──────────────── */}
          {activeSection === 'staff' && !isStaff && directory === 'ready' && (
            <div>
              <SectionCard
                icon={<Shield size={16} />}
                title={uiT('Staff & Security', 'स्टाफ और सुरक्षा')}
                subtitle={uiT(
                  'Manage access for the selected branch',
                  'टीम के सदस्यों और पहुँच नियंत्रण का प्रबंधन करें'
                )}
              >
                <div className="space-y-5">
                  <div className="flex items-center gap-3 text-sm">
                    <Crown className="text-th-secondary" size={18} />
                    <strong>
                      {currentBranch?.settings?.ownerName ||
                        uiT('Owner name not set', 'मालिक का नाम दर्ज नहीं है')}
                    </strong>
                    <span className="settings-badge">{uiT('Owner', 'मालिक')}</span>
                  </div>
                  {directorySearch}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-sm font-medium text-th-text">
                        {uiT('Team members', 'टीम सदस्य')}
                      </p>
                      <motion.button
                        onClick={() => {
                          setStaffBranch(currentBranch?._id ?? '');
                          setStaffForm({ username: '', password: '', name: '', mobile: '' });
                          setShowAddStaff(true);
                        }}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        className="btn-primary btn-sm"
                      >
                        <UserPlus size={14} />
                        {uiT('Add Staff', 'स्टाफ जोड़ें')}
                      </motion.button>
                    </div>
                    {query && !branchStaff.length ? (
                      <p className="text-sm text-th-secondary">
                        {uiT('No matching staff', 'कोई स्टाफ नहीं मिला')}
                      </p>
                    ) : branchStaff.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 bg-th-elevated rounded-lg border border-dashed border-th-border">
                        <User size={28} className="text-th-muted mb-2" />
                        <p className="text-sm text-th-secondary">
                          {uiT('No staff for this branch', 'इस शाखा के लिए कोई स्टाफ नहीं')}
                        </p>
                        <p className="text-xs text-th-secondary mt-0.5">
                          {uiT(
                            'Add team members to manage this location',
                            'इस स्थान के प्रबंधन के लिए टीम सदस्य जोड़ें'
                          )}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {branchStaff.map((u) => (
                          <motion.div
                            key={u._id}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="flex items-center justify-between gap-3 p-3 bg-th-surface/30 rounded-lg border border-th-border transition-all"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-md bg-th-elevated flex items-center justify-center text-th-text text-xs font-bold shrink-0">
                                {(u.name || u.username || 'S').charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-th-text truncate">
                                  {u.name || u.username}
                                </p>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs text-th-secondary break-all">
                                    @{u.username}
                                  </span>
                                  {u.mobile && (
                                    <span className="text-xs text-th-secondary">· {u.mobile}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <button
                              onClick={() => handleDeleteUser(u._id)}
                              className="p-3 rounded-lg text-th-secondary hover:text-[#e74c3c] hover:bg-th-elevated hover:bg-[#e74c3c]/10 transition-all"
                              title="Delete user"
                            >
                              <Trash2 size={14} />
                            </button>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </SectionCard>
            </div>
          )}

          {!isStaff &&
            (activeSection === 'frames' ||
              activeSection === 'lenses' ||
              activeSection === 'accessories') && (
              <SectionCard
                icon={visibleSections.find((s) => s.id === activeSection)?.icon}
                title={uiT('Order suggestions', 'ऑर्डर के सुझाव')}
                subtitle={uiT(
                  'New Visit saves a suggestion when you leave a field. Edits here apply to future visits at this branch.',
                  'नई विज़िट में लिखे गए विकल्प यहाँ सहेजे जाते हैं। बदलाव इस शाखा के आगे के सुझावों पर लागू होंगे।'
                )}
              >
                <StringListEditor key={currentBranch?._id} section={activeSection} />
              </SectionCard>
            )}

          {activeSection === 'account' && (
            <AccountPanel onSignOut={() => setShowLogoutConfirm(true)} />
          )}
        </div>
      </div>

      {/* ──────────────── ADD STAFF DRAWER ──────────────── */}
      {createPortal(
        <AnimatePresence>
          {showAddStaff && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
                onClick={() => !staffSaving && setShowAddStaff(false)}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                role="dialog"
                aria-label={uiT('Add staff', 'स्टाफ जोड़ें')}
                aria-modal="true"
                className="settings-dialog fixed bottom-0 left-0 right-0 z-50 bg-th-surface pb-[env(safe-area-inset-bottom)] rounded-t-lg border border-th-border max-h-[90dvh] flex flex-col sm:max-w-lg sm:mx-auto sm:bottom-4 sm:rounded-lg"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-center pt-3 pb-1 shrink-0">
                  <div className="w-10 h-1 rounded-full bg-th-border" />
                </div>
                <div className="flex items-center justify-between px-6 py-4 border-b border-th-border shrink-0">
                  <div>
                    <h3 className="text-lg font-bold text-th-text">
                      {uiT('Add Staff Account', 'स्टाफ खाता जोड़ें')}
                    </h3>
                    <p className="text-xs text-th-secondary mt-0.5">
                      {uiT('Create a new team member account', 'नया टीम सदस्य खाता बनाएं')}
                    </p>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => !staffSaving && setShowAddStaff(false)}
                    aria-label={uiT('Close', 'बंद करें')}
                    className="p-2 hover:bg-th-hover rounded-lg text-th-secondary"
                  >
                    <X size={18} />
                  </motion.button>
                </div>
                <div className="overflow-y-auto px-6 py-4">
                  <form onSubmit={handleAddStaff} className="space-y-4">
                    <Input
                      label={uiT('Full Name', 'पूरा नाम')}
                      icon={<User size={15} />}
                      value={staffForm.name}
                      onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                      placeholder={uiT('Staff full name', 'स्टाफ का पूरा नाम')}
                    />
                    <Input
                      label={uiT('Username *', 'उपयोगकर्ता नाम *')}
                      icon={<AtSign size={15} />}
                      value={staffForm.username}
                      onChange={(e) => setStaffForm({ ...staffForm, username: e.target.value })}
                      placeholder={uiT('Login username', 'लॉगिन उपयोगकर्ता नाम')}
                      required
                    />
                    <Input
                      label={uiT('Password *', 'पासवर्ड *')}
                      icon={<Key size={15} />}
                      type="password"
                      autoComplete="new-password"
                      value={staffForm.password}
                      onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                      placeholder={uiT('Secure password', 'सुरक्षित पासवर्ड')}
                      required
                    />
                    <Input
                      label={uiT('Mobile', 'मोबाइल')}
                      icon={<Smartphone size={15} />}
                      value={staffForm.mobile}
                      onChange={(e) => setStaffForm({ ...staffForm, mobile: e.target.value })}
                      placeholder={uiT('Phone number', 'फ़ोन नंबर')}
                    />
                    <Select
                      label={uiT('Branch *', 'शाखा *')}
                      icon={<Building2 size={15} />}
                      value={staffBranch}
                      onChange={(e) => setStaffBranch(e.target.value)}
                      required
                    >
                      <option value="">{uiT('Select a branch', 'शाखा चुनें')}</option>
                      {allBranches
                        .filter((b) => b.isActive)
                        .map((b) => (
                          <option key={b._id} value={b._id}>
                            {b.name}
                          </option>
                        ))}
                    </Select>
                    <div className="flex justify-end gap-3 pt-4 border-t border-th-border">
                      <button
                        type="button"
                        onClick={() => !staffSaving && setShowAddStaff(false)}
                        className="btn-secondary"
                      >
                        {uiT('Cancel', 'रद्द करें')}
                      </button>
                      <motion.button
                        type="submit"
                        disabled={staffSaving}
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        className="btn-primary"
                      >
                        {staffSaving ? (
                          <span className="flex items-center gap-2">
                            <Loader2 size={15} className="animate-spin" />
                            {uiT('Creating...', 'बना रहे हैं...')}
                          </span>
                        ) : (
                          uiT('Create Staff', 'स्टाफ बनाएं')
                        )}
                      </motion.button>
                    </div>
                  </form>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* ──────────────── ADD / EDIT BRANCH DRAWER ──────────────── */}
      {createPortal(
        <AnimatePresence>
          {showAddBranch && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
                onClick={() => {
                  if (branchSaving) return;
                  setShowAddBranch(false);
                  setEditingBranch(null);
                }}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                role="dialog"
                aria-label={
                  editingBranch
                    ? uiT('Edit branch', 'शाखा संपादित करें')
                    : uiT('Add branch', 'शाखा जोड़ें')
                }
                aria-modal="true"
                className="settings-dialog fixed bottom-0 left-0 right-0 z-50 bg-th-surface pb-[env(safe-area-inset-bottom)] rounded-t-lg border border-th-border max-h-[90dvh] flex flex-col sm:max-w-lg sm:mx-auto sm:bottom-4 sm:rounded-lg"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-center pt-3 pb-1 shrink-0">
                  <div className="w-10 h-1 rounded-full bg-th-border" />
                </div>
                <div className="flex items-center justify-between px-6 py-4 border-b border-th-border shrink-0">
                  <div>
                    <h3 className="text-lg font-bold text-th-text">
                      {editingBranch
                        ? uiT('Edit Branch', 'शाखा संपादित करें')
                        : uiT('Add New Branch', 'नई शाखा जोड़ें')}
                    </h3>
                    <p className="text-xs text-th-secondary mt-0.5">
                      {editingBranch
                        ? uiT('Update branch information', 'शाखा जानकारी अपडेट करें')
                        : uiT('Create a new business location', 'नया व्यापार स्थान बनाएं')}
                    </p>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => {
                      if (branchSaving) return;
                      setShowAddBranch(false);
                      setEditingBranch(null);
                    }}
                    aria-label={uiT('Close', 'बंद करें')}
                    className="p-2 hover:bg-th-hover rounded-lg text-th-secondary"
                  >
                    <X size={18} />
                  </motion.button>
                </div>
                <div className="overflow-y-auto px-6 py-4">
                  <form
                    onSubmit={editingBranch ? handleUpdateBranch : handleAddBranch}
                    className="branch-form"
                  >
                    <Input
                      label={uiT('Branch Name *', 'शाखा का नाम *')}
                      icon={<Building2 size={15} />}
                      value={branchForm.name}
                      onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                      placeholder="e.g. Govindpuri"
                      required
                    />
                    <div className="flex items-center gap-4">
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        onDrop={handleDrop}
                        onDragOver={(e) => e.preventDefault()}
                        className={`relative w-20 h-20 shrink-0 border-2 border-dashed rounded-lg flex flex-col items-center justify-center cursor-pointer overflow-hidden transition-colors ${
                          branchLogoPreview
                            ? 'border-th-border bg-th-elevated'
                            : 'border-th-border bg-th-elevated hover:border-[#1ed760]'
                        }`}
                      >
                        {branchLogoPreview ? (
                          <img
                            src={branchLogoPreview}
                            alt="Logo"
                            className="w-full h-full object-contain p-1"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-th-muted">
                            <Upload size={16} />
                            <span className="text-[11px] font-medium">{uiT('Logo', 'लोगो')}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-th-text">
                          {uiT('Branch Logo', 'शाखा लोगो')}
                        </p>
                        <p className="text-xs text-th-secondary mt-0.5">
                          {uiT(
                            'Appears on dashboard and bills',
                            'डैशबोर्ड और बिल पर दिखाई देता है'
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-2 text-xs font-medium text-[#1ed760] hover:underline"
                        >
                          {branchLogoPreview
                            ? uiT('Change Logo', 'लोगो बदलें')
                            : uiT('Upload Logo', 'लोगो अपलोड करें')}
                        </button>
                        {branchLogoPreview && (
                          <button
                            type="button"
                            className="ml-3 text-xs font-medium text-red-500"
                            onClick={() => {
                              logoRead.current?.abort();
                              setBranchForm((f) => ({ ...f, logo: '' }));
                            }}
                          >
                            {uiT('Remove', 'हटाएँ')}
                          </button>
                        )}
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleLogoUpload}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Input
                        label={uiT('Branch Code *', 'शाखा कोड *')}
                        icon={<AtSign size={15} />}
                        value={branchForm.code}
                        onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })}
                        placeholder="e.g. GVP"
                        required
                        disabled={!!editingBranch}
                        helperText={uiT('Short identification code', 'छोटा पहचान कोड')}
                      />
                      <Input
                        label={uiT('Database Name *', 'डेटाबेस नाम *')}
                        icon={<Globe size={15} />}
                        value={branchForm.dbName}
                        onChange={(e) => setBranchForm({ ...branchForm, dbName: e.target.value })}
                        placeholder="e.g. kmj_govindpuri"
                        required
                        disabled={!!editingBranch}
                        helperText={uiT('Unique branch database name', 'शाखा का डेटाबेस नाम')}
                      />
                    </div>
                    <Textarea
                      label={uiT('Address', 'पता')}
                      icon={<MapPin size={15} />}
                      rows={2}
                      value={branchForm.address}
                      onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                      placeholder={uiT('Branch address', 'शाखा का पता')}
                      className="pl-10"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Input
                        label={uiT('Phone', 'फ़ोन')}
                        icon={<Phone size={15} />}
                        value={branchForm.phone}
                        onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                        placeholder={uiT('Contact number', 'संपर्क नंबर')}
                      />
                      <Input
                        label={uiT('Email', 'ईमेल')}
                        icon={<Mail size={15} />}
                        type="email"
                        value={branchForm.email}
                        onChange={(e) => setBranchForm({ ...branchForm, email: e.target.value })}
                        placeholder="branch@example.com"
                      />
                    </div>

                    <div className="pt-2 border-t border-th-border">
                      <p className="text-xs font-semibold text-th-secondary uppercase tracking-wider mb-3">
                        {uiT('Owner Details', 'मालिक विवरण')}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Input
                          label={uiT('Owner Name', 'मालिक का नाम')}
                          icon={<User size={15} />}
                          value={branchForm.ownerName}
                          onChange={(e) =>
                            setBranchForm({ ...branchForm, ownerName: e.target.value })
                          }
                          placeholder="e.g. Prakash Rathore"
                        />
                        <Input
                          label={uiT('Owner Phone', 'मालिक का फ़ोन')}
                          icon={<Phone size={15} />}
                          value={branchForm.ownerPhone}
                          onChange={(e) =>
                            setBranchForm({ ...branchForm, ownerPhone: e.target.value })
                          }
                          placeholder="Owner contact number"
                        />
                        <Input
                          label={uiT('Owner Email', 'मालिक का ईमेल')}
                          icon={<Mail size={15} />}
                          type="email"
                          value={branchForm.ownerEmail}
                          onChange={(e) =>
                            setBranchForm({ ...branchForm, ownerEmail: e.target.value })
                          }
                          placeholder="owner@example.com"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
                        {editingBranch && !initialOwnerUsername && (
                          <p className="col-span-full text-sm text-th-secondary">
                            {uiT(
                              'Assign one primary owner to edit login details.',
                              'लॉगिन बदलने के लिए एक मुख्य मालिक चुनें।'
                            )}
                          </p>
                        )}
                        <Input
                          label={
                            editingBranch
                              ? uiT('Owner Username', 'मालिक यूज़रनेम')
                              : uiT('Owner Username *', 'मालिक यूज़रनेम *')
                          }
                          icon={<User size={15} />}
                          autoComplete="off"
                          required
                          disabled={!!editingBranch && !initialOwnerUsername}
                          value={branchForm.ownerUsername}
                          onChange={(e) =>
                            setBranchForm({ ...branchForm, ownerUsername: e.target.value })
                          }
                          placeholder="Login username"
                        />
                        <Input
                          label={
                            editingBranch
                              ? uiT('Owner Password', 'मालिक पासवर्ड')
                              : uiT('Owner Password *', 'मालिक पासवर्ड *')
                          }
                          icon={<User size={15} />}
                          type="password"
                          autoComplete="new-password"
                          required={!editingBranch}
                          minLength={editingBranch ? 6 : 4}
                          disabled={!!editingBranch && !initialOwnerUsername}
                          value={branchForm.ownerPassword}
                          onChange={(e) =>
                            setBranchForm({ ...branchForm, ownerPassword: e.target.value })
                          }
                          placeholder={
                            editingBranch ? 'Leave blank to keep password' : 'Min 4 characters'
                          }
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-th-border">
                      <button
                        type="button"
                        onClick={() => {
                          if (branchSaving) return;
                          setShowAddBranch(false);
                          setEditingBranch(null);
                        }}
                        className="btn-secondary"
                      >
                        {uiT('Cancel', 'रद्द करें')}
                      </button>
                      <motion.button
                        type="submit"
                        disabled={branchSaving}
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.98 }}
                        className="btn-primary"
                      >
                        {branchSaving ? (
                          <span className="flex items-center gap-2">
                            <Loader2 size={15} className="animate-spin" />
                            {uiT('Saving...', 'सहेज रहे हैं...')}
                          </span>
                        ) : editingBranch ? (
                          uiT('Update Branch', 'शाखा अपडेट करें')
                        ) : (
                          uiT('Create Branch', 'शाखा बनाएं')
                        )}
                      </motion.button>
                    </div>
                  </form>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* ──────────────── LOGOUT CONFIRM DRAWER ──────────────── */}
      {createPortal(
        <AnimatePresence>
          {showLogoutConfirm && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
                onClick={() => setShowLogoutConfirm(false)}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                role="dialog"
                aria-label={uiT('Sign out', 'साइन आउट')}
                aria-modal="true"
                className="settings-dialog fixed bottom-0 left-0 right-0 z-50 bg-th-surface pb-[env(safe-area-inset-bottom)] rounded-t-lg border border-th-border sm:max-w-sm sm:mx-auto sm:bottom-4 sm:rounded-lg"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-center pt-3 pb-1">
                  <div className="w-10 h-1 rounded-full bg-th-border" />
                </div>
                <div className="p-6 text-center">
                  <div className="w-12 h-12 rounded-lg bg-[#e74c3c]/20 flex items-center justify-center mx-auto mb-4">
                    <LogOut size={24} className="text-[#e74c3c]" />
                  </div>
                  <h3 className="text-lg font-bold text-th-text mb-2">
                    {uiT('Sign Out', 'साइन आउट')}
                  </h3>
                  <p className="text-sm text-th-secondary mb-6">
                    {uiT(
                      'Are you sure you want to end your session?',
                      'क्या आप अपना सत्र समाप्त करना चाहते हैं?'
                    )}
                  </p>
                  <div className="flex gap-3 justify-center">
                    <button onClick={() => setShowLogoutConfirm(false)} className="btn-secondary">
                      {uiT('Cancel', 'रद्द करें')}
                    </button>
                    <motion.button
                      onClick={handleLogout}
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      className="btn-danger"
                    >
                      <LogOut size={15} />
                      {uiT('Sign Out', 'साइन आउट')}
                    </motion.button>
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}
