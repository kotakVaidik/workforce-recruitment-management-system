import { z } from "zod";
import Notification from "../models/Notification.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";

const notificationSchema = z.object({
    recipient: z.string().min(1),
    title: z.string().trim().min(1).max(150),
    message: z.string().trim().min(1).max(2000),
    type: z.enum(["Info", "Application", "Interview", "Leave", "Job", "Task", "Meeting", "System"]).default("Info"),
    link: z.string().trim().optional(),
});

export const createNotification = async (req, res, next) => {
    try {
        const data = parseBody(notificationSchema, req.body);
        const notification = await Notification.create(data);
        res.status(201).json({ success: true, message: "Notification created successfully", data: { notification } });
    } catch (error) { next(error); }
};

export const getMyNotifications = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = { recipient: req.user._id };
        if (req.query.read === "true") filter.isRead = true;
        if (req.query.read === "false") filter.isRead = false;
        const [notifications, total, unreadCount] = await Promise.all([
            Notification.find(filter).skip(skip).limit(limit).sort({ createdAt: -1 }),
            Notification.countDocuments(filter),
            Notification.countDocuments({ recipient: req.user._id, isRead: false }),
        ]);
        res.status(200).json({
            success: true,
            message: "Notifications retrieved successfully",
            data: { notifications, unreadCount, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } },
        });
    } catch (error) { next(error); }
};

export const markNotificationRead = async (req, res, next) => {
    try {
        const notification = await Notification.findOneAndUpdate(
            { _id: req.params.id, recipient: req.user._id },
            { isRead: true },
            { returnDocument: "after" }
        );
        if (!notification) return res.status(404).json({ success: false, message: "Notification not found", errors: [] });
        res.status(200).json({ success: true, message: "Notification marked as read", data: { notification } });
    } catch (error) { next(error); }
};

export const markAllNotificationsRead = async (req, res, next) => {
    try {
        await Notification.updateMany({ recipient: req.user._id, isRead: false }, { isRead: true });
        res.status(200).json({ success: true, message: "All notifications marked as read", data: {} });
    } catch (error) { next(error); }
};

export const deleteNotification = async (req, res, next) => {
    try {
        const notification = await Notification.findOneAndDelete({ _id: req.params.id, recipient: req.user._id });
        if (!notification) return res.status(404).json({ success: false, message: "Notification not found", errors: [] });
        res.status(200).json({ success: true, message: "Notification deleted successfully", data: {} });
    } catch (error) { next(error); }
};
