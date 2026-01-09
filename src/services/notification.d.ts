export declare const notificationService: {
    /**
     * Send a push notification to a specific token
     * @param pushToken Expo Push Token (e.g., ExponentPushToken[...])
     * @param title Title of the notification
     * @param body Body text
     * @param data Optional data for deep linking (e.g., { url: '/chat/123' })
     */
    send: (pushToken: string | null | undefined, title: string, body: string, data?: any) => Promise<void>;
};
//# sourceMappingURL=notification.d.ts.map