import mongoose from "mongoose";
import { z } from "zod";
import Conversation from "../models/Conversation.js";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";
import {
    INTERNAL_CHAT_ROLES,
    buildDirectKey,
    canUsersDirectChat,
    createAndBroadcastMessage,
    getUserDepartmentIds,
    isCrossDepartmentAuthorized,
    isUserInDepartment,
    markConversationAsRead,
    populateMessageQuery,
    verifyConversationMember,
    verifyGroupAdmin,
} from "../utils/chatHelpers.js";

const directConversationSchema = z.object({
    recipientId: z.string().min(1, "Recipient ID is required"),
});

const createGroupSchema = z.object({
    name: z.string().trim().min(1, "Group name is required").max(100),
    description: z.string().trim().max(500).optional(),
    memberIds: z.array(z.string().min(1)).default([]),
    departmentId: z.string().optional(),
    managerOnly: z.boolean().default(false),
});

const updateGroupSchema = z.object({
    name: z.string().trim().min(1, "Group name cannot be empty").max(100).optional(),
    description: z.string().trim().max(500).optional(),
});

const groupMembersSchema = z.object({
    memberIds: z.array(z.string().min(1)).min(1, "Select at least one member"),
});

const messageSchema = z.object({
    content: z.string().trim().min(1, "Message content cannot be empty").max(4000),
    replyTo: z.string().optional(),
});

const editMessageSchema = z.object({
    content: z.string().trim().min(1, "Message content cannot be empty").max(4000),
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const populateMessage = (query) =>
    query
        .populate("sender", "firstName lastName email role")
        .populate({
            path: "replyTo",
            select: "content sender deletedAt createdAt",
            populate: { path: "sender", select: "firstName lastName role" },
        });

const populateConversation = (query) =>
    query
        .populate("members", "firstName lastName email role isActive")
        .populate("admins", "firstName lastName email role")
        .populate("department", "name")
        .populate({
            path: "lastMessage",
            populate: { path: "sender", select: "firstName lastName role" },
        });

export const getChatUsers = async (req, res, next) => {
    try {
        const myDepts = await getUserDepartmentIds(req.user._id);
        const canCross = isCrossDepartmentAuthorized(req.user);

        let allowedUserIds = null;
        if (!canCross) {
            const [deptEmployees, deptDocs] = await Promise.all([
                myDepts.length
                    ? Employee.find({ department: { $in: myDepts } }).select("user").lean()
                    : [],
                myDepts.length
                    ? Department.find({ _id: { $in: myDepts } }).select("manager").lean()
                    : [],
            ]);

            const idSet = new Set();
            for (const emp of deptEmployees) {
                if (emp.user) idSet.add(String(emp.user));
            }
            for (const dept of deptDocs) {
                if (dept.manager) idSet.add(String(dept.manager));
            }
            allowedUserIds = [...idSet];
        }

        const userFilter = {
            _id: { $ne: req.user._id },
            isActive: true,
            role: { $in: INTERNAL_CHAT_ROLES },
        };

        if (!canCross) {
            const crossDepartmentRoles = ["super_admin", "hr_manager"];
            if (req.user.role === "department_manager") {
                crossDepartmentRoles.push("department_manager");
            }
            userFilter.$or = [
                { _id: { $in: allowedUserIds || [] } },
                { role: { $in: crossDepartmentRoles } },
            ];
        }

        const users = await User.find(userFilter)
            .select("firstName lastName email role")
            .sort({ firstName: 1, lastName: 1 })
            .lean();

        res.status(200).json({
            success: true,
            message: "Chat contacts retrieved successfully",
            data: { users },
        });
    } catch (error) {
        next(error);
    }
};

export const getManagerDirectory = async (req, res, next) => {
    try {
        if (req.user.role !== "department_manager") {
            return res.status(403).json({
                success: false,
                message: "Only Department Managers can access the Manager Directory",
                errors: [],
            });
        }

        const managers = await User.find({ role: "department_manager", isActive: true })
            .select("firstName lastName email")
            .sort({ firstName: 1, lastName: 1 })
            .lean();
        const managerIds = managers.map((manager) => manager._id);
        const departments = await Department.find({ manager: { $in: managerIds } })
            .select("name manager")
            .lean();
        const departmentByManager = new Map(
            departments.map((department) => [String(department.manager), department])
        );

        res.status(200).json({
            success: true,
            message: "Manager Directory retrieved successfully",
            data: {
                managers: managers.map((manager) => {
                    const department = departmentByManager.get(String(manager._id));
                    return {
                        ...manager,
                        designation: "Department Manager",
                        department: department
                            ? { _id: department._id, name: department.name }
                            : null,
                    };
                }),
            },
        });
    } catch (error) {
        next(error);
    }
};

export const getOrCreateDirectConversation = async (req, res, next) => {
    try {
        const { recipientId } = parseBody(directConversationSchema, req.body);

        if (!mongoose.isValidObjectId(recipientId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid recipient user ID",
                errors: [],
            });
        }

        const recipient = await User.findById(recipientId).select(
            "firstName lastName email role isActive"
        );
        const access = await canUsersDirectChat(req.user, recipient);
        if (!access.allowed) {
            return res.status(access.reason === "User not found" ? 404 : 403).json({
                success: false,
                message: access.reason,
                errors: [],
            });
        }

        const directKey = buildDirectKey(req.user._id, recipient._id);
        let conversation = await populateConversation(
            Conversation.findOne({ type: "direct", directKey })
        );

        let created = false;
        if (!conversation) {
            const newConv = await Conversation.create({
                type: "direct",
                directKey,
                members: [req.user._id, recipient._id],
                department: access.sharedDepartmentId || null,
                isCrossDepartment: access.isCrossDepartment,
                isManagerOnly: access.isManagerOnly || false,
                createdBy: req.user._id,
            });
            conversation = await populateConversation(Conversation.findById(newConv._id));
            created = true;
        } else if (access.isManagerOnly && !conversation.isManagerOnly) {
            conversation.isManagerOnly = true;
            conversation.isCrossDepartment = true;
            conversation.department = null;
            await conversation.save();
        }

        res.status(created ? 201 : 200).json({
            success: true,
            message: created
                ? "Direct conversation created successfully"
                : "Direct conversation retrieved successfully",
            data: { conversation },
        });
    } catch (error) {
        next(error);
    }
};

export const getMyConversations = async (req, res, next) => {
    try {
        const filter = { members: req.user._id };
        if (req.query.type === "direct" || req.query.type === "group") {
            filter.type = req.query.type;
        }

        const conversations = await populateConversation(
            Conversation.find({
                ...filter,
                ...(req.user.role === "department_manager" ? {} : { isManagerOnly: { $ne: true } }),
            }).sort({ updatedAt: -1 })
        ).lean();

        const convIds = conversations.map((c) => c._id);
        const unreadAgg = convIds.length
            ? await Message.aggregate([
                  {
                      $match: {
                          conversation: { $in: convIds },
                          sender: { $ne: req.user._id },
                          deletedAt: null,
                          "readBy.user": { $ne: req.user._id },
                      },
                  },
                  { $group: { _id: "$conversation", count: { $sum: 1 } } },
              ])
            : [];

        const unreadMap = new Map(unreadAgg.map((item) => [String(item._id), item.count]));
        const enriched = conversations.map((conv) => ({
            ...conv,
            unreadCount: unreadMap.get(String(conv._id)) || 0,
        }));

        res.status(200).json({
            success: true,
            message: "Conversations retrieved successfully",
            data: { conversations: enriched },
        });
    } catch (error) {
        next(error);
    }
};

export const getUnreadCount = async (req, res, next) => {
    try {
        const myConvs = await Conversation.find({
            members: req.user._id,
            ...(req.user.role === "department_manager" ? {} : { isManagerOnly: { $ne: true } }),
        })
            .select("_id")
            .lean();
        const convIds = myConvs.map((c) => c._id);

        const totalUnread = convIds.length
            ? await Message.countDocuments({
                  conversation: { $in: convIds },
                  sender: { $ne: req.user._id },
                  deletedAt: null,
                  "readBy.user": { $ne: req.user._id },
              })
            : 0;

        res.status(200).json({
            success: true,
            message: "Unread count retrieved successfully",
            data: { totalUnread },
        });
    } catch (error) {
        next(error);
    }
};

export const markAsRead = async (req, res, next) => {
    try {
        const updatedCount = await markConversationAsRead({
            io: req.app.get("io"),
            conversationId: req.params.id,
            userId: req.user._id,
        });

        res.status(200).json({
            success: true,
            message: "Conversation marked as read",
            data: { updatedCount },
        });
    } catch (error) {
        next(error);
    }
};

export const getConversationById = async (req, res, next) => {
    try {
        await verifyConversationMember(req.params.id, req.user._id);
        const conversation = await populateConversation(
            Conversation.findById(req.params.id)
        );

        res.status(200).json({
            success: true,
            message: "Conversation retrieved successfully",
            data: { conversation },
        });
    } catch (error) {
        next(error);
    }
};

export const getMessages = async (req, res, next) => {
    try {
        await verifyConversationMember(req.params.id, req.user._id);
        const { page, limit, skip } = getPagination({
            page: req.query.page,
            limit: req.query.limit || 50,
        });

        const filter = { conversation: req.params.id };
        if (req.query.search?.trim()) {
            filter.deletedAt = null;
            filter.content = new RegExp(escapeRegex(req.query.search.trim()), "i");
        }

        const [messagesDesc, total] = await Promise.all([
            populateMessage(
                Message.find(filter)
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
            ),
            Message.countDocuments(filter),
        ]);

        const messages = messagesDesc.reverse();

        res.status(200).json({
            success: true,
            message: "Messages retrieved successfully",
            data: {
                messages,
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages: Math.ceil(total / limit),
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

export const sendMessage = async (req, res, next) => {
    try {
        const data = parseBody(messageSchema, req.body);
        const message = await createAndBroadcastMessage({
            io: req.app.get("io"),
            conversationId: req.params.id,
            senderId: req.user._id,
            content: data.content,
            replyTo: data.replyTo,
        });

        res.status(201).json({
            success: true,
            message: "Message sent successfully",
            data: { message },
        });
    } catch (error) {
        next(error);
    }
};

export const editMessage = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.messageId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid message ID",
                errors: [],
            });
        }

        const { content } = parseBody(editMessageSchema, req.body);
        const message = await Message.findById(req.params.messageId);
        if (!message) {
            return res.status(404).json({
                success: false,
                message: "Message not found",
                errors: [],
            });
        }

        await verifyConversationMember(message.conversation, req.user._id);

        if (String(message.sender) !== String(req.user._id)) {
            return res.status(403).json({
                success: false,
                message: "You can only edit your own messages",
                errors: [],
            });
        }

        if (message.deletedAt) {
            return res.status(400).json({
                success: false,
                message: "Deleted messages cannot be edited",
                errors: [],
            });
        }

        message.content = content;
        message.editedAt = new Date();
        await message.save();

        const populated = await populateMessageQuery(Message.findById(message._id));
        const io = req.app.get("io");
        if (io) {
            io.to(`conversation:${message.conversation}`).emit("chat:message_updated", {
                message: populated,
            });
        }

        res.status(200).json({
            success: true,
            message: "Message updated successfully",
            data: { message: populated },
        });
    } catch (error) {
        next(error);
    }
};

export const deleteMessage = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.messageId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid message ID",
                errors: [],
            });
        }

        const message = await Message.findById(req.params.messageId);
        if (!message) {
            return res.status(404).json({
                success: false,
                message: "Message not found",
                errors: [],
            });
        }

        await verifyConversationMember(message.conversation, req.user._id);

        if (String(message.sender) !== String(req.user._id)) {
            return res.status(403).json({
                success: false,
                message: "You can only delete your own messages",
                errors: [],
            });
        }

        if (!message.deletedAt) {
            message.content = "";
            message.deletedAt = new Date();
            await message.save();
        }

        const populated = await populateMessageQuery(Message.findById(message._id));
        const io = req.app.get("io");
        if (io) {
            io.to(`conversation:${message.conversation}`).emit("chat:message_deleted", {
                message: populated,
            });
        }

        res.status(200).json({
            success: true,
            message: "Message deleted successfully",
            data: { message: populated },
        });
    } catch (error) {
        next(error);
    }
};

export const createGroupConversation = async (req, res, next) => {
    try {
        const data = parseBody(createGroupSchema, req.body);
        const canCross = isCrossDepartmentAuthorized(req.user);
        if (data.managerOnly && req.user.role !== "department_manager") {
            return res.status(403).json({
                success: false,
                message: "Only Department Managers can create manager-only groups",
                errors: [],
            });
        }
        if (data.managerOnly && data.departmentId) {
            return res.status(400).json({
                success: false,
                message: "Manager-only groups cannot be assigned to a single department",
                errors: [],
            });
        }
        const uniqueIds = [...new Set([String(req.user._id), ...data.memberIds])];

        for (const id of uniqueIds) {
            if (!mongoose.isValidObjectId(id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid member user ID",
                    errors: [],
                });
            }
        }

        const allowedRoles = data.managerOnly ? ["department_manager"] : INTERNAL_CHAT_ROLES;
        const users = await User.find({
            _id: { $in: uniqueIds },
            isActive: true,
            role: { $in: allowedRoles },
        }).select("_id role");

        if (users.length !== uniqueIds.length) {
            return res.status(400).json({
                success: false,
                message: data.managerOnly
                    ? "All manager-only group members must be active Department Managers"
                    : "All group members must be active internal users",
                errors: [],
            });
        }

        let targetDepartmentId = data.departmentId || null;
        let isCrossDepartment = Boolean(data.managerOnly);

        if (data.managerOnly) {
            targetDepartmentId = null;
        } else if (!canCross) {
            const myDepts = await getUserDepartmentIds(req.user._id);
            if (!myDepts.length) {
                return res.status(403).json({
                    success: false,
                    message: "You must belong to a department to create a group",
                    errors: [],
                });
            }

            if (targetDepartmentId) {
                if (!myDepts.includes(String(targetDepartmentId))) {
                    return res.status(403).json({
                        success: false,
                        message: "You can only create groups within your own department",
                        errors: [],
                    });
                }
            } else {
                targetDepartmentId = myDepts[0];
            }

            for (const memberId of uniqueIds) {
                if (memberId === String(req.user._id)) continue;
                const inDept = await isUserInDepartment(memberId, targetDepartmentId);
                if (!inDept) {
                    return res.status(403).json({
                        success: false,
                        message: "All group members must belong to the same department",
                        errors: [],
                    });
                }
            }
        } else {
            isCrossDepartment = !targetDepartmentId;
        }

        const created = await Conversation.create({
            name: data.name,
            description: data.description || "",
            type: "group",
            members: uniqueIds,
            department: targetDepartmentId,
            isCrossDepartment,
            isManagerOnly: data.managerOnly,
            createdBy: req.user._id,
            admins: [req.user._id],
        });

        const conversation = await populateConversation(Conversation.findById(created._id));
        const io = req.app.get("io");
        if (io) {
            for (const memberId of uniqueIds) {
                io.in(`user:${memberId}`).socketsJoin(`conversation:${created._id}`);
                io.to(`user:${memberId}`).emit("chat:group_created", { conversation });
            }
        }

        res.status(201).json({
            success: true,
            message: "Group conversation created successfully",
            data: { conversation },
        });
    } catch (error) {
        next(error);
    }
};

export const updateGroupConversation = async (req, res, next) => {
    try {
        const data = parseBody(updateGroupSchema, req.body);
        const conversation = await verifyConversationMember(req.params.id, req.user._id);
        verifyGroupAdmin(conversation, req.user._id);

        if (data.name !== undefined) conversation.name = data.name;
        if (data.description !== undefined) conversation.description = data.description;
        await conversation.save();

        const populated = await populateConversation(Conversation.findById(conversation._id));
        const io = req.app.get("io");
        if (io) {
            io.to(`conversation:${conversation._id}`).emit("chat:group_updated", {
                conversation: populated,
            });
        }

        res.status(200).json({
            success: true,
            message: "Group updated successfully",
            data: { conversation: populated },
        });
    } catch (error) {
        next(error);
    }
};

export const addGroupMembers = async (req, res, next) => {
    try {
        const { memberIds } = parseBody(groupMembersSchema, req.body);
        const conversation = await verifyConversationMember(req.params.id, req.user._id);
        verifyGroupAdmin(conversation, req.user._id);

        const existingSet = new Set(conversation.members.map(String));
        const toAdd = [...new Set(memberIds)].filter((id) => !existingSet.has(id));

        if (!toAdd.length) {
            return res.status(400).json({
                success: false,
                message: "Selected users are already members of this group",
                errors: [],
            });
        }

        for (const id of toAdd) {
            if (!mongoose.isValidObjectId(id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid member user ID",
                    errors: [],
                });
            }
        }

        const allowedRoles = conversation.isManagerOnly
            ? ["department_manager"]
            : INTERNAL_CHAT_ROLES;
        const users = await User.find({
            _id: { $in: toAdd },
            isActive: true,
            role: { $in: allowedRoles },
        }).select("_id");

        if (users.length !== toAdd.length) {
            return res.status(400).json({
                success: false,
                message: conversation.isManagerOnly
                    ? "Only active Department Managers can be added to this group"
                    : "All added members must be active internal users",
                errors: [],
            });
        }

        if (!conversation.isManagerOnly && !conversation.isCrossDepartment && !isCrossDepartmentAuthorized(req.user)) {
            if (!conversation.department) {
                return res.status(403).json({
                    success: false,
                    message: "Only HR Managers or Super Admins can add members to cross-department groups",
                    errors: [],
                });
            }
            for (const id of toAdd) {
                const inDept = await isUserInDepartment(id, conversation.department);
                if (!inDept) {
                    return res.status(403).json({
                        success: false,
                        message: "All group members must belong to the group's department",
                        errors: [],
                    });
                }
            }
        }

        conversation.members.push(...toAdd);
        await conversation.save();

        const populated = await populateConversation(Conversation.findById(conversation._id));
        const io = req.app.get("io");
        if (io) {
            for (const id of toAdd) {
                io.in(`user:${id}`).socketsJoin(`conversation:${conversation._id}`);
                io.to(`user:${id}`).emit("chat:group_created", { conversation: populated });
            }
            io.to(`conversation:${conversation._id}`).emit("chat:group_updated", {
                conversation: populated,
            });
        }

        res.status(200).json({
            success: true,
            message: "Members added to group successfully",
            data: { conversation: populated },
        });
    } catch (error) {
        next(error);
    }
};

export const removeGroupMember = async (req, res, next) => {
    try {
        const { memberId } = req.params;
        if (!mongoose.isValidObjectId(memberId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid member user ID",
                errors: [],
            });
        }

        const conversation = await verifyConversationMember(req.params.id, req.user._id);
        verifyGroupAdmin(conversation, req.user._id);

        if (String(memberId) === String(req.user._id)) {
            return res.status(400).json({
                success: false,
                message: "Use the leave group endpoint to leave the group yourself",
                errors: [],
            });
        }

        const isTargetMember = conversation.members.some((id) => String(id) === String(memberId));
        if (!isTargetMember) {
            return res.status(404).json({
                success: false,
                message: "User is not a member of this group",
                errors: [],
            });
        }

        conversation.members = conversation.members.filter((id) => String(id) !== String(memberId));
        conversation.admins = conversation.admins.filter((id) => String(id) !== String(memberId));
        await conversation.save();

        const populated = await populateConversation(Conversation.findById(conversation._id));
        const io = req.app.get("io");
        if (io) {
            io.in(`user:${memberId}`).socketsLeave(`conversation:${conversation._id}`);
            io.to(`user:${memberId}`).emit("chat:removed_from_group", {
                conversationId: String(conversation._id),
            });
            io.to(`conversation:${conversation._id}`).emit("chat:group_updated", {
                conversation: populated,
            });
        }

        res.status(200).json({
            success: true,
            message: "Member removed from group successfully",
            data: { conversation: populated },
        });
    } catch (error) {
        next(error);
    }
};

export const leaveGroupConversation = async (req, res, next) => {
    try {
        const conversation = await verifyConversationMember(req.params.id, req.user._id);
        if (conversation.type !== "group") {
            return res.status(400).json({
                success: false,
                message: "You can only leave group conversations",
                errors: [],
            });
        }

        const userIdStr = String(req.user._id);
        conversation.members = conversation.members.filter((id) => String(id) !== userIdStr);
        conversation.admins = conversation.admins.filter((id) => String(id) !== userIdStr);

        if (conversation.members.length > 0 && conversation.admins.length === 0) {
            conversation.admins.push(conversation.members[0]);
        }

        if (conversation.members.length === 0) {
            await Conversation.findByIdAndDelete(conversation._id);
        } else {
            await conversation.save();
        }

        const io = req.app.get("io");
        if (io) {
            io.in(`user:${userIdStr}`).socketsLeave(`conversation:${conversation._id}`);
            if (conversation.members.length > 0) {
                const populated = await populateConversation(Conversation.findById(conversation._id));
                io.to(`conversation:${conversation._id}`).emit("chat:group_updated", {
                    conversation: populated,
                });
            }
        }

        res.status(200).json({
            success: true,
            message: "You have left the group",
            data: {},
        });
    } catch (error) {
        next(error);
    }
};
