import React from "react";
import { Stack, Redirect } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { colors } from "@/theme";

export default function OnboardingLayout() {
  const { status } = useAuth();
  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;
  if (status === "signedOut") return <Redirect href="/auth/login" />;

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
