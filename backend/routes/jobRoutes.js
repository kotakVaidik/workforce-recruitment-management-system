import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { createJob, getJobs, getJobById, updateJob, deleteJob } from "../controllers/jobController.js";

const router = express.Router();

router.get("/", getJobs);
router.get("/:id", getJobById);
router.post("/", protect, authorize("super_admin", "hr_manager", "recruiter"), createJob);
router.patch("/:id", protect, authorize("super_admin", "hr_manager", "recruiter"), updateJob);
router.delete("/:id", protect, authorize("super_admin", "hr_manager"), deleteJob);

export default router;
