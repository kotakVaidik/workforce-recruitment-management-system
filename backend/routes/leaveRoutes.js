import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { submitLeave, getLeaves, getLeaveById, reviewLeave, cancelLeave } from "../controllers/leaveController.js";

const router = express.Router();
router.use(protect);
router.post("/", authorize("employee"), submitLeave);
router.get("/", authorize("super_admin", "hr_manager", "department_manager", "employee"), getLeaves);
router.get("/:id", authorize("super_admin", "hr_manager", "department_manager", "employee"), getLeaveById);
router.patch("/:id/review", authorize("super_admin", "hr_manager", "department_manager"), reviewLeave);
router.patch("/:id/cancel", authorize("employee"), cancelLeave);
export default router;
