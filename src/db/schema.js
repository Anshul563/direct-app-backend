// src/db/schema.ts
import { pgTable, serial, text, timestamp, integer, boolean, json, } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
// -----------------------------------------------------------------------------
// 1. Users Table
// -----------------------------------------------------------------------------
// 1. Users Table
// -----------------------------------------------------------------------------
export const users = pgTable("users", {
    id: serial("id").primaryKey(),
    email: text("email").notNull().unique(),
    password: text("password"), // Nullable (Google users won't have it)
    // Profile Fields
    username: text("username").unique(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    avatarUrl: text("avatar_url"),
    // Auth Provider
    googleId: text("google_id").unique(),
    // Notifications
    pushToken: text("push_token"),
    // Flow Control
    isOnboardingCompleted: boolean("is_onboarding_completed").default(false),
    // Critical: Use withTimezone: true for global app consistency
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});
// -----------------------------------------------------------------------------
// 2. Messages Table
// -----------------------------------------------------------------------------
export const messages = pgTable("messages", {
    id: serial("id").primaryKey(),
    content: text("content"), // The text message
    fileUrl: text("file_url"), // Cloudinary URL (image/video/audio)
    fileType: text("file_type"), // 'image', 'video', 'audio'
    type: text("type").default("text"), // 'text', 'image', 'call_log'
    // Foreign Keys
    senderId: integer("sender_id")
        .references(() => users.id)
        .notNull(),
    receiverId: integer("receiver_id").references(() => users.id), // Nullable for Group Messages
    groupId: integer("group_id").references(() => groups.id), // Nullable (only for groups)
    // Message Metadata
    read: boolean("read").default(false),
    status: text("status").default("sent"), // 'sent', 'delivered', 'read'
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    // Features: Deletion & Reactions
    deletedForSender: boolean("deleted_for_sender").default(false),
    deletedForReceiver: boolean("deleted_for_receiver").default(false),
    isDeletedEveryone: boolean("is_deleted_everyone").default(false),
    reactions: json("reactions")
        .$type()
        .default([]),
});
// -----------------------------------------------------------------------------
// 3. Calls Table
// -----------------------------------------------------------------------------
export const calls = pgTable("calls", {
    id: serial("id").primaryKey(),
    callerId: integer("caller_id")
        .references(() => users.id)
        .notNull(),
    receiverId: integer("receiver_id")
        .references(() => users.id)
        .notNull(),
    type: text("type").notNull(), // 'audio', 'video'
    status: text("status").notNull(), // 'missed', 'completed', 'rejected', 'ongoing'
    duration: integer("duration").default(0), // in seconds
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});
// -----------------------------------------------------------------------------
// 4. Groups Table
// -----------------------------------------------------------------------------
export const groups = pgTable("groups", {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    avatarUrl: text("avatar_url"),
    // Settings
    onlyAdminsCanPost: boolean("only_admins_can_post").default(false),
    hideMemberList: boolean("hide_member_list").default(false), // e.g. for large channels
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});
// -----------------------------------------------------------------------------
// 5. Group Members Table
// -----------------------------------------------------------------------------
export const groupMembers = pgTable("group_members", {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
        .references(() => users.id)
        .notNull(),
    groupId: integer("group_id")
        .references(() => groups.id)
        .notNull(),
    role: text("role").default("member"), // 'admin', 'member'
    isMuted: boolean("is_muted").default(false),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).defaultNow(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow(),
});
// -----------------------------------------------------------------------------
// 6. Block & Mute Tables (1-on-1)
// -----------------------------------------------------------------------------
export const blockedUsers = pgTable("blocked_users", {
    id: serial("id").primaryKey(),
    blockerId: integer("blocker_id")
        .references(() => users.id)
        .notNull(),
    blockedId: integer("blocked_id")
        .references(() => users.id)
        .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});
export const mutedUsers = pgTable("muted_users", {
    id: serial("id").primaryKey(),
    userId: integer("user_id") // The one who muted
        .references(() => users.id)
        .notNull(),
    mutedUserId: integer("muted_user_id")
        .references(() => users.id)
        .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});
// -----------------------------------------------------------------------------
// 6. Relationships
// -----------------------------------------------------------------------------
// Relationship: A User has many Sent Messages and many Received Messages
export const usersRelations = relations(users, ({ many }) => ({
    sentMessages: many(messages, { relationName: "sent_messages" }),
    receivedMessages: many(messages, { relationName: "received_messages" }),
    initiatedCalls: many(calls, { relationName: "initiated_calls" }),
    receivedCalls: many(calls, { relationName: "received_calls" }),
    groups: many(groupMembers), // Users belong to many groups
}));
// Relationship: A Message belongs to one Sender and one Receiver OR Group
export const messagesRelations = relations(messages, ({ one }) => ({
    sender: one(users, {
        fields: [messages.senderId],
        references: [users.id],
        relationName: "sent_messages",
    }),
    receiver: one(users, {
        fields: [messages.receiverId],
        references: [users.id],
        relationName: "received_messages",
    }),
    group: one(groups, {
        fields: [messages.groupId],
        references: [groups.id],
    }),
}));
export const callsRelations = relations(calls, ({ one }) => ({
    caller: one(users, {
        fields: [calls.callerId],
        references: [users.id],
        relationName: "initiated_calls",
    }),
    receiver: one(users, {
        fields: [calls.receiverId],
        references: [users.id],
        relationName: "received_calls",
    }),
}));
export const groupsRelations = relations(groups, ({ many }) => ({
    members: many(groupMembers),
    messages: many(messages),
}));
export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
    user: one(users, {
        fields: [groupMembers.userId],
        references: [users.id],
    }),
    group: one(groups, {
        fields: [groupMembers.groupId],
        references: [groups.id],
    }),
}));
//# sourceMappingURL=schema.js.map