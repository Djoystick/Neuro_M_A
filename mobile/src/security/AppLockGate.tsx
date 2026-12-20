import React from "react";
import { StyleSheet, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLock } from "@/auth/LockProvider";
import { AppLockScreen } from "@/components/AppLockScreen";
import { LoadingScreen } from "@/components/ui/LoadingScreen";

export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const { ready, locked } = useAppLock();

  if (status === "signedIn" && !ready) {
    return <LoadingScreen label="Проверяем защиту" />;
  }

  return (
    <View style={styles.root}>
      {children}
      {status === "signedIn" && ready && locked ? <AppLockScreen /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
