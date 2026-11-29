import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import {
    cancelMeeting,
    completeMeeting,
    createMeeting,
    getMeetingById,
    getMeetings,
    updateMeeting,
} from "../controllers/meetingController.js";

const router = express.Router();
router.use(protect);

const meetingReaders = ["super_admin", "hr_manager", "department_manager", "employee"];
const meetingManagers = ["super_admin", "hr_manager", "department_manager"];

router.get("/", authorize(...meetingReaders), getMeetings);
router.get("/:id", authorize(...meetingReaders), getMeetingById);
router.post("/", authorize(...meetingManagers), createMeeting);
router.patch("/:id", authorize(...meetingManagers), updateMeeting);
router.patch("/:id/cancel", authorize(...meetingManagers), cancelMeeting);
router.patch("/:id/complete", authorize(...meetingManagers), completeMeeting);

export default router;
