import React, { createContext, useContext, useState, useCallback } from 'react';
import { api, setSession, clearSession, getUser, type AuthUser } from './api';

interface AuthCtx {
  user: AuthUser | null;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  setUser: (u: AuthUser | null) => void;
}
const Ctx = createContext<AuthCtx>({ user: null, login: async () => { throw new Error('no provider'); }, logout: () => {}, setUser: () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<AuthUser | null>(() => getUser());

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.post<{ token: string; user: AuthUser }>('/api/auth/login', { username, password });
    setSession(res.token, res.user);
    setUserState(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUserState(null);
  }, []);

  return <Ctx.Provider value={{ user, login, logout, setUser: setUserState }}>{children}</Ctx.Provider>;
}
