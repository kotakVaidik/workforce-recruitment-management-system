import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { applyForJob, getApplications, getApplicationById, updateApplicationStatus, withdrawApplication } from "../controllers/applicationController.js";

const router = express.Router();

router.post("/jobs/:jobId", protect, authorize("candidate"), applyForJob);
router.get("/", protect, getApplications);
router.get("/:id", protect, getApplicationById);
router.patch("/:id/status", protect, authorize("super_admin", "hr_manager", "recruiter"), updateApplicationStatus);
router.patch("/:id/withdraw", protect, authorize("candidate"), withdrawApplication);

export default router;
