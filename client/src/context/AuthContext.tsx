import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
import api from '../api';
import type { User, BranchInfo } from '../types';
import { clearAllCache } from '../hooks/cacheStore';

export interface LoginSession {
  access: string;
  refresh: string;
  user: User;
  branchId?: string;
}

function assignedBranch(user: User, preferred?: string | null) {
  const active = user.branches.filter((branch) => branch.isActive);
  return (
    active.find((branch) => branch._id === preferred)?._id ??
    active.find((branch) => branch._id === user.primaryBranchId)?._id ??
    active[0]?._id ??
    null
  );
}

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  user: User | null;
  currentBranchId: string | null;
}

interface AuthContextValue extends AuthState {
  isAuthenticated: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  branches: BranchInfo[];
  currentBranch: BranchInfo | null;
  login: (session: LoginSession) => string | null;
  logout: () => void;
  setUser: (user: User) => void;
  setCurrentBranch: (branchId: string) => void;
}

const STORAGE_KEYS = {
  token: 'accessToken',
  refresh: 'refreshToken',
  branchId: 'currentBranchId',
} as const;

const AuthContext = createContext<AuthContextValue | null>(null);

function loadAuth(): AuthState {
  return {
    token: localStorage.getItem(STORAGE_KEYS.token),
    refreshToken: localStorage.getItem(STORAGE_KEYS.refresh),
    user: null,
    currentBranchId: localStorage.getItem(STORAGE_KEYS.branchId),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(loadAuth);
  const [branches, setBranches] = useState<BranchInfo[]>([]);

  const currentBranchIdRef = useRef(state.currentBranchId);
  useEffect(() => {
    currentBranchIdRef.current = state.currentBranchId;
  }, [state.currentBranchId]);

  const login = useCallback(({ access: token, refresh, user, branchId }: LoginSession) => {
    const currentBranchId = assignedBranch(user, user.primaryBranchId ?? branchId);
    localStorage.setItem(STORAGE_KEYS.token, token);
    localStorage.setItem(STORAGE_KEYS.refresh, refresh);
    if (currentBranchId) localStorage.setItem(STORAGE_KEYS.branchId, currentBranchId);
    else localStorage.removeItem(STORAGE_KEYS.branchId);
    clearAllCache();
    setBranches(user.branches);
    setState({ token, refreshToken: refresh, user, currentBranchId });
    return currentBranchId;
  }, []);

  const logout = useCallback(() => {
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('visitDraft:') || key.startsWith('visitDraft_'))
          sessionStorage.removeItem(key);
      }
    } catch {
      /* Browser storage may be unavailable. */
    }
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.refresh);
    localStorage.removeItem(STORAGE_KEYS.branchId);
    setState({ token: null, refreshToken: null, user: null, currentBranchId: null });
    setBranches([]);
    clearAllCache();
  }, []);

  const setUser = useCallback((user: User) => {
    setState((s) => ({ ...s, user }));
    setBranches(user.branches || []);
  }, []);

  const setCurrentBranch = useCallback((branchId: string) => {
    localStorage.setItem(STORAGE_KEYS.branchId, branchId);
    setState((s) => ({ ...s, currentBranchId: branchId }));
    clearAllCache();
  }, []);

  useEffect(() => {
    if (!state.token || state.user) return;

    let cancelled = false;
    api
      .get<User>('/api/auth/me')
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          const user = res.data;
          const currentBranchId = assignedBranch(user, currentBranchIdRef.current);
          if (currentBranchId !== currentBranchIdRef.current) {
            if (currentBranchId) localStorage.setItem(STORAGE_KEYS.branchId, currentBranchId);
            else localStorage.removeItem(STORAGE_KEYS.branchId);
            clearAllCache();
          }
          setBranches(user.branches);
          setState((s) => ({ ...s, user, currentBranchId }));
        } else {
          logout();
        }
      })
      .catch(() => {
        if (!cancelled) logout();
      });

    return () => {
      cancelled = true;
    };
  }, [state.token, state.user, logout]);

  const role = state.user?.role;
  const isAdmin = !!state.token && role !== 'staff';
  const isStaff = !!state.token && role === 'staff';
  const currentBranch = branches.find((b) => b._id === state.currentBranchId) || null;

  return (
    <AuthContext.Provider
      value={{
        ...state,
        isAuthenticated: !!state.token,
        isAdmin,
        isStaff,
        branches,
        currentBranch,
        login,
        logout,
        setUser,
        setCurrentBranch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
