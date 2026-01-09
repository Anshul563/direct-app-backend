// src/index.ts
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/user.js";
import chatRoutes from "./routes/chat.js";
dotenv.config();
const app = express();
const PORT = process.env.PORT || 3000;
// Middleware
app.use(cors()); // Allow requests from anywhere
app.use(express.json()); // Parse JSON bodies (for POST requests)
// Simple Health Check Route
app.get("/", (req, res) => {
    res.send("Direct Backend is Running 🚀");
});
import uploadRoutes from "./routes/upload.js";
import agoraRoutes from "./routes/agora.js";
import callsRoutes from "./routes/calls.js";
import groupsRoutes from "./routes/groups.js";
app.use("/auth", authRoutes);
app.use("/user", userRoutes);
app.use("/chat", chatRoutes);
app.use("/agora", agoraRoutes);
app.use("/calls", callsRoutes);
app.use("/groups", groupsRoutes);
app.use("/", uploadRoutes);
// app.use('/auth', authRoutes);
// app.use('/chat', chatRoutes);
// Start Server
app.listen(PORT, () => {
    console.log(`✅ Server is running on http://localhost:${PORT}`);
});
//# sourceMappingURL=index.js.map