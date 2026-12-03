import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import Conversation from "../models/Conversation.js";
import User from "../models/User.js";
import {
    createAndBroadcastMessage,
    markConversationAsRead,
    verifyConversationMember,
} from "../utils/chatHelpers.js";

// Track active socket IDs per userId so multi-tab users stay online accurately
const onlineUsers = new Map();

const extractCookieToken = (cookieHeader = "") => {
    const cookies = cookieHeader.split(";").map((part) => part.trim());
    const tokenCookie = cookies.find((part) => part.startsWith("token="));
    if (!tokenCookie) return null;
    return decodeURIComponent(tokenCookie.slice("token=".length));
};

const extractSocketToken = (socket) => {
    if (socket.handshake.auth?.token) {
        return socket.handshake.auth.token;
    }

    const authHeader = socket.handshake.headers?.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        return authHeader.split(" ")[1];
    }

    return extractCookieToken(socket.handshake.headers?.cookie);
};

export const initChatSocket = (httpServer, originCheck) => {
    const isAllowed = typeof originCheck === "function"
        ? originCheck
        : (origin) => !origin || originCheck.has(origin);

    const io = new Server(httpServer, {
        cors: {
            origin(origin, callback) {
                if (isAllowed(origin)) {
                    return callback(null, true);
                }
                return callback(new Error("CORS origin not allowed"));
            },
            credentials: true,
        },
    });

    // Authenticate every Socket.IO connection using the existing JWT setup
    io.use(async (socket, next) => {
        try {
            const token = extractSocketToken(socket);
            if (!token) {
                return next(new Error("Authentication required"));
            }

            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const user = await User.findById(decoded.id);

            if (!user) {
                return next(new Error("User belonging to this token no longer exists"));
            }

            if (!user.isActive) {
                return next(new Error("Your account is inactive"));
            }

            if (user.role === "candidate") {
                return next(new Error("Candidates do not have access to internal chat"));
            }

            socket.user = user;
            return next();
        } catch (error) {
            if (error.name === "TokenExpiredError") {
                return next(new Error("Your session has expired"));
            }
            return next(new Error("Invalid authentication token"));
        }
    });

    io.on("connection", async (socket) => {
        const userId = socket.user._id.toString();
        socket.join(`user:${userId}`);

        // Track online presence
        let userSockets = onlineUsers.get(userId);
        const wasOffline = !userSockets || userSockets.size === 0;
        if (!userSockets) {
            userSockets = new Set();
            onlineUsers.set(userId, userSockets);
        }
        userSockets.add(socket.id);

        if (wasOffline) {
            io.emit("chat:presence", { userId, isOnline: true });
        }

        // Join all existing conversation rooms for this user
        try {
            const conversations = await Conversation.find({
                members: socket.user._id,
                ...(socket.user.role === "department_manager" ? {} : { isManagerOnly: { $ne: true } }),
            })
                .select("_id")
                .lean();
            for (const conv of conversations) {
                try {
                    await verifyConversationMember(conv._id, socket.user._id);
                    socket.join(`conversation:${conv._id}`);
                } catch (error) {
                    if (error.status !== 403 && error.status !== 404) {
                        console.error("Could not validate a chat conversation for socket room access:", error.message);
                    }
                }
            }
        } catch (error) {
            console.error("Could not load chat conversations for socket room access:", error.message);
        }

        socket.emit("chat:connected", {
            userId,
            role: socket.user.role,
        });
        socket.emit("chat:online_users", {
            userIds: [...onlineUsers.keys()],
        });

        socket.on("chat:join", async (conversationId, ack) => {
            try {
                await verifyConversationMember(conversationId, socket.user._id);
                socket.join(`conversation:${conversationId}`);
                if (typeof ack === "function") ack({ ok: true, conversationId });
            } catch (error) {
                if (typeof ack === "function") {
                    ack({ ok: false, message: error.message || "Unable to join conversation" });
                }
            }
        });

        socket.on("chat:leave", (conversationId) => {
            if (conversationId) {
                socket.leave(`conversation:${conversationId}`);
            }
        });

        socket.on("chat:send", async (payload = {}, ack) => {
            try {
                const message = await createAndBroadcastMessage({
                    io,
                    conversationId: payload.conversationId,
                    senderId: socket.user._id,
                    content: payload.content,
                    replyTo: payload.replyTo,
                });
                if (typeof ack === "function") ack({ ok: true, message });
            } catch (error) {
                if (typeof ack === "function") {
                    ack({ ok: false, message: error.message || "Failed to send message" });
                }
            }
        });

        socket.on("chat:read", async (conversationId, ack) => {
            try {
                const updatedCount = await markConversationAsRead({
                    io,
                    conversationId,
                    userId: socket.user._id,
                });
                if (typeof ack === "function") ack({ ok: true, updatedCount });
            } catch (error) {
                if (typeof ack === "function") {
                    ack({ ok: false, message: error.message || "Failed to mark as read" });
                }
            }
        });

        socket.on("chat:typing", async (conversationId) => {
            if (conversationId && socket.rooms.has(`conversation:${conversationId}`)) {
                try {
                    await verifyConversationMember(conversationId, socket.user._id);
                    socket.to(`conversation:${conversationId}`).emit("chat:typing", {
                        conversationId: String(conversationId),
                        user: {
                            _id: userId,
                            firstName: socket.user.firstName,
                            lastName: socket.user.lastName,
                        },
                    });
                } catch (error) {
                    socket.leave(`conversation:${conversationId}`);
                    socket.emit("chat:error", {
                        message: error.status ? error.message : "Unable to validate chat access",
                    });
                }
            }
        });

        socket.on("chat:stop_typing", async (conversationId) => {
            if (conversationId && socket.rooms.has(`conversation:${conversationId}`)) {
                try {
                    await verifyConversationMember(conversationId, socket.user._id);
                    socket.to(`conversation:${conversationId}`).emit("chat:stop_typing", {
                        conversationId: String(conversationId),
                        userId,
                    });
                } catch (error) {
                    socket.leave(`conversation:${conversationId}`);
                    socket.emit("chat:error", {
                        message: error.status ? error.message : "Unable to validate chat access",
                    });
                }
            }
        });

        socket.on("disconnect", () => {
            const sockets = onlineUsers.get(userId);
            if (!sockets) return;
            sockets.delete(socket.id);
            if (sockets.size === 0) {
                onlineUsers.delete(userId);
                io.emit("chat:presence", { userId, isOnline: false });
            }
        });
    });

    return io;
};
