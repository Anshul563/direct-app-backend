import { Router } from "express";
import { db } from "../db/index.js";
import { calls, users } from "../db/schema.js";
import { eq, or, desc, and } from "drizzle-orm";
const router = Router();
// GET /calls - Fetch call history for current user
router.get("/", async (req, res) => {
    const userId = req.query.userId; // Passed from frontend for now (should be auth middleware)
    if (!userId) {
        return res.status(400).json({ error: "User ID required" });
    }
    try {
        const history = await db.query.calls.findMany({
            where: or(eq(calls.callerId, Number(userId)), eq(calls.receiverId, Number(userId))),
            orderBy: [desc(calls.createdAt)],
            with: {
                caller: {
                    columns: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        avatarUrl: true,
                    },
                },
                receiver: {
                    columns: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        avatarUrl: true,
                    },
                },
            },
        });
        res.json(history);
    }
    catch (error) {
        console.error("Error fetching calls:", error);
        res.status(500).json({ error: "Failed to fetch call history" });
    }
});
export default router;
//# sourceMappingURL=calls.js.map