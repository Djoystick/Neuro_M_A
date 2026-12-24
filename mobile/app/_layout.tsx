import React, { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { AuthProvider } from "@/auth/AuthProvider";
import { LockProvider } from "@/auth/LockProvider";
import { RunWatcher } from "@/components/RunWatcher";
import { LocalDataProvider } from "@/db/LocalDataProvider";
import { configureNotifications } from "@/lib/notifications";
import { AppLockGate } from "@/security/AppLockGate";
import { TourProvider } from "@/tour/TourProvider";
import { colors } from "@/theme";

export default function RootLayout() {
  useEffect(() => {
    void configureNotifications().catch(() => undefined);
  }, []);

  return (
    <AuthProvider>
      <LockProvider>
        <LocalDataProvider>
          <StatusBar style="light" />
          <RunWatcher />
          <TourProvider>
            <AppLockGate>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.bg },
                  animation: "fade",
                }}
              >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="onboarding" />
                <Stack.Screen name="client/new" />
                <Stack.Screen name="client/[id]" />
                <Stack.Screen name="project/[id]" />
                <Stack.Screen name="import/[id]" />
                <Stack.Screen name="dossier/[id]" />
                <Stack.Screen name="run/new" />
                <Stack.Screen name="run/[id]" />
                <Stack.Screen name="access" />
                <Stack.Screen name="security" />
                <Stack.Screen name="devices" />
                <Stack.Screen name="recovery-codes" />
              </Stack>
            </AppLockGate>
          </TourProvider>
        </LocalDataProvider>
      </LockProvider>
    </AuthProvider>
  );
}
