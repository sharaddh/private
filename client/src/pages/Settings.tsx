import { PortalOffer } from '../components/PortalAdmin';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';

import { useTranslate } from '../context/TranslateContext';
import { useToast } from '../context/ToastContext';
import {
  Save,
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
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Glasses,
  Eye,
  PanelsTopLeft,
  Crown,
  Layers,
  Grid3X3,
} from 'lucide-react';
import type { User as AppUser } from '../types';
import SettingsHeader from './settings/SettingsHeader';
import SectionNav from './settings/SectionNav';

import SectionCard from './settings/SectionCard';
import { Input, Textarea, Select } from './settings/FormField';
import AccountPanel from './settings/AccountPanel';
import StringListEditor from './settings/StringListEditor';
import { DEFAULT_FORM_CATALOG, readFormCatalog, type FormCatalog } from '../hooks/useFormCatalog';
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
    frameColors?: string[];
    lensFeatures?: string[];
    lensIndexes?: string[];
    lensCoatings?: string[];
    accessoryNames?: string[];
  };
}

function sanitizeOptions(values: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

export default function Settings() {
  const { user } = useAuth();
  const { uiT } = useTranslate();
  if (!user)
    return (
      <div role="status" className="flex items-center gap-2 py-6 text-sm text-th-secondary">
        <Loader2 className="animate-spin" size={18} />
        {uiT('Loading settings…', 'सेटिंग्स लोड हो रही हैं…')}
      </div>
    );
  return <SettingsContent />;
}

function SettingsContent() {
  const { user, setUser, logout, isStaff, setCurrentBranch, currentBranch } = useAuth();
  const { uiT } = useTranslate();
  const toast = useToast();
  const navigate = useNavigate();
  const [waStatus, setWaStatus] = useState<WhatsAppStatusPayload | null>(null);
  const [waError, setWaError] = useState('');
  const [waLoading, setWaLoading] = useState(true);
  const [users, setUsers] = useState<(AppUser & { id?: string })[]>([]);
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
  const [branchLogoPreview, setBranchLogoPreview] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [branchSaving, setBranchSaving] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const [catalogForm, setCatalogForm] = useState<FormCatalog>(DEFAULT_FORM_CATALOG);
  const [catalogSaving, setCatalogSaving] = useState(false);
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

  const getCurrentBranchStaff = useCallback(() => {
    return users.filter(
      (u: any) =>
        u.role === 'staff' &&
        (u.branches || []).some((b: any) => (b._id || b)?.toString() === currentBranch?._id)
    );
  }, [users, currentBranch]);

  const needsUsers = !isStaff && ['branches', 'staff'].includes(activeSection);
  useEffect(() => {
    if (needsUsers) {
      api.get<(AppUser & { id?: string })[]>('/api/auth/users').then((d) => {
        if (d.success) setUsers(d.data || []);
      });
    }
  }, [needsUsers]);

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
    if (activeSection === 'whatsapp' && !isStaff && currentBranch?._id) void loadWhatsAppStatus();
  }, [isStaff, activeSection, currentBranch?._id, loadWhatsAppStatus]);

  const needsBranches =
    !isStaff && ['branches', 'staff', 'frames', 'lenses', 'accessories'].includes(activeSection);
  const reportError = toast.error;
  const loadBranches = useCallback(async () => {
    try {
      const d = await api.get<Branch[]>('/api/branches');
      if (!d.success) throw new Error(d.message);
      const list = d.data || [];
      setAllBranches(list);
      const branch = list.find((item) => item._id === currentBranch?._id);
      if (branch) setCatalogForm(readFormCatalog(branch.settings));
    } catch {
      reportError(uiT('Could not load branches', 'शाखाएँ लोड नहीं हुईं'));
    }
  }, [currentBranch?._id, reportError, uiT]);

  useEffect(() => {
    if (needsBranches && !allBranches.length) void loadBranches();
  }, [needsBranches, loadBranches, allBranches.length]);

  async function handleSaveCatalog() {
    if (!currentBranch?._id) {
      toast.error('Select a branch first');
      return;
    }
    const settings = {
      frameColors: sanitizeOptions(catalogForm.frameColors),
      lensFeatures: sanitizeOptions(catalogForm.lensFeatures),
      lensIndexes: sanitizeOptions(catalogForm.lensIndexes),
      lensCoatings: sanitizeOptions(catalogForm.lensCoatings),
      accessoryNames: sanitizeOptions(catalogForm.accessoryNames),
    };
    setCatalogSaving(true);
    const res = await api.put(`/api/branches/${currentBranch._id}`, { settings });
    setCatalogSaving(false);
    if (res.success) {
      setCatalogForm(settings);
      toast.success('Form options saved');
      loadBranches();
    } else {
      toast.error(res.message || 'Failed to save form options');
    }
  }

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

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      setBranchLogoPreview(dataUrl);
      setBranchForm((f) => ({ ...f, logo: dataUrl }));
    };
    reader.readAsDataURL(file);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      setBranchLogoPreview(dataUrl);
      setBranchForm((f) => ({ ...f, logo: dataUrl }));
    };
    reader.readAsDataURL(file);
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
    setStaffSaving(true);
    const res = await api.post('/api/auth/register', {
      ...staffForm,
      role: 'staff',
      branchId: staffBranch,
    });
    setStaffSaving(false);
    if (res.success) {
      toast.success('Staff account created');
      setShowAddStaff(false);
      setStaffForm({ username: '', password: '', name: '', mobile: '' });
      setStaffBranch('');
      const list = await api.get<(AppUser & { id?: string })[]>('/api/auth/users');
      if (list.success) setUsers(list.data || []);
    } else {
      toast.error(res.message || 'Failed to create staff');
    }
  }

  async function handleDeleteUser(id: string) {
    if (!confirm('Delete this user?')) return;
    const res = await api.del(`/api/auth/users/${id}`);
    if (res.success) {
      toast.success('User deleted');
      setUsers((prev) => prev.filter((u) => u.id !== id));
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
    setBranchSaving(true);
    const res = await api.post('/api/branches', branchForm);
    setBranchSaving(false);
    if (res.success) {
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
      loadBranches();
    } else {
      toast.error(res.message || 'Failed to create branch');
    }
  }

  const initialOwnerUsername = useRef('');
  function handleEditBranch(branch: Branch) {
    setEditingBranch(branch);
    const ownerUser = users.find(
      (u) =>
        u.role === 'owner' &&
        (u.primaryBranchId ?? (u.branches?.length === 1 ? u.branches[0]._id : undefined)) ===
          branch._id
    );
    initialOwnerUsername.current = ownerUser?.username ?? '';
    setBranchForm({
      name: branch.name,
      code: branch.code,
      dbName: branch.dbName,
      address: branch.address || '',
      phone: branch.phone || '',
      email: branch.email || '',
      logo: branch.settings?.logo || '',
      ownerName: branch.settings?.ownerName || '',
      ownerPhone: branch.settings?.ownerPhone || '',
      ownerEmail: branch.settings?.ownerEmail || '',
      ownerUsername: initialOwnerUsername.current,
      ownerPassword: '',
    });
    setBranchLogoPreview(branch.settings?.logo || '');
    setShowAddBranch(true);
  }

  async function handleUpdateBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBranch || !branchForm.name.trim()) return;
    setBranchSaving(true);
    const res = await api.put<Branch>(`/api/branches/${editingBranch._id}`, {
      ...branchForm,
      ownerName: branchForm.ownerName.trim(),
      ownerUsername:
        branchForm.ownerUsername === initialOwnerUsername.current
          ? undefined
          : branchForm.ownerUsername,
      ownerPassword: branchForm.ownerPassword || undefined,
    });
    setBranchSaving(false);
    if (res.success) {
      const saved = res.data;
      if (user && saved) {
        setUser({
          ...user,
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
      loadBranches();
      api.get<(AppUser & { id?: string })[]>('/api/auth/users').then((d) => {
        if (d.success) setUsers(d.data || []);
      });
    } else {
      toast.error(res.message || 'Failed to update branch');
    }
  }

  async function handleDeleteBranch(id: string) {
    if (!confirm('Deactivate this branch?')) return;
    const res = await api.del(`/api/branches/${id}`);
    if (res.success) {
      toast.success('Branch deactivated');
      loadBranches();
    } else {
      toast.error(res.message || 'Failed to deactivate branch');
    }
  }

  async function handleSwitchBranch(branchId: string) {
    setCurrentBranch(branchId);
    toast.success('Branch switched');
    window.location.reload();
  }

  const branchStaff = useMemo(() => getCurrentBranchStaff(), [getCurrentBranchStaff]);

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
      : waReady
        ? uiT('Connected and working', 'कनेक्टेड और काम कर रहा है')
        : !waStatus?.providerConfigured
          ? uiT('Not configured', 'कॉन्फ़िगर नहीं है')
          : !waNumberConnected
            ? uiT('Number not connected', 'नंबर कनेक्ट नहीं है')
            : !waStatus?.effectiveSendEnabled
              ? uiT('Configured, sending paused', 'कॉन्फ़िगर है, भेजना रुका है')
              : uiT('Needs attention', 'ध्यान देने की जरूरत है');

  return (
    <div className={isStaff ? 'max-w-3xl mx-auto pb-6' : 'max-w-5xl mx-auto pb-6'}>
      <SettingsHeader
        title={visibleSections.find((s) => s.id === activeSection)!.label}
        onSwitchBranch={handleSwitchBranch}
      />
      <div
        className={
          isStaff ? '' : 'grid lg:grid-cols-[220px_minmax(0,1fr)] items-start gap-4 lg:gap-6'
        }
      >
        {!isStaff && (
          <SectionNav
            sections={visibleSections}
            activeSection={activeSection}
            onSectionClick={(id) => setParams({ section: id })}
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
                <div className="space-y-5">
                  <div
                    className={`rounded-lg border p-5 ${
                      waLoading
                        ? 'bg-th-elevated border-th-border'
                        : waReady
                          ? 'bg-[#1ed760]/5 border-[#1ed760]/20'
                          : 'bg-[#e74c3c]/5 border-[#e74c3c]/20'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            waLoading
                              ? 'bg-th-muted'
                              : waReady
                                ? 'bg-[#1ed760] animate-pulse'
                                : 'bg-[#e74c3c]'
                          }`}
                        />
                        <span className="text-sm font-medium text-th-text">{waStatusLabel}</span>
                      </div>
                      {waStatus?.health?.displayPhoneNumber && (
                        <span className="text-xs font-medium text-th-secondary">
                          {waStatus.health.displayPhoneNumber}
                        </span>
                      )}
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="flex items-center gap-2 text-sm">
                        {waStatus?.providerConfigured ? (
                          <CheckCircle2 size={16} className="text-[#1ed760]" />
                        ) : (
                          <AlertCircle size={16} className="text-[#e74c3c]" />
                        )}
                        <span className="text-th-secondary">
                          {uiT('Provider', 'प्रोवाइडर')}:{' '}
                          <span className="text-th-text">{waProviderLabel}</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        {waNumberConnected ? (
                          <CheckCircle2 size={16} className="text-[#1ed760]" />
                        ) : (
                          <AlertCircle size={16} className="text-[#e74c3c]" />
                        )}
                        <span className="text-th-secondary">
                          {uiT('Number', 'नंबर')}:{' '}
                          <span className="text-th-text">
                            {waNumberStatus || uiT('Unknown', 'अज्ञात')}
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        {waWebhookReady ? (
                          <CheckCircle2 size={16} className="text-[#1ed760]" />
                        ) : (
                          <AlertCircle size={16} className="text-[#e74c3c]" />
                        )}
                        <span className="text-th-secondary">
                          {uiT('Webhook', 'वेबहुक')}:{' '}
                          <span className="text-th-text">
                            {waError
                              ? uiT('Unknown', 'अज्ञात')
                              : waWebhookReady
                                ? uiT('Verified', 'सत्यापित')
                                : uiT('Not ready', 'तैयार नहीं')}
                          </span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        {waStatus?.effectiveSendEnabled ? (
                          <CheckCircle2 size={16} className="text-[#1ed760]" />
                        ) : (
                          <AlertCircle size={16} className="text-[#e74c3c]" />
                        )}
                        <span className="text-th-secondary">
                          {uiT('Sending', 'भेजना')}:{' '}
                          <span className="text-th-text">
                            {waError
                              ? uiT('Unknown', 'अज्ञात')
                              : waStatus?.effectiveSendEnabled
                                ? uiT('Enabled', 'सक्रिय')
                                : uiT('Paused', 'रुका हुआ')}
                          </span>
                        </span>
                      </div>
                    </div>

                    {!waLoading && waError && (
                      <p className="mt-4 text-xs text-[#e74c3c]">
                        {uiT('Could not load status', 'स्थिति लोड नहीं हो सकी')}: {waError}
                      </p>
                    )}

                    {!waLoading &&
                      !waError &&
                      !waReady &&
                      waStatus?.queue?.lastError?.lastError && (
                        <p className="mt-4 text-xs text-[#e74c3c]">
                          {waStatus.queue.lastError.lastError}
                        </p>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button className="btn btn-primary" onClick={() => navigate('/communications')}>
                      {uiT('Open Communications', 'Communications खोलें')}
                      <ArrowRight size={16} />
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        setWaLoading(true);
                        void loadWhatsAppStatus();
                      }}
                      disabled={waLoading}
                    >
                      <Loader2 size={16} className={waLoading ? 'animate-spin' : ''} />
                      {uiT('Refresh status', 'स्थिति रीफ़्रेश करें')}
                    </button>
                  </div>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ──────────────── BRANCHES ──────────────── */}
          {activeSection === 'branches' && !isStaff && (
            <div>
              <SectionCard
                icon={<Globe size={16} />}
                title={uiT('Branch Management', 'शाखा प्रबंधन')}
                subtitle={uiT(
                  'Manage all your business locations',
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

                  {allBranches.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 px-4 bg-th-elevated rounded-lg border border-dashed border-th-border text-center">
                      <Building2 size={40} className="text-[#1ed760] mb-3" />
                      <p className="text-base font-semibold text-th-text">
                        {uiT('Get started with your first branch', 'अपनी पहली शाखा से शुरुआत करें')}
                      </p>
                      <p className="text-xs text-th-secondary mt-1 mb-6 max-w-sm">
                        {uiT(
                          'Add a branch to create its database and owner login, then start selling',
                          'शाखा जोड़ें — इसका डेटाबेस और मालिक लॉगिन बनेगा, फिर बिक्री शुरू करें'
                        )}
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
                        className="btn-primary"
                      >
                        <UserPlus size={15} />
                        {uiT('Add your first branch', 'अपनी पहली शाखा जोड़ें')}
                      </motion.button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3">
                      {allBranches.map((b) => (
                        <motion.div
                          key={b._id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-th-surface rounded-lg border border-th-border transition-all duration-200"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                                b.isActive
                                  ? 'bg-[#1ed760]/10 text-[#1ed760]'
                                  : 'bg-th-elevated text-th-muted'
                              }`}
                            >
                              <Building2 size={18} />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-semibold text-th-text">{b.name}</p>
                                <span
                                  className={`text-[14px] px-2 py-0.5 rounded-lg font-medium ${
                                    b.isActive ? 'badge-green' : 'badge-gray'
                                  }`}
                                >
                                  {b.isActive
                                    ? uiT('Active', 'सक्रिय')
                                    : uiT('Inactive', 'निष्क्रिय')}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1">
                                <span className="text-xs text-th-secondary">{b.code}</span>
                                <span className="text-xs text-th-secondary break-words">
                                  ·{' '}
                                  {b.settings?.ownerName?.trim()
                                    ? uiT('Owner', 'मालिक') + ' · ' + b.settings.ownerName.trim()
                                    : uiT('Owner name not set', 'मालिक का नाम दर्ज नहीं है')}
                                </span>
                                {b.phone && (
                                  <span className="text-xs text-th-secondary">· {b.phone}</span>
                                )}
                                {b.address && (
                                  <span className="text-xs text-th-secondary truncate max-w-[200px]">
                                    · {b.address}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 ">
                            <button
                              onClick={() => handleSwitchBranch(b._id)}
                              className="p-3 rounded-lg text-th-secondary hover:text-[#1ed760] hover:bg-th-elevated hover:bg-[#1ed760]/10 transition-all"
                              title="Switch to this branch"
                            >
                              <ArrowRight size={14} />
                            </button>
                            <button
                              onClick={() => handleEditBranch(b)}
                              className="p-3 rounded-lg text-th-secondary hover:text-blue-500 hover:bg-th-elevated hover:bg-[#1ed760]/10 transition-all"
                              title="Edit branch"
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              onClick={() => handleDeleteBranch(b._id)}
                              className="p-3 rounded-lg text-th-secondary hover:text-[#e74c3c] hover:bg-th-elevated hover:bg-[#e74c3c]/10 transition-all"
                              title="Deactivate branch"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  )}
                </div>
              </SectionCard>
            </div>
          )}

          {/* ──────────────── STAFF & SECURITY ──────────────── */}
          {activeSection === 'staff' && !isStaff && (
            <div>
              <SectionCard
                icon={<Shield size={16} />}
                title={uiT('Staff & Security', 'स्टाफ और सुरक्षा')}
                subtitle={uiT(
                  'Manage team members and access control',
                  'टीम के सदस्यों और पहुँच नियंत्रण का प्रबंधन करें'
                )}
              >
                <div className="space-y-5">
                  <div className="flex items-center justify-between p-4 bg-th-elevated rounded-lg border border-th-border">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-amber-500/10 flex items-center justify-center">
                        <Crown size={18} className="text-amber-400" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-th-text">
                          {uiT('Administrator', 'प्रशासक')}
                        </p>
                        <p className="text-xs text-th-secondary">
                          {uiT('Full system access', 'पूर्ण सिस्टम पहुँच')}
                        </p>
                      </div>
                    </div>
                    <span className="badge-green">{uiT('Admin', 'एडमिन')}</span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-sm font-medium text-th-text">
                        {uiT('Team Members', 'टीम सदस्य')}
                      </p>
                      <motion.button
                        onClick={() => {
                          setStaffBranch(currentBranch?._id ?? '');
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
                    {branchStaff.length === 0 ? (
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
                        {branchStaff.map((u: any) => (
                          <motion.div
                            key={u.id}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="flex items-center justify-between gap-3 p-3 bg-th-surface/30 rounded-lg border border-th-border transition-all"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-full bg-[#1ed760] flex items-center justify-center text-th-text text-xs font-bold shrink-0">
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
                              onClick={() => handleDeleteUser(u.id)}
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

          {/* ──────────────── FRAMES ──────────────── */}
          {activeSection === 'frames' && !isStaff && (
            <div>
              <SectionCard
                icon={<Eye size={16} />}
                title={uiT('Frame Options', 'फ्रेम विकल्प')}
                subtitle={uiT(
                  'Choose the colours available in the New Visit frame form',
                  'नई विज़िट के फ्रेम फ़ॉर्म में उपलब्ध रंग चुनें'
                )}
              >
                <div className="space-y-5">
                  <StringListEditor
                    label={uiT('Frame Colours', 'फ्रेम रंग')}
                    values={catalogForm.frameColors}
                    onChange={(frameColors) => setCatalogForm((prev) => ({ ...prev, frameColors }))}
                    placeholder={uiT('e.g. Black', 'जैसे काला')}
                    addLabel={uiT('Add colour', 'रंग जोड़ें')}
                  />
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={handleSaveCatalog}
                    disabled={
                      catalogSaving || !allBranches.some((b) => b._id === currentBranch?._id)
                    }
                  >
                    {catalogSaving ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    {uiT('Save options', 'विकल्प सहेजें')}
                  </button>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ──────────────── LENSES ──────────────── */}
          {activeSection === 'lenses' && !isStaff && (
            <div>
              <SectionCard
                icon={<Layers size={16} />}
                title={uiT('Lens Options', 'लेंस विकल्प')}
                subtitle={uiT(
                  'Manage lens features, indexes and coatings shown in the visit form',
                  'विज़िट फ़ॉर्म में दिखने वाले लेंस फीचर, इंडेक्स और कोटिंग प्रबंधित करें'
                )}
              >
                <div className="space-y-6">
                  <StringListEditor
                    label={uiT('Lens Features', 'लेंस फीचर')}
                    values={catalogForm.lensFeatures}
                    onChange={(lensFeatures) =>
                      setCatalogForm((prev) => ({ ...prev, lensFeatures }))
                    }
                    placeholder={uiT('e.g. Progressive', 'जैसे प्रोग्रेसिव')}
                    addLabel={uiT('Add feature', 'फीचर जोड़ें')}
                  />
                  <StringListEditor
                    label={uiT('Lens Indexes', 'लेंस इंडेक्स')}
                    values={catalogForm.lensIndexes}
                    onChange={(lensIndexes) => setCatalogForm((prev) => ({ ...prev, lensIndexes }))}
                    placeholder={uiT('e.g. 1.61', 'जैसे 1.61')}
                    addLabel={uiT('Add index', 'इंडेक्स जोड़ें')}
                  />
                  <StringListEditor
                    label={uiT('Lens Coatings', 'लेंस कोटिंग')}
                    values={catalogForm.lensCoatings}
                    onChange={(lensCoatings) =>
                      setCatalogForm((prev) => ({ ...prev, lensCoatings }))
                    }
                    placeholder={uiT('e.g. Anti-Glare', 'जैसे एंटी-ग्लेयर')}
                    addLabel={uiT('Add coating', 'कोटिंग जोड़ें')}
                  />
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={handleSaveCatalog}
                    disabled={
                      catalogSaving || !allBranches.some((b) => b._id === currentBranch?._id)
                    }
                  >
                    {catalogSaving ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    {uiT('Save options', 'विकल्प सहेजें')}
                  </button>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ──────────────── ACCESSORIES ──────────────── */}
          {activeSection === 'accessories' && !isStaff && (
            <div>
              <SectionCard
                icon={<Grid3X3 size={16} />}
                title={uiT('Accessory Options', 'एक्सेसरी विकल्प')}
                subtitle={uiT(
                  'Choose the accessories available in the visit form',
                  'विज़िट फ़ॉर्म में उपलब्ध एक्सेसरीज़ चुनें'
                )}
              >
                <div className="space-y-5">
                  <StringListEditor
                    label={uiT('Accessory Names', 'एक्सेसरी नाम')}
                    values={catalogForm.accessoryNames}
                    onChange={(accessoryNames) =>
                      setCatalogForm((prev) => ({ ...prev, accessoryNames }))
                    }
                    placeholder={uiT('e.g. Cleaning Cloth', 'जैसे क्लीनिंग कपड़ा')}
                    addLabel={uiT('Add accessory', 'एक्सेसरी जोड़ें')}
                  />
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={handleSaveCatalog}
                    disabled={
                      catalogSaving || !allBranches.some((b) => b._id === currentBranch?._id)
                    }
                  >
                    {catalogSaving ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Save size={14} />
                    )}
                    {uiT('Save options', 'विकल्प सहेजें')}
                  </button>
                </div>
              </SectionCard>
            </div>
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
                onClick={() => setShowAddStaff(false)}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                className="fixed bottom-0 left-0 right-0 z-50 bg-th-surface pb-[env(safe-area-inset-bottom)] rounded-t-lg border border-th-border max-h-[90dvh] flex flex-col sm:max-w-lg sm:mx-auto sm:bottom-4 sm:rounded-lg"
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
                    onClick={() => setShowAddStaff(false)}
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
                        onClick={() => setShowAddStaff(false)}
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
                  setShowAddBranch(false);
                  setEditingBranch(null);
                }}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 350, damping: 30 }}
                className="fixed bottom-0 left-0 right-0 z-50 bg-th-surface pb-[env(safe-area-inset-bottom)] rounded-t-lg border border-th-border max-h-[90dvh] flex flex-col sm:max-w-lg sm:mx-auto sm:bottom-4 sm:rounded-lg"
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
                    className="space-y-4"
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
                      </div>
                      <div className="mt-4">
                        <Input
                          label={uiT('Owner Email', 'मालिक का ईमल')}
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
                        <Input
                          label={
                            editingBranch
                              ? uiT('Owner Username', 'मालिक यूज़रनेम')
                              : uiT('Owner Username *', 'मालिक यूज़रनेम *')
                          }
                          icon={<User size={15} />}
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
                          value={branchForm.ownerPassword}
                          onChange={(e) =>
                            setBranchForm({ ...branchForm, ownerPassword: e.target.value })
                          }
                          placeholder={
                            editingBranch ? 'Leave blank to keep current' : 'Min 4 characters'
                          }
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-th-border">
                      <button
                        type="button"
                        onClick={() => {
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
                className="fixed bottom-0 left-0 right-0 z-50 bg-th-surface pb-[env(safe-area-inset-bottom)] rounded-t-lg border border-th-border sm:max-w-sm sm:mx-auto sm:bottom-4 sm:rounded-lg"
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
