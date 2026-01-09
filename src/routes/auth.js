import { Router } from "express";
import fs from "fs";
import path from "path";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
const router = Router();
const JWT_SECRET = process.env.JWT_SECRET;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_WEB_CLIENT_ID; // From Google Cloud Console
const client = new OAuth2Client(GOOGLE_CLIENT_ID);
const logToFile = (message) => {
    const logPath = path.join(process.cwd(), "auth_logs.txt");
    const timestamp = new Date().toISOString();
    fs.appendFileSync(logPath, `${timestamp}: ${message}\n`);
};
// Helper to generate Token
const generateToken = (userId) => {
    return jwt.sign({ userId }, JWT_SECRET, { expiresIn: "7d" });
};
// 1. GOOGLE LOGIN
router.post("/google", async (req, res) => {
    const { idToken } = req.body;
    try {
        // Ensure Google Client ID is configured
        if (!GOOGLE_CLIENT_ID) {
            return res
                .status(500)
                .json({ error: "Google authentication not configured" });
        }
        // Verify Token with Google
        const ticket = await client.verifyIdToken({
            idToken,
            audience: GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();
        if (!payload || !payload.email)
            return res.status(400).json({ error: "Invalid Google Token" });
        const { email, sub: googleId, given_name, family_name, picture } = payload;
        // Check if user exists
        let user = await db.query.users.findFirst({
            where: eq(users.email, email),
        });
        if (!user) {
            // CREATE NEW GOOGLE USER
            const [newUser] = await db
                .insert(users)
                .values({
                email,
                googleId,
                firstName: given_name,
                lastName: family_name,
                avatarUrl: picture, // Save Google Pic
                isOnboardingCompleted: false, // TRIGGER ONBOARDING
            })
                .returning();
            user = newUser;
        }
        // Ensure user exists before generating token
        if (!user) {
            return res
                .status(500)
                .json({ error: "Failed to create or retrieve user" });
        }
        const token = generateToken(user.id);
        res.json({ token, user });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Google Auth Failed" });
    }
});
// 2. EMAIL REGISTER (Step 1 of your flow)
router.post("/register", async (req, res) => {
    const { email, password } = req.body;
    try {
        const existingUser = await db.query.users.findFirst({
            where: eq(users.email, email),
        });
        if (existingUser)
            return res.status(400).json({ error: "Email already exists" });
        const hashedPassword = await bcrypt.hash(password, 10);
        const [newUser] = await db
            .insert(users)
            .values({
            email,
            password: hashedPassword,
            isOnboardingCompleted: false, // TRIGGER ONBOARDING
        })
            .returning();
        // Ensure user was created successfully
        if (!newUser) {
            return res.status(500).json({ error: "Failed to create user" });
        }
        const token = generateToken(newUser.id);
        res.json({ token, user: newUser });
    }
    catch (error) {
        res.status(500).json({ error: "Registration failed" });
    }
});
// 3. EMAIL LOGIN
router.post("/login", async (req, res) => {
    const { email, password } = req.body;
    logToFile(`Login attempt for: ${email}`);
    try {
        const user = await db.query.users.findFirst({
            where: eq(users.email, email),
        });
        if (!user) {
            logToFile("User not found");
            return res.status(400).json({ error: "Invalid credentials" });
        }
        if (!user.password) {
            logToFile("User has no password set (likely a Google user)");
            return res.status(400).json({ error: "Invalid credentials" });
        }
        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            logToFile("Password mismatch");
            return res.status(400).json({ error: "Invalid credentials" });
        }
        logToFile(`Login successful for user ID: ${user.id}`);
        const token = generateToken(user.id);
        res.json({ token, user });
    }
    catch (error) {
        logToFile(`Login error: ${error.message}`);
        console.error("Login error:", error);
        res.status(500).json({ error: "Login failed" });
    }
});
export default router;
//# sourceMappingURL=auth.js.map