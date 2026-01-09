import { Router } from "express";
import { db } from "../db/index.js";
import { users, blockedUsers, mutedUsers } from "../db/schema.js";
import { eq, ilike, ne, and } from "drizzle-orm";
const router = Router();
// 1. CHECK USERNAME AVAILABILITY
router.post("/check-username", async (req, res) => {
    const { username } = req.body;
    // specific check: don't allow empty
    if (!username || username.length < 3) {
        return res.json({ available: false, message: "Too short" });
    }
    const existing = await db.query.users.findFirst({
        where: eq(users.username, username),
    });
    if (existing) {
        return res.json({ available: false });
    }
    return res.json({ available: true });
});
// 1.5 UPDATE PUSH TOKEN
router.post("/push-token", async (req, res) => {
    const { userId, token } = req.body;
    if (!userId || !token) {
        return res.status(400).json({ error: "Missing fields" });
    }
    try {
        await db
            .update(users)
            .set({ pushToken: token })
            .where(eq(users.id, userId));
        res.json({ success: true });
    }
    catch (error) {
        console.error("Failed to update push token:", error);
        res.status(500).json({ error: "Failed to update token" });
    }
});
// 2. COMPLETE ONBOARDING (Save Profile)
router.post("/onboarding", async (req, res) => {
    const { userId, username, firstName, lastName, avatarUrl } = req.body;
    try {
        // Double check username uniqueness to be safe
        const existing = await db.query.users.findFirst({
            where: and(eq(users.username, username), ne(users.id, userId)),
        });
        if (existing)
            return res.status(400).json({ error: "Username taken" });
        // Update User
        const [updatedUser] = await db
            .update(users)
            .set({
            username,
            firstName,
            lastName,
            avatarUrl,
            isOnboardingCompleted: true, // MARK COMPLETE
        })
            .where(eq(users.id, userId))
            .returning();
        res.json({ success: true, user: updatedUser });
    }
    catch (error) {
        console.log(error);
        res.status(500).json({ error: "Update failed" });
    }
});
// 3. SEARCH USERS (For Messaging List)
router.get("/search", async (req, res) => {
    const { query } = req.query; // e.g., ?query=john
    if (!query || typeof query !== "string")
        return res.json([]);
    const results = await db.query.users.findMany({
        where: ilike(users.username, `%${query}%`), // Case-insensitive search
        columns: {
            id: true,
            username: true,
            avatarUrl: true,
            firstName: true,
            lastName: true,
        },
        limit: 10,
    });
    res.json(results);
});
// 7. GET BLOCKED USERS
router.get("/blocked", async (req, res) => {
    const { userId } = req.query;
    if (!userId)
        return res.status(400).json({ error: "Missing userId" });
    try {
        // Manual Join approach since relations are missing in schema export
        const results = await db
            .select({
            id: users.id,
            username: users.username,
            firstName: users.firstName,
            lastName: users.lastName,
            avatarUrl: users.avatarUrl,
        })
            .from(blockedUsers)
            .innerJoin(users, eq(blockedUsers.blockedId, users.id))
            .where(eq(blockedUsers.blockerId, Number(userId)));
        res.json(results);
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch blocked users" });
    }
});
// 4. GET USER BY ID
router.get("/:id", async (req, res) => {
    const { id } = req.params;
    if (isNaN(Number(id))) {
        return res.status(400).json({ error: "Invalid ID" });
    }
    try {
        const user = await db.query.users.findFirst({
            where: eq(users.id, Number(id)),
            columns: {
                id: true,
                username: true,
                firstName: true,
                lastName: true,
                avatarUrl: true,
            },
        });
        if (!user)
            return res.status(404).json({ error: "User not found" });
        // Check online status (simple timeout based)
        const { onlineUsers } = await import("../store.js");
        const lastSeen = onlineUsers.get(Number(id));
        const isOnline = lastSeen ? Date.now() - lastSeen < 5 * 60 * 1000 : false; // 5 mins
        res.json({ ...user, isOnline });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch user" });
    }
});
// 5. BLOCK USER
router.post("/block", async (req, res) => {
    const { userId, blockedId } = req.body;
    try {
        await db.insert(blockedUsers).values({
            blockerId: userId,
            blockedId: blockedId,
        });
        res.json({ success: true });
    }
    catch (e) {
        res.json({ success: true }); // Ignore dups
    }
});
// 6. UNBLOCK USER
router.post("/unblock", async (req, res) => {
    const { userId, blockedId } = req.body;
    try {
        await db
            .delete(blockedUsers)
            .where(and(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, blockedId)));
        res.json({ success: true });
    }
    catch (e) {
        res.status(500).json({ error: "Failed" });
    }
});
// 7. MUTE USER (1-on-1)
router.post("/mute", async (req, res) => {
    const { userId, mutedUserId } = req.body;
    try {
        await db.insert(mutedUsers).values({
            userId: userId,
            mutedUserId: mutedUserId,
        });
        res.json({ success: true });
    }
    catch (e) {
        res.json({ success: true });
    }
});
// 8. UNMUTE USER
router.post("/unmute", async (req, res) => {
    const { userId, mutedUserId } = req.body;
    try {
        await db
            .delete(mutedUsers)
            .where(and(eq(mutedUsers.userId, userId), eq(mutedUsers.mutedUserId, mutedUserId)));
        res.json({ success: true });
    }
    catch (e) {
        res.status(500).json({ error: "Failed" });
    }
});
// 9. SEARCH SETTINGS (My blocked/muted list)
router.get("/:id/settings", async (req, res) => {
    const { id } = req.params;
    try {
        const blocks = await db.query.blockedUsers.findMany({
            where: eq(blockedUsers.blockerId, Number(id)),
            with: {
            // @ts-ignore
            //  user: true // if relation existed
            },
        });
        const mutes = await db.query.mutedUsers.findMany({
            where: eq(mutedUsers.userId, Number(id)),
        });
        res.json({
            blocked: blocks.map((b) => b.blockedId),
            muted: mutes.map((m) => m.mutedUserId),
        });
    }
    catch (e) {
        console.error(e);
        res.status(500).json({ error: "Failed" });
    }
});
// 5. BLOCK USER
router.post("/block", async (req, res) => {
    const { userId, blockedId } = req.body;
    if (!userId || !blockedId) {
        return res.status(400).json({ error: "Missing fields" });
    }
    try {
        // Check if already blocked
        const existing = await db.query.blockedUsers.findFirst({
            where: and(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, blockedId)),
        });
        if (existing) {
            return res.json({ message: "User already blocked" });
        }
        await db.insert(blockedUsers).values({
            blockerId: userId,
            blockedId: blockedId,
        });
        res.json({ message: "User blocked successfully" });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to block user" });
    }
});
// 6. UNBLOCK USER
router.post("/unblock", async (req, res) => {
    const { userId, blockedId } = req.body;
    if (!userId || !blockedId) {
        return res.status(400).json({ error: "Missing fields" });
    }
    try {
        await db
            .delete(blockedUsers)
            .where(and(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, blockedId)));
        res.json({ message: "User unblocked successfully" });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to unblock user" });
    }
});
export default router;
//# sourceMappingURL=user.js.map