import React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { AuthProvider } from "@/auth/AuthProvider";
import { LocalDataProvider } from "@/db/LocalDataProvider";
import { colors } from "@/theme";

export default function RootLayout() {
  return (
    <AuthProvider>
      <LocalDataProvider>
        <StatusBar style="light" />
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
        </Stack>
      </LocalDataProvider>
    </AuthProvider>
  );
}
