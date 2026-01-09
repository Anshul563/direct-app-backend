// src/routes/chat.ts
import { Router } from "express";
import { db } from "../db/index.js";
import { messages, users } from "../db/schema.js";
import { eq, or, and, desc } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { pusher } from "../lib/pusher.js";
const router = Router();
// 1. GET /chat/conversations?userId=123
router.get("/conversations", async (req, res) => {
    const { userId } = req.query;
    if (!userId)
        return res.status(400).json({ error: "Missing userId" });
    const id = Number(userId);
    try {
        // This query finds the latest message for every conversation the user is part of
        const conversations = await db.execute(sql `
      SELECT DISTINCT ON (
        LEAST(sender_id, receiver_id), 
        GREATEST(sender_id, receiver_id)
      ) 
        m.id, m.content, m.created_at, m.sender_id, m.receiver_id, m.file_type, m.type, m.status,
        u.id as partner_id, u.username, u.avatar_url, u.first_name, u.last_name,
        (
          SELECT COUNT(*)::int 
          FROM messages m2 
          WHERE 
            m2.sender_id = u.id 
            AND m2.receiver_id = ${id}
            AND m2.status != 'read'
        ) as unread_count,
        (mu.id IS NOT NULL) as is_muted
      FROM messages m
      JOIN users u ON (
        CASE 
          WHEN m.sender_id = ${id} THEN m.receiver_id 
          ELSE m.sender_id 
        END = u.id
      )
      LEFT JOIN muted_users mu ON (mu.user_id = ${id} AND mu.muted_user_id = u.id)
      WHERE 
        (m.sender_id = ${id} OR m.receiver_id = ${id})
        AND NOT EXISTS (
          SELECT 1 FROM blocked_users bu 
          WHERE (bu.blocker_id = ${id} AND bu.blocked_id = u.id)
             OR (bu.blocker_id = u.id AND bu.blocked_id = ${id})
        )
      ORDER BY 
        LEAST(sender_id, receiver_id), 
        GREATEST(sender_id, receiver_id), 
        m.created_at DESC
    `);
        res.json(conversations.rows);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch chats" });
    }
});
// ... (GET /:partnerId remains same) ...
router.get("/:partnerId", async (req, res) => {
    const { userId, groupId } = req.query;
    const { partnerId } = req.params;
    if (!userId)
        return res.status(400).json({ error: "Missing userId" });
    const isGroup = req.query.isGroup === "true";
    if (isGroup) {
        const history = await db.query.messages.findMany({
            where: eq(messages.groupId, Number(partnerId)),
            orderBy: [desc(messages.createdAt)],
            limit: 50,
            with: {
                sender: true,
            },
        });
        res.json(history);
        return;
    }
    const history = await db.query.messages.findMany({
        where: or(and(eq(messages.senderId, Number(userId)), eq(messages.receiverId, Number(partnerId))), and(eq(messages.senderId, Number(partnerId)), eq(messages.receiverId, Number(userId)))),
        orderBy: [desc(messages.createdAt)],
        limit: 50,
    });
    res.json(history);
});
// 2. SEND MESSAGE
router.post("/send", async (req, res) => {
    const { senderId, receiverId, groupId, content, fileUrl, fileType } = req.body;
    try {
        // Check if blocked (Bidirectional)
        if (!groupId && receiverId) {
            const { blockedUsers } = await import("../db/schema.js");
            const blocked = await db.query.blockedUsers.findFirst({
                where: or(and(eq(blockedUsers.blockerId, receiverId), eq(blockedUsers.blockedId, senderId)), and(eq(blockedUsers.blockerId, senderId), eq(blockedUsers.blockedId, receiverId))),
            });
            if (blocked)
                return res.status(403).json({ error: "Message not sent" });
        }
        const [savedMsg] = await db
            .insert(messages)
            .values({
            senderId,
            receiverId: receiverId || null,
            groupId: groupId || null,
            content,
            fileUrl,
            fileType,
            status: "sent", // Default status
        })
            .returning();
        const { onlineUsers } = await import("../store.js");
        onlineUsers.set(senderId, Date.now());
        if (groupId) {
            const senderInfo = await db.query.users.findFirst({
                where: eq(users.id, senderId),
                columns: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    avatarUrl: true,
                    username: true,
                },
            });
            await pusher.trigger(`group-${groupId}`, "new-message", {
                ...savedMsg,
                sender: senderInfo,
            });
            // TODO: Group Push Notifications (Requires fetching all members)
        }
        else {
            await pusher.trigger(`user-${receiverId}`, "new-message", savedMsg);
            // SEND PUSH NOTIFICATION
            try {
                const recipient = await db.query.users.findFirst({
                    where: eq(users.id, receiverId),
                    columns: { pushToken: true },
                });
                if (recipient?.pushToken) {
                    const senderName = await db.query.users.findFirst({
                        where: eq(users.id, senderId),
                        columns: { firstName: true },
                    });
                    const { notificationService } = await import("../services/notification.js");
                    await notificationService.send(recipient.pushToken, `${senderName?.firstName || "New Message"} sent a message`, content || (fileUrl ? "Sent a file" : "Sent a message"), { url: `/chat/${senderId}` });
                }
            }
            catch (err) {
                console.error("Failed to send push:", err);
            }
        }
        res.json(savedMsg);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to send" });
    }
});
// 2.5 STATUS UPDATE (Read Receipts / Delivery)
router.post("/status", async (req, res) => {
    const { messageIds, conversationId, userId, status } = req.body;
    // userId = who is READING the messages (receiver)
    if (!userId || !status)
        return res.status(400).json({ error: "Missing fields" });
    try {
        let targetIds = messageIds;
        // If conversationId provided, find unread messages to update
        if (conversationId && !targetIds) {
            // Find all messages FROM partner TO me that are NOT read
            // conversationId = partnerId
            const unread = await db.query.messages.findMany({
                where: and(eq(messages.senderId, conversationId), eq(messages.receiverId, userId), eq(messages.status, "sent") // or delivered
                ),
                columns: { id: true, senderId: true },
            });
            targetIds = unread.map((m) => m.id);
        }
        if (!targetIds || targetIds.length === 0) {
            return res.json({ success: true, count: 0 });
        }
        // Update DB
        await db
            .update(messages)
            .set({ status: status }) // 'delivered' or 'read'
            .where(sql `id IN ${targetIds}`); // Simplify
        // Find the sender to notify (only need to notify the SENDER of these messages)
        // Assuming all updated messages belong to same sender if conversationId is used
        if (conversationId) {
            const partnerId = conversationId;
            await pusher.trigger(`user-${partnerId}`, "message-status-update", {
                messageIds: targetIds,
                status: status,
                readerId: userId,
            });
        }
        else {
            // If random IDs, notify senders
            // For simplicity, handle per-conversation usually
        }
        res.json({ success: true, count: targetIds.length });
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ error: "Failed to update status" });
    }
});
// 3. TYPING INDICATOR
router.post("/typing", async (req, res) => {
    const { senderId, receiverId } = req.body;
    if (!senderId || !receiverId)
        return res.status(400).json({ error: "Missing IDs" });
    try {
        // Update Online Status
        const { onlineUsers } = await import("../store.js");
        onlineUsers.set(senderId, Date.now());
        // Trigger 'typing' event on receiver's channel
        await pusher.trigger(`user-${receiverId}`, "typing", { senderId });
        res.json({ success: true });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to send typing event" });
    }
});
// 4. DELETE MESSAGE
router.post("/delete", async (req, res) => {
    const { messageIds, userId, type } = req.body; // type: 'me' | 'everyone'
    if (!messageIds || !userId || !type) {
        return res.status(400).json({ error: "Missing required fields" });
    }
    try {
        const ids = Array.isArray(messageIds) ? messageIds : [messageIds];
        // Fetch messages to verify ownership
        const targetMessages = await db
            .select()
            .from(messages)
            .where(function (fields) {
            // We can't use 'inArray' easily with dynamic array in Drizzle without importing 'inArray'
            // Instead we can map or iterate. For simplicity let's use raw SQL or loop if array is small.
            // Or just update directly with checking senderId.
            return sql `${fields.id} IN ${ids} AND (${fields.senderId} = ${userId} OR ${fields.receiverId} = ${userId})`;
        });
        // In a real app we'd batch this. For now, loop or custom query.
        for (const id of ids) {
            const msg = await db.query.messages.findFirst({
                where: eq(messages.id, id),
            });
            if (!msg)
                continue;
            const isSender = msg.senderId === userId;
            if (type === "everyone") {
                if (!isSender)
                    continue; // Only sender can delete for everyone
                await db
                    .update(messages)
                    .set({ isDeletedEveryone: true })
                    .where(eq(messages.id, id));
                // Trigger Event
                await pusher.trigger(`user-${msg.receiverId}`, "message-deleted", {
                    messageIds: ids,
                    type: "everyone",
                });
            }
            else {
                // Delete for ME
                if (isSender) {
                    await db
                        .update(messages)
                        .set({ deletedForSender: true })
                        .where(eq(messages.id, id));
                }
                else {
                    await db
                        .update(messages)
                        .set({ deletedForReceiver: true })
                        .where(eq(messages.id, id));
                }
            }
        }
        res.json({ success: true });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to delete" });
    }
});
// 5. REACT TO MESSAGE
router.post("/react", async (req, res) => {
    const { messageId, userId, emoji } = req.body;
    if (!messageId || !userId || !emoji) {
        return res.status(400).json({ error: "Missing fields" });
    }
    try {
        const msg = await db.query.messages.findFirst({
            where: eq(messages.id, messageId),
        });
        if (!msg)
            return res.status(404).json({ error: "Message not found" });
        // Handle JSON Array
        let currentReactions = msg.reactions || [];
        // Check if user already reacted
        const index = currentReactions.findIndex((r) => r.userId === userId);
        if (index > -1) {
            // If same emoji, remove it (toggle off). If different, update it.
            if (currentReactions[index] && currentReactions[index].emoji === emoji) {
                currentReactions.splice(index, 1);
            }
            else if (currentReactions[index]) {
                currentReactions[index].emoji = emoji;
            }
        }
        else {
            // Add new reaction
            currentReactions.push({ userId, emoji });
        }
        // Update DB
        await db
            .update(messages)
            .set({ reactions: currentReactions })
            .where(eq(messages.id, messageId));
        // Trigger Pusher
        const partnerId = msg.senderId === userId ? msg.receiverId : msg.senderId;
        await pusher.trigger(`user-${partnerId}`, "message-reaction", {
            messageId,
            reactions: currentReactions,
        });
        res.json({ success: true, reactions: currentReactions });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to react" });
    }
});
export default router;
//# sourceMappingURL=chat.js.map