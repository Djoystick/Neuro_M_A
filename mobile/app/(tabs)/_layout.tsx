import React, { useEffect } from "react";
import { StyleSheet, type ColorValue } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Redirect, Tabs } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { StoreErrorScreen } from "@/components/ui/StoreErrorScreen";
import { useLocalData } from "@/db/LocalDataProvider";
import { shouldAutoStartTour } from "@/features/tour";
import { useTour } from "@/tour/TourProvider";
import { colors, fonts } from "@/theme";

function TabIcon({
  name,
  color,
  focused,
}: {
  name: React.ComponentProps<typeof Feather>["name"];
  color: ColorValue;
  focused: boolean;
}) {
  const tint = typeof color === "string" ? color : colors.muted;
  return (
    <Feather
      name={name}
      size={focused ? 21 : 20}
      color={tint}
      style={styles.icon}
    />
  );
}

export default function TabsLayout() {
  const { status } = useAuth();
  const { loading, error, snapshot, retry } = useLocalData();
  const {
    ready: tourReady,
    active: tourActive,
    state: tourState,
    startTour,
    resumeTour,
  } = useTour();

  useEffect(() => {
    if (!tourReady || tourActive) return;
    if (status !== "signedIn" || loading || error) return;
    if (!snapshot?.completed) return;
    if (!shouldAutoStartTour(tourState)) return;
    if (tourState.status === "in_progress") {
      void resumeTour();
    } else {
      void startTour({ fromStart: true });
    }
  }, [
    error,
    loading,
    resumeTour,
    snapshot?.completed,
    startTour,
    status,
    tourActive,
    tourReady,
    tourState,
  ]);

  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;
  if (status === "signedOut") return <Redirect href="/login" />;

  if (loading) return <LoadingScreen label="Открываем локальные данные" />;
  if (error) {
    return <StoreErrorScreen message={error} onRetry={retry} />;
  }
  if (!snapshot?.completed) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.panel,
          borderTopColor: colors.line,
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {
          fontFamily: fonts.mono,
          fontSize: 9,
          letterSpacing: 0.6,
          textTransform: "uppercase",
        },
        tabBarItemStyle: styles.tabItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Главная",
          tabBarLabel: "Главная",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="home" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="clients"
        options={{
          title: "Клиенты",
          tabBarLabel: "Клиенты",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="users" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="studio"
        options={{
          title: "Студия",
          tabBarLabel: "Студия",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="compass" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="runs"
        options={{
          title: "Прогоны",
          tabBarLabel: "Прогоны",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="play-circle" color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Настройки",
          tabBarLabel: "Настройки",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon name="settings" color={color} focused={focused} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: {
    marginTop: 2,
  },
  tabItem: {
    paddingTop: 4,
  },
});
