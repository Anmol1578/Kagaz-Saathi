import * as Notifications from "expo-notifications";
import type { BillAnalysis } from "../types/bill";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function ensurePermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.status === "granted") return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === "granted";
}

export async function scheduleDueDateReminder(
  bill: BillAnalysis,
): Promise<string | null> {
  const granted = await ensurePermission();
  if (!granted) {
    throw new Error("Notification permission denied");
  }

  const due = new Date(`${bill.dueDate}T09:00:00`);
  const triggerDate = new Date(due);
  triggerDate.setDate(triggerDate.getDate() - 2);

  const now = new Date();
  const trigger: Notifications.NotificationTriggerInput =
    Number.isNaN(triggerDate.getTime()) || triggerDate.getTime() <= now.getTime()
      ? {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 10,
        }
      : {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
        };

  return Notifications.scheduleNotificationAsync({
    content: {
      title: `KagazSaathi Reminder: ${bill.issuer}`,
      body: `₹${bill.totalPayable.toLocaleString("en-IN")} due on ${bill.dueDate}. Pay on time to avoid ${bill.latePenalty}.`,
      sound: true,
    },
    trigger,
  });
}

export async function scheduleTestReminderIn5s(
  bill: BillAnalysis,
): Promise<string> {
  const granted = await ensurePermission();
  if (!granted) {
    throw new Error("Notification permission denied");
  }

  return Notifications.scheduleNotificationAsync({
    content: {
      title: `Payment Reminder: ${bill.issuer}`,
      body: `₹${bill.totalPayable.toLocaleString("en-IN")} due on ${bill.dueDate}. Avoid ${bill.latePenalty}!`,
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 5,
    },
  });
}
