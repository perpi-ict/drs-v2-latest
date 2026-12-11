import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { User } from '@perpi/contracts';
import { api, setCsrf } from '../lib/api';
interface SessionValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
const Context = createContext<SessionValue>(null!);
export const useSession = () => useContext(Context);
export function Session({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    api<{ user: User; csrfToken: string }>('/auth/me')
      .then((value) => {
        setUser(value.user);
        setCsrf(value.csrfToken);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    const expire = () => setUser(null);
    window.addEventListener('session-expired', expire);
    return () => window.removeEventListener('session-expired', expire);
  }, []);
  const login = async (username: string, password: string) => {
    const value = await api<{ user: User; csrfToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setUser(value.user);
    setCsrf(value.csrfToken);
  };
  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setCsrf('');
    }
  };
  return <Context.Provider value={{ user, loading, login, logout }}>{children}</Context.Provider>;
}
