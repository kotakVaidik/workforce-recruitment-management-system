import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { upsertMyCandidateProfile, getMyCandidateProfile, getCandidates, getCandidateById, deleteCandidate } from "../controllers/candidateController.js";

const router = express.Router();

router.get("/me", protect, getMyCandidateProfile);
router.put("/me", protect, authorize("candidate"), upsertMyCandidateProfile);
router.get("/", protect, authorize("super_admin", "hr_manager", "recruiter"), getCandidates);
router.get("/:id", protect, authorize("super_admin", "hr_manager", "recruiter"), getCandidateById);
router.delete("/:id", protect, authorize("super_admin", "hr_manager"), deleteCandidate);

export default router;
