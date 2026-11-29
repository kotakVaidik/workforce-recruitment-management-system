import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { createNotification, getMyNotifications, markNotificationRead, markAllNotificationsRead, deleteNotification } from "../controllers/notificationController.js";

const router = express.Router();
router.use(protect);
router.post("/", authorize("super_admin", "hr_manager"), createNotification);
router.get("/", getMyNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.patch("/:id/read", markNotificationRead);
router.delete("/:id", deleteNotification);
export default router;
