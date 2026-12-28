import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { Bill } from "../types/bill";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === "web") return true;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("kagazsaathi-reminders", {
      name: "Payment Reminders",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      vibrationPattern: [0, 250, 250, 250],
    }).catch(() => {});
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.status === "granted") return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === "granted";
}

export async function cancelScheduledReminder(
  notificationId?: string | null,
): Promise<void> {
  if (
    Platform.OS === "web" ||
    !notificationId ||
    notificationId.startsWith("web-")
  ) {
    return;
  }
  await Notifications.cancelScheduledNotificationAsync(notificationId).catch(
    () => {},
  );
}

export async function scheduleDueDateReminder(
  bill: Bill,
): Promise<{ notificationId: string | null; message: string }> {
  if (!bill.dueDate) {
    throw new Error("This bill does not have a due date.");
  }

  if (Platform.OS === "web") {
    return {
      notificationId: `web-reminder-${Date.now()}`,
      message: `Reminder saved for 2 days before ${bill.dueDate} (use Expo Go on mobile for push alerts).`,
    };
  }

  const granted = await ensurePermission();
  if (!granted) {
    throw new Error("Notification permission denied");
  }

  const due = new Date(`${bill.dueDate}T09:00:00`);
  const triggerDate = new Date(due);
  triggerDate.setDate(triggerDate.getDate() - 2);

  const now = new Date();
  const useFallbackTimer =
    Number.isNaN(triggerDate.getTime()) || triggerDate.getTime() <= now.getTime();

  const trigger: Notifications.NotificationTriggerInput = useFallbackTimer
    ? {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 10,
      }
    : {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
      };

  const notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: `KagazSaathi Reminder: ${bill.merchant}`,
      body: `₹${bill.amount.toLocaleString("en-IN")} for ${bill.item} is due on ${bill.dueDate}.${bill.latePenalty ? ` Avoid ${bill.latePenalty}.` : ""}`,
      sound: true,
    },
    trigger,
  });

  const reminderIso = triggerDate.toISOString().slice(0, 10);
  return {
    notificationId,
    message: useFallbackTimer
      ? "Due date is very soon — reminder scheduled in 10 seconds!"
      : `Reminder scheduled for ${reminderIso} (2 days before due date).`,
  };
}

export async function scheduleTestReminderIn5s(
  bill: Bill,
): Promise<{ notificationId: string | null; message: string }> {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        window.alert(
          `KagazSaathi Reminder: ${bill.merchant} — ₹${bill.amount.toLocaleString("en-IN")} (${bill.item})`,
        );
      }, 5000);
    }
    return {
      notificationId: `web-test-${Date.now()}`,
      message: "Test alert will appear in 5 seconds!",
    };
  }

  const granted = await ensurePermission();
  if (!granted) {
    throw new Error("Notification permission denied");
  }

  const notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: `Payment Reminder: ${bill.merchant}`,
      body: `₹${bill.amount.toLocaleString("en-IN")} for ${bill.item}${bill.dueDate ? ` due on ${bill.dueDate}` : ""}.`,
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 5,
    },
  });

  return {
    notificationId,
    message: "Test notification will fire in 5 seconds!",
  };
}

export async function scheduleCustomDateTimeReminder(
  bill: Bill,
  targetDate: Date,
): Promise<{ notificationId: string | null; reminderAt: string; message: string }> {
  if (Number.isNaN(targetDate.getTime())) {
    throw new Error("Please select a valid date and time.");
  }

  const now = new Date();
  const formatted = targetDate.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  if (Platform.OS === "web") {
    const delayMs = targetDate.getTime() - now.getTime();
    if (
      typeof window !== "undefined" &&
      delayMs > 0 &&
      delayMs <= 86_400_000
    ) {
      if (
        "Notification" in window &&
        window.Notification.permission === "default"
      ) {
        void window.Notification.requestPermission().catch(() => {});
      }
      window.setTimeout(() => {
        const msg = `KagazSaathi Reminder: ${bill.merchant} — ₹${bill.amount.toLocaleString("en-IN")} (${bill.item})`;
        if (
          "Notification" in window &&
          window.Notification.permission === "granted"
        ) {
          new window.Notification("KagazSaathi Payment Reminder", {
            body: msg,
          });
        } else {
          window.alert(msg);
        }
      }, delayMs);
    }
    return {
      notificationId: `web-custom-${Date.now()}`,
      reminderAt: targetDate.toISOString(),
      message: `Reminder scheduled for ${formatted} (saved on ${bill.item}).`,
    };
  }

  const granted = await ensurePermission();
  if (!granted) {
    throw new Error("Notification permission denied");
  }

  await cancelScheduledReminder(bill.notificationId);

  const isFuture = targetDate.getTime() > now.getTime();
  const trigger: Notifications.NotificationTriggerInput = isFuture
    ? {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: targetDate,
      }
    : {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 10,
      };

  const notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      title: `KagazSaathi Reminder: ${bill.merchant}`,
      body: `₹${bill.amount.toLocaleString("en-IN")} for ${bill.item}${bill.dueDate ? ` (Due ${bill.dueDate})` : ""}.`,
      sound: true,
      ...(Platform.OS === "android"
        ? { channelId: "kagazsaathi-reminders" }
        : {}),
    },
    trigger,
  });

  return {
    notificationId,
    reminderAt: targetDate.toISOString(),
    message: isFuture
      ? `Reminder scheduled for ${formatted}.`
      : "Selected time was in the past — scheduled alert in 10 seconds.",
  };
}
