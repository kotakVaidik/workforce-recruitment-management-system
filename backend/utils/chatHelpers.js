import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import Message from "../models/Message.js";
import User from "../models/User.js";

export const INTERNAL_CHAT_ROLES = [
    "super_admin",
    "hr_manager",
    "recruiter",
    "department_manager",
    "employee",
];

export const CROSS_DEPARTMENT_ROLES = ["super_admin", "hr_manager"];

export const isCrossDepartmentAuthorized = (user) =>
    Boolean(user && CROSS_DEPARTMENT_ROLES.includes(user.role));

export const buildDirectKey = (userIdA, userIdB) =>
    [String(userIdA), String(userIdB)].sort().join("_");

export const createHttpError = (status, message) => {
    const error = new Error(message);
    error.status = status;
    return error;
};

/**
 * Returns all Department IDs (as strings) a user belongs to
 * either as an Employee or as a Department Manager.
 */
export const getUserDepartmentIds = async (userId) => {
    const [employee, managedDepartments] = await Promise.all([
        Employee.findOne({ user: userId }).select("department").lean(),
        Department.find({ manager: userId }).select("_id").lean(),
    ]);

    const deptIds = new Set();
    if (employee?.department) {
        deptIds.add(String(employee.department));
    }
    for (const dept of managedDepartments) {
        deptIds.add(String(dept._id));
    }
    return [...deptIds];
};

/**
 * Returns the shared department ID (if any) between two sets of department IDs.
 */
export const findSharedDepartmentId = (deptIdsA, deptIdsB) => {
    const setB = new Set(deptIdsB);
    return deptIdsA.find((id) => setB.has(id)) || null;
};

/**
 * Checks whether two internal users are allowed to start/use a direct chat.
 * Returns { allowed, sharedDepartmentId, isCrossDepartment, reason }.
 */
export const canUsersDirectChat = async (userA, userB) => {
    if (!userA || !userB) {
        return { allowed: false, reason: "User not found" };
    }
    if (!INTERNAL_CHAT_ROLES.includes(userA.role) || !INTERNAL_CHAT_ROLES.includes(userB.role)) {
        return { allowed: false, reason: "Candidates cannot access internal chat" };
    }
    if (!userA.isActive || !userB.isActive) {
        return { allowed: false, reason: "Inactive users cannot participate in chat" };
    }
    if (String(userA._id) === String(userB._id)) {
        return { allowed: false, reason: "You cannot start a direct conversation with yourself" };
    }

    const [deptsA, deptsB] = await Promise.all([
        getUserDepartmentIds(userA._id),
        getUserDepartmentIds(userB._id),
    ]);

    const sharedDepartmentId = findSharedDepartmentId(deptsA, deptsB);
    if (sharedDepartmentId) {
        return { allowed: true, sharedDepartmentId, isCrossDepartment: false };
    }

    if (userA.role === "department_manager" && userB.role === "department_manager") {
        return {
            allowed: true,
            sharedDepartmentId: null,
            isCrossDepartment: true,
            isManagerOnly: true,
        };
    }

    if (isCrossDepartmentAuthorized(userA) || isCrossDepartmentAuthorized(userB)) {
        return { allowed: true, sharedDepartmentId: null, isCrossDepartment: true };
    }

    return {
        allowed: false,
        reason: "Direct messaging is restricted to members of the same department",
    };
};

export const isUserInDepartment = async (userId, departmentId) => {
    const deptIds = await getUserDepartmentIds(userId);
    return deptIds.includes(String(departmentId));
};

export const verifyGroupAdmin = (conversation, userId) => {
    if (conversation.type !== "group") {
        throw createHttpError(400, "This action is only available for group conversations");
    }
    const isAdmin = conversation.admins.some(
        (adminId) => String(adminId) === String(userId)
    );
    if (!isAdmin) {
        throw createHttpError(403, "Only group administrators can perform this action");
    }
};

/**
 * Loads a conversation and verifies that userId is a current member.
 */
export const verifyConversationMember = async (conversationId, userId) => {
    if (!mongoose.isValidObjectId(conversationId)) {
        throw createHttpError(400, "Invalid conversation ID");
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
        throw createHttpError(404, "Conversation not found");
    }

    const isMember = conversation.members.some(
        (memberId) => String(memberId) === String(userId)
    );
    if (!isMember) {
        throw createHttpError(403, "You are not a member of this conversation");
    }

    if (conversation.isManagerOnly) {
        const user = await User.findOne({
            _id: userId,
            role: "department_manager",
            isActive: true,
        }).select("_id");
        if (!user) {
            throw createHttpError(403, "Only active Department Managers can access this conversation");
        }
    }

    if (conversation.type === "direct") {
        if (conversation.members.length !== 2) {
            throw createHttpError(403, "This direct conversation does not have a valid member list");
        }
        const otherMemberId = conversation.members.find(
            (memberId) => String(memberId) !== String(userId)
        );
        if (!otherMemberId) {
            throw createHttpError(403, "This direct conversation does not have a valid second member");
        }
        const [user, otherUser] = await Promise.all([
            User.findById(userId).select("role isActive"),
            User.findById(otherMemberId).select("role isActive"),
        ]);
        const access = await canUsersDirectChat(user, otherUser);
        if (!access.allowed) {
            throw createHttpError(403, access.reason || "Direct conversation access is no longer authorized");
        }
        if (conversation.isManagerOnly
            && (user?.role !== "department_manager" || otherUser?.role !== "department_manager")) {
            throw createHttpError(403, "Only Department Managers can access this conversation");
        }
    }

    return conversation;
};

export const populateMessageQuery = (query) =>
    query
        .populate("sender", "firstName lastName email role")
        .populate({
            path: "replyTo",
            select: "content sender deletedAt createdAt",
            populate: { path: "sender", select: "firstName lastName role" },
        });

/**
 * Validates, saves a message to MongoDB, updates conversation.lastMessage,
 * and broadcasts the saved message to the conversation room and member rooms.
 */
export const createAndBroadcastMessage = async ({
    io,
    conversationId,
    senderId,
    content,
    replyTo,
}) => {
    const trimmed = typeof content === "string" ? content.trim() : "";
    if (!trimmed) {
        throw createHttpError(400, "Message content cannot be empty");
    }
    if (trimmed.length > 4000) {
        throw createHttpError(400, "Message content must be 4000 characters or fewer");
    }

    const conversation = await verifyConversationMember(conversationId, senderId);

    let replyToId = null;
    if (replyTo) {
        if (!mongoose.isValidObjectId(replyTo)) {
            throw createHttpError(400, "Invalid replyTo message ID");
        }
        const targetMessage = await Message.findOne({
            _id: replyTo,
            conversation: conversation._id,
        });
        if (!targetMessage) {
            throw createHttpError(404, "Replied message not found in this conversation");
        }
        replyToId = targetMessage._id;
    }

    const created = await Message.create({
        conversation: conversation._id,
        sender: senderId,
        content: trimmed,
        replyTo: replyToId,
        readBy: [{ user: senderId, readAt: new Date() }],
    });

    conversation.lastMessage = created._id;
    await conversation.save();

    const message = await populateMessageQuery(Message.findById(created._id));

    if (io) {
        io.to(`conversation:${conversation._id}`).emit("chat:message", { message });
        for (const memberId of conversation.members) {
            io.to(`user:${memberId}`).emit("chat:conversation_updated", {
                conversationId: String(conversation._id),
                lastMessage: message,
            });
        }
    }

    return message;
};

/**
 * Marks all unread messages from other users in a conversation as read by userId,
 * then broadcasts a read-receipt event to the conversation room.
 */
export const markConversationAsRead = async ({ io, conversationId, userId }) => {
    await verifyConversationMember(conversationId, userId);
    const now = new Date();

    const result = await Message.updateMany(
        {
            conversation: conversationId,
            sender: { $ne: userId },
            deletedAt: null,
            "readBy.user": { $ne: userId },
        },
        {
            $addToSet: {
                readBy: { user: userId, readAt: now },
            },
        }
    );

    if (result.modifiedCount > 0 && io) {
        io.to(`conversation:${conversationId}`).emit("chat:read", {
            conversationId: String(conversationId),
            userId: String(userId),
            readAt: now.toISOString(),
        });
    }

    return result.modifiedCount;
};
