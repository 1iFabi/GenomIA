import { createContext, useContext } from 'react';

// Kept apart from AuthContext.jsx so that file exports only the provider (React fast refresh).
export const AuthContext = createContext(null);

export function useAuthSession() {
  const session = useContext(AuthContext);
  if (!session) throw new Error('useSession requires an AuthProvider');
  return session;
}
