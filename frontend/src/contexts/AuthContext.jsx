import React, { useCallback, useEffect, useRef, useState } from 'react';
import { API_ENDPOINTS, apiRequest, subscribeAuthChanges } from '../config/api';
import { panelOf, writePanelHint } from '../lib/panelHint';
import { AuthContext } from './auth-session';

const initialSession = () => ({ user: null, loading: true });


export function AuthProvider({ children }) {
  const [session, setSession] = useState(initialSession);
  const sessionRef = useRef(session);
  const pendingRequest = useRef(null);
  const generation = useRef(0);
  const signedOut = useRef(false);

  const publish = useCallback((next) => {
    // remember the panel for the next reload's skeleton; a signed-out or client session forgets it
    if (!next.loading) writePanelHint(panelOf(next.user));
    sessionRef.current = next;
    setSession(next);
  }, []);

  const ensureSession = useCallback(() => {
    if (sessionRef.current.user || signedOut.current || pendingRequest.current) return;
    const requestGeneration = generation.current;
    publish(initialSession());
    // Keep this promise through effect cleanup/replay; it belongs to the provider,
    // not a route. Only logout/login/expiry invalidates an in-flight result.
    pendingRequest.current = (async () => {
      let response;
      try {
        response = await Promise.resolve().then(() => apiRequest(API_ENDPOINTS.ME, { method: 'GET' }));
      } catch {
        response = { ok: false };
      }
      if (requestGeneration !== generation.current) return;
      pendingRequest.current = null;
      publish({
        user: response.ok ? (response.data?.user ?? response.data ?? null) : null,
        loading: false,
      });
    })();
  }, [publish]);

  useEffect(() => subscribeAuthChanges(({ type }) => {
    generation.current += 1;
    pendingRequest.current = null;
    signedOut.current = type === 'logout';
    publish(type === 'login' ? initialSession() : {
      user: null,
      loading: false,
    });
    // Load the new user while the login page still shows its success, so the dashboard opens on the right role.
    if (type === 'login') ensureSession();
  }), [publish, ensureSession]);

  // A PATCH to /me answers with the new user; publishing it spares a reload of the session.
  const updateUser = useCallback((user) => {
    if (sessionRef.current.user) publish({ user, loading: false });
  }, [publish]);

  return (
    <AuthContext.Provider value={{ ...session, ensureSession, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}
