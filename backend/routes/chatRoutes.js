import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { INTERNAL_CHAT_ROLES } from "../utils/chatHelpers.js";
import {
    getChatUsers,
    getManagerDirectory,
    getOrCreateDirectConversation,
    getMyConversations,
    getUnreadCount,
    markAsRead,
    getConversationById,
    createGroupConversation,
    updateGroupConversation,
    addGroupMembers,
    removeGroupMember,
    leaveGroupConversation,
    getMessages,
    sendMessage,
    editMessage,
    deleteMessage,
} from "../controllers/chatController.js";

const router = express.Router();

// Every chat route requires authentication and blocks candidate accounts
router.use(protect, authorize(...INTERNAL_CHAT_ROLES));

router.get("/users", getChatUsers);
router.get("/managers", authorize("department_manager"), getManagerDirectory);
router.get("/unread-count", getUnreadCount);
router.get("/conversations", getMyConversations);
router.get("/conversations/:id", getConversationById);
router.post("/conversations/direct", getOrCreateDirectConversation);
router.post("/conversations/group", createGroupConversation);
router.patch("/conversations/:id", updateGroupConversation);
router.post("/conversations/:id/members", addGroupMembers);
router.delete("/conversations/:id/members/:memberId", removeGroupMember);
router.post("/conversations/:id/leave", leaveGroupConversation);
router.post("/conversations/:id/read", markAsRead);
router.get("/conversations/:id/messages", getMessages);
router.post("/conversations/:id/messages", sendMessage);
router.patch("/messages/:messageId", editMessage);
router.delete("/messages/:messageId", deleteMessage);

export default router;
