import { Expo } from "expo-server-sdk";
// Initialize Expo SDK
const expo = new Expo();
export const notificationService = {
    /**
     * Send a push notification to a specific token
     * @param pushToken Expo Push Token (e.g., ExponentPushToken[...])
     * @param title Title of the notification
     * @param body Body text
     * @param data Optional data for deep linking (e.g., { url: '/chat/123' })
     */
    send: async (pushToken, title, body, data) => {
        if (!pushToken || !Expo.isExpoPushToken(pushToken)) {
            console.warn(`[Notification] Invalid or missing token: ${pushToken}`);
            return;
        }
        const messages = [
            {
                to: pushToken,
                sound: "default",
                title,
                body,
                data,
            },
        ];
        try {
            const chunks = expo.chunkPushNotifications(messages);
            for (const chunk of chunks) {
                await expo.sendPushNotificationsAsync(chunk);
            }
        }
        catch (error) {
            console.error("[Notification] Error sending push:", error);
        }
    },
};
//# sourceMappingURL=notification.js.map