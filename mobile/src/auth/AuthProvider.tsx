import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  ApiError,
  appApi,
  isUnauthorizedError,
  type AppDevice,
  type AppUser,
  type LoginResponse,
  type MeResponse,
  type RegisterResponse,
} from "@/lib/api";
import { savePendingRecoveryCodes } from "@/lib/pending-recovery-codes";
import {
  getSecret,
  getSecretJson,
  removeSecret,
  SECURE_KEYS,
  setSecret,
  setSecretJson,
} from "@/lib/secure-storage";

type AuthStatus = "loading" | "signedOut" | "signedIn";

type AuthState = {
  status: AuthStatus;
  token: string | null;
  user: AppUser | null;
  device: AppDevice | null;
};

type AuthInput = {
  login: string;
  password: string;
  device_name: string;
  platform: string;
};

export type RecoverInput = {
  login: string;
  recovery_code: string;
  new_password: string;
  device_name: string;
  platform: string;
};

type AuthContextValue = {
  status: AuthStatus;
  token: string | null;
  user: AppUser | null;
  device: AppDevice | null;
  register: (input: AuthInput) => Promise<RegisterResponse>;
  login: (input: AuthInput) => Promise<LoginResponse>;
  recover: (input: RecoverInput) => Promise<LoginResponse & { recovery_codes?: string[] }>;
  logout: () => Promise<void>;
  handleUnauthorized: () => Promise<void>;
  refreshSession: () => Promise<MeResponse | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const SIGNED_OUT: AuthState = {
  status: "signedOut",
  token: null,
  user: null,
  device: null,
};

async function persistSession(
  token: string,
  user: AppUser,
  device: AppDevice,
): Promise<void> {
  await Promise.all([
    setSecret(SECURE_KEYS.authToken, token),
    setSecretJson(SECURE_KEYS.authUser, user),
    setSecretJson(SECURE_KEYS.authDevice, device),
  ]);
}

async function clearStoredSession(): Promise<void> {
  await Promise.all([
    removeSecret(SECURE_KEYS.authToken),
    removeSecret(SECURE_KEYS.authUser),
    removeSecret(SECURE_KEYS.authDevice),
  ]);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    status: "loading",
    token: null,
    user: null,
    device: null,
  });

  const handleUnauthorized = useCallback(async () => {
    await clearStoredSession().catch(() => undefined);
    setState(SIGNED_OUT);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [token, user, device] = await Promise.all([
          getSecret(SECURE_KEYS.authToken),
          getSecretJson<AppUser>(SECURE_KEYS.authUser),
          getSecretJson<AppDevice>(SECURE_KEYS.authDevice),
        ]);
        if (cancelled) return;
        if (!token || !user || !device) {
          setState(SIGNED_OUT);
          return;
        }
        setState({ status: "signedIn", token, user, device });
        try {
          const me = await appApi.me(token);
          if (cancelled) return;
          if (me.user && me.device) {
            await persistSession(token, me.user, me.device);
            if (!cancelled) {
              setState({
                status: "signedIn",
                token,
                user: me.user,
                device: me.device,
              });
            }
          }
        } catch (error) {
          if (!cancelled && isUnauthorizedError(error)) {
            await clearStoredSession().catch(() => undefined);
            setState(SIGNED_OUT);
          }
        }
      } catch {
        if (!cancelled) setState(SIGNED_OUT);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const register = useCallback(async (input: AuthInput) => {
    const response = await appApi.register(input);
    await persistSession(response.token, response.user, response.device);
    if (response.recovery_codes?.length) {
      await savePendingRecoveryCodes(
        response.user.id,
        response.recovery_codes,
      );
    }
    setState({
      status: "signedIn",
      token: response.token,
      user: response.user,
      device: response.device,
    });
    return response;
  }, []);

  const login = useCallback(async (input: AuthInput) => {
    const response = await appApi.login(input);
    await persistSession(response.token, response.user, response.device);
    setState({
      status: "signedIn",
      token: response.token,
      user: response.user,
      device: response.device,
    });
    return response;
  }, []);

  const recover = useCallback(async (input: RecoverInput) => {
    const response = await appApi.recover(input);
    await persistSession(response.token, response.user, response.device);
    setState({
      status: "signedIn",
      token: response.token,
      user: response.user,
      device: response.device,
    });
    return response;
  }, []);

  const logout = useCallback(async () => {
    const token = state.token;
    await clearStoredSession().catch(() => undefined);
    setState(SIGNED_OUT);
    if (token) {
      void appApi.logout(token).catch(() => undefined);
    }
  }, [state.token]);

  const refreshSession = useCallback(async () => {
    if (!state.token) return null;
    try {
      const me = await appApi.me(state.token);
      if (me.user && me.device) {
        await persistSession(state.token, me.user, me.device);
        setState({
          status: "signedIn",
          token: state.token,
          user: me.user,
          device: me.device,
        });
      }
      return me;
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await handleUnauthorized();
      }
      throw error;
    }
  }, [handleUnauthorized, state.token]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status: state.status,
      token: state.token,
      user: state.user,
      device: state.device,
      register,
      login,
      recover,
      logout,
      handleUnauthorized,
      refreshSession,
    }),
    [
      handleUnauthorized,
      login,
      logout,
      recover,
      refreshSession,
      register,
      state.device,
      state.status,
      state.token,
      state.user,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export { ApiError };
