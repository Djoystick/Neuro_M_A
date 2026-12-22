import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { androidPushToken } from "@/features/notifications";

const CHANNEL_ID = "job-status";

if (Platform.OS === "android") {
  Notifications.setNotificationHandler({
    handleNotification: async () => {
      const visible = AppState.currentState !== "active";
      return {
        shouldShowBanner: visible,
        shouldShowList: visible,
        shouldPlaySound: false,
        shouldSetBadge: false,
      };
    },
  });
}

export async function configureNotifications(): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Статус заданий",
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200],
      sound: undefined,
    });
  }
}

async function channelAllowsNotifications(): Promise<boolean> {
  const channel = await Notifications.getNotificationChannelAsync(CHANNEL_ID);
  return channel?.importance !== Notifications.AndroidImportance.NONE;
}

export async function getNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  const permissions = await Notifications.getPermissionsAsync();
  return permissions.granted && await channelAllowsNotifications();
}

export async function getDevicePushToken(
  requestPermission = true,
): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  await configureNotifications();
  const current = await Notifications.getPermissionsAsync();
  if (!current.granted) {
    if (!requestPermission || !current.canAskAgain) return null;
    if (!(await Notifications.requestPermissionsAsync()).granted) return null;
  }
  if (!(await channelAllowsNotifications())) return null;
  try {
    return androidPushToken(await Notifications.getDevicePushTokenAsync());
  } catch {
    return null;
  }
}
