'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { BoardTheme } from '@/engine/types';
import { PublicUser } from '@/server/auth';
import { soundFX } from './SoundEffects';

interface AuthContextValue {
  user: PublicUser | null;
  loading: boolean;
  refreshUser: () => Promise<PublicUser | null>;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface PreferencesContextValue {
  boardTheme: BoardTheme;
  setBoardTheme: (theme: BoardTheme) => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

interface SocketContextValue {
  socket: Socket | null;
  connected: boolean;
  reconnectSocket: () => void;
}

const SocketContext = createContext<SocketContextValue | null>(null);

export function Providers({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [boardTheme, setBoardThemeState] = useState<BoardTheme>('classic');
  const [soundEnabled, setSoundEnabledState] = useState(true);

  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  const applyThemeDom = useCallback((theme: BoardTheme) => {
    setBoardThemeState(theme);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-board-theme', theme);
    }
    if (typeof window !== 'undefined') {
      localStorage.setItem('uxo_board_theme', theme);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!res.ok) return null;
      const data = (await res.json()) as { user: PublicUser };
      setUser(data.user);
      if (data.user.boardTheme) {
        applyThemeDom(data.user.boardTheme as BoardTheme);
      }
      return data.user;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [applyThemeDom]);

  useEffect(() => {
    const savedTheme = (typeof window !== 'undefined'
      ? localStorage.getItem('uxo_board_theme')
      : null) as BoardTheme | null;
    if (savedTheme) applyThemeDom(savedTheme);

    const savedSound =
      typeof window !== 'undefined' ? localStorage.getItem('uxo_sound') : null;
    if (savedSound === 'false') {
      setSoundEnabledState(false);
      soundFX.enabled = false;
    }

    void refreshUser();
  }, [applyThemeDom, refreshUser]);

  const initSocket = useCallback(() => {
    if (typeof window === 'undefined') return null;
    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    if (!isLocalHost) {
      setConnected(false);
      return null;
    }
    const s = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 2,
      timeout: 3000,
    });
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', () => setConnected(false));
    setSocket(s);
    return s;
  }, []);

  // Connect Socket.IO after initial auth cookie check (local Node server only)
  useEffect(() => {
    if (loading) return;
    const s = initSocket();
    return () => {
      s?.disconnect();
    };
  }, [loading, initSocket]);

  const reconnectSocket = useCallback(() => {
    socket?.disconnect();
    initSocket();
  }, [socket, initSocket]);

  const login = async (username: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = (await res.json()) as { user?: PublicUser; error?: string };
    if (!res.ok || !data.user) {
      throw new Error(data.error ?? 'Login failed');
    }
    setUser(data.user);
    setAuthModalOpen(false);
    reconnectSocket();
  };

  const register = async (username: string, password: string) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = (await res.json()) as { user?: PublicUser; error?: string };
    if (!res.ok || !data.user) {
      throw new Error(data.error ?? 'Registration failed');
    }
    setUser(data.user);
    setAuthModalOpen(false);
    reconnectSocket();
  };

  const logout = async () => {
    const res = await fetch('/api/auth/logout', { method: 'POST' });
    const data = (await res.json()) as { user?: PublicUser };
    if (data.user) setUser(data.user);
    reconnectSocket();
  };

  const setBoardTheme = (theme: BoardTheme) => {
    applyThemeDom(theme);
    void fetch('/api/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boardTheme: theme }),
    }).catch(() => {});
  };

  const setSoundEnabled = (enabled: boolean) => {
    setSoundEnabledState(enabled);
    soundFX.enabled = enabled;
    if (typeof window !== 'undefined') {
      localStorage.setItem('uxo_sound', String(enabled));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        refreshUser,
        login,
        register,
        logout,
        authModalOpen,
        setAuthModalOpen,
      }}
    >
      <PreferencesContext.Provider
        value={{
          boardTheme,
          setBoardTheme,
          soundEnabled,
          setSoundEnabled,
        }}
      >
        <SocketContext.Provider value={{ socket, connected, reconnectSocket }}>
          {children}
        </SocketContext.Provider>
      </PreferencesContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside Providers');
  return ctx;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside Providers');
  return ctx;
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used inside Providers');
  return ctx;
}
