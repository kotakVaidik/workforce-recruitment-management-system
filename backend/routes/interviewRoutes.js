import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { scheduleInterview, getInterviews, getInterviewById, updateInterview, cancelInterview } from "../controllers/interviewController.js";

const router = express.Router();
router.use(protect);
router.get("/", getInterviews);
router.get("/:id", getInterviewById);
router.post("/", authorize("super_admin", "hr_manager", "recruiter"), scheduleInterview);
router.patch("/:id", authorize("super_admin", "hr_manager", "recruiter"), updateInterview);
router.patch("/:id/cancel", authorize("super_admin", "hr_manager", "recruiter"), cancelInterview);
export default router;
