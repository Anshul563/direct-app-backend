import { Router } from "express";
import { db } from "../db/index.js";
import { groups, groupMembers, users, messages } from "../db/schema.js";
import { eq, and, desc, inArray } from "drizzle-orm";
import { onlineUsers } from "../store.js"; // Import store
const router = Router();
// 1. CREATE GROUP
router.post("/create", async (req, res) => {
    const { name, userIds, adminId } = req.body; // userIds = [id1, id2] excluding admin
    if (!name || !adminId) {
        return res.status(400).json({ error: "Missing fields" });
    }
    try {
        // A. Create Group
        const [newGroup] = await db
            .insert(groups)
            .values({
            name,
            avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random`,
        })
            .returning();
        if (!newGroup)
            return res.status(500).json({ error: "Failed to create group" });
        // B. Add Admin
        await db.insert(groupMembers).values({
            userId: adminId,
            groupId: newGroup.id,
            role: "admin",
        });
        // C. Add Members
        if (userIds && userIds.length > 0) {
            const memberValues = userIds.map((uid) => ({
                userId: uid,
                groupId: newGroup.id,
                role: "member",
            }));
            await db.insert(groupMembers).values(memberValues);
        }
        res.json(newGroup);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to create group" });
    }
});
// 2. GET USER GROUPS
router.get("/list", async (req, res) => {
    const { userId } = req.query;
    if (!userId)
        return res.status(400).json({ error: "Missing userId" });
    try {
        const { sql } = await import("drizzle-orm");
        const results = await db.execute(sql `
        SELECT 
           g.*,
           gm.last_read_at,
           gm.is_muted,
           (
             SELECT json_build_object('content', m.content, 'created_at', m.created_at, 'type', m.type, 'sender_id', m.sender_id)
             FROM messages m
             WHERE m.group_id = g.id
             ORDER BY m.created_at DESC
             LIMIT 1
           ) as last_message,
           (
             SELECT COUNT(*)::int
             FROM messages m2
             WHERE m2.group_id = g.id
             AND m2.created_at > COALESCE(gm.last_read_at, '1970-01-01'::timestamp)
           ) as unread_count
        FROM groups g
        JOIN group_members gm ON gm.group_id = g.id
        WHERE gm.user_id = ${Number(userId)}
        ORDER BY (
            SELECT m3.created_at 
            FROM messages m3 
            WHERE m3.group_id = g.id 
            ORDER BY m3.created_at DESC 
            LIMIT 1
        ) DESC NULLS LAST
    `);
        res.json(results.rows);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch groups" });
    }
});
// ... GET /:id details remains ...
// 2.5 MARK GROUP AS READ
router.post("/:id/read", async (req, res) => {
    const { userId } = req.body;
    const { id } = req.params;
    if (!userId)
        return res.status(400).json({ error: "Missing userId" });
    try {
        await db
            .update(groupMembers)
            .set({ lastReadAt: new Date() })
            .where(and(eq(groupMembers.groupId, Number(id)), eq(groupMembers.userId, userId)));
        res.json({ success: true });
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ error: "Failed to mark read" });
    }
});
// 3. GET GROUP DETAILS (Members & Info)
router.get("/:id", async (req, res) => {
    const { id } = req.params;
    try {
        const group = await db.query.groups.findFirst({
            where: eq(groups.id, Number(id)),
            with: {
                members: {
                    with: {
                        user: {
                            columns: {
                                id: true,
                                firstName: true,
                                lastName: true,
                                avatarUrl: true,
                                username: true,
                            },
                        },
                    },
                },
            },
        });
        if (!group)
            return res.status(404).json({ error: "Group not found" });
        // Attach Online Status
        const membersWithStatus = group.members.map((m) => {
            const lastSeen = onlineUsers.get(m.user.id);
            const isOnline = lastSeen && Date.now() - lastSeen < 60000; // Online if active in last 1m
            return {
                ...m,
                user: {
                    ...m.user,
                    isOnline: !!isOnline,
                    lastSeen: lastSeen || null,
                },
            };
        });
        res.json({ ...group, members: membersWithStatus });
    }
    catch (error) {
        res.status(500).json({ error: "Failed to fetch group" });
    }
});
// 4. ADD MEMBERS
router.post("/:id/members", async (req, res) => {
    const { id } = req.params;
    const { userIds, adminId } = req.body; // Array of IDs, plus Admin ID
    try {
        const memberValues = userIds.map((uid) => ({
            userId: uid,
            groupId: Number(id),
            role: "member",
        }));
        await db.insert(groupMembers).values(memberValues);
        // Fetch details for system message
        const usersAdded = await db.query.users.findMany({
            where: inArray(users.id, userIds),
            columns: { firstName: true, lastName: true, username: true },
        });
        const admin = await db.query.users.findFirst({
            where: eq(users.id, adminId),
            columns: { firstName: true, lastName: true },
        });
        const addedNames = usersAdded
            .map((u) => u.firstName || u.username)
            .join(", ");
        const adminName = admin ? admin.firstName || "Admin" : "Admin";
        const content = `${addedNames} added by ${adminName} (Admin)`;
        const [sysMsg] = await db
            .insert(messages)
            .values({
            groupId: Number(id),
            content: content,
            senderId: adminId || userIds[0],
            type: "system",
        })
            .returning();
        // Trigger Pusher
        const { pusher } = await import("../lib/pusher.js");
        await pusher.trigger(`group-${id}`, "new-message", sysMsg);
        res.json({ success: true });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Failed to add members" });
    }
});
// 5. UPDATE SETTINGS
router.patch("/:id", async (req, res) => {
    const { id } = req.params;
    const updates = req.body;
    try {
        const [updated] = await db
            .update(groups)
            .set(updates)
            .where(eq(groups.id, Number(id)))
            .returning();
        res.json(updated);
    }
    catch (e) {
        res.status(500).json({ error: "Failed to update group" });
    }
});
// 6. PROMOTE MEMBER
router.post("/:id/promote", async (req, res) => {
    const { id } = req.params;
    const { userId } = req.body;
    try {
        await db
            .update(groupMembers)
            .set({ role: "admin" })
            .where(and(eq(groupMembers.groupId, Number(id)), eq(groupMembers.userId, userId)));
        res.json({ success: true });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Failed to promote" });
    }
});
// 7. KICK MEMBER
router.post("/:id/kick", async (req, res) => {
    const { id } = req.params;
    const { userId, adminId } = req.body; // target userId, and adminId
    try {
        // Info before delete
        const target = await db.query.users.findFirst({
            where: eq(users.id, userId),
            columns: { firstName: true, lastName: true, username: true },
        });
        const admin = await db.query.users.findFirst({
            where: eq(users.id, adminId),
            columns: { firstName: true, lastName: true },
        });
        await db
            .delete(groupMembers)
            .where(and(eq(groupMembers.groupId, Number(id)), eq(groupMembers.userId, userId)));
        // System Message
        const targetName = target ? target.firstName || target.username : "Member";
        const adminName = admin ? admin.firstName || "Admin" : "Admin";
        const content = `${targetName} removed by ${adminName} (Admin)`;
        const [sysMsg] = await db
            .insert(messages)
            .values({
            groupId: Number(id),
            content,
            senderId: adminId,
            type: "system",
        })
            .returning();
        const { pusher } = await import("../lib/pusher.js");
        await pusher.trigger(`group-${id}`, "new-message", sysMsg);
        res.json({ success: true });
    }
    catch (e) {
        console.log(e);
        res.status(500).json({ error: "Failed to kick" });
    }
});
// 8. LEAVE GROUP
router.post("/:id/leave", async (req, res) => {
    const { id } = req.params;
    const { userId } = req.body;
    try {
        const user = await db.query.users.findFirst({
            where: eq(users.id, userId),
            columns: { firstName: true, lastName: true, username: true },
        });
        await db
            .delete(groupMembers)
            .where(and(eq(groupMembers.groupId, Number(id)), eq(groupMembers.userId, userId)));
        const name = user ? user.firstName || user.username : "Member";
        const content = `${name} left the group`;
        const [sysMsg] = await db
            .insert(messages)
            .values({
            groupId: Number(id),
            content,
            senderId: userId,
            type: "system",
        })
            .returning();
        const { pusher } = await import("../lib/pusher.js");
        await pusher.trigger(`group-${id}`, "new-message", sysMsg);
        res.json({ success: true });
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ error: "Failed to leave group" });
    }
});
// 9. MUTE GROUP
router.post("/:id/mute", async (req, res) => {
    const { id } = req.params;
    const { userId } = req.body;
    try {
        await db
            .update(groupMembers)
            .set({ isMuted: true })
            .where(and(eq(groupMembers.groupId, Number(id)), eq(groupMembers.userId, userId)));
        res.json({ success: true });
    }
    catch (e) {
        res.status(500).json({ error: "Failed" });
    }
});
// 10. UNMUTE GROUP
router.post("/:id/unmute", async (req, res) => {
    const { id } = req.params;
    const { userId } = req.body;
    try {
        await db
            .update(groupMembers)
            .set({ isMuted: false })
            .where(and(eq(groupMembers.groupId, Number(id)), eq(groupMembers.userId, userId)));
        res.json({ success: true });
    }
    catch (e) {
        res.status(500).json({ error: "Failed" });
    }
});
export default router;
//# sourceMappingURL=groups.js.map