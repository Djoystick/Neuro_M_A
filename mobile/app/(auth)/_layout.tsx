import React from "react";
import { Stack } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { colors } from "@/theme";

export default function AuthLayout() {
  const { status } = useAuth();
  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: "fade",
      }}
    />
  );
}
