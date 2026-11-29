import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import {
    getDashboard,
    getManagerDashboard,
} from "../controllers/dashboardController.js";

const router = express.Router();
router.get("/manager", protect, authorize("department_manager"), getManagerDashboard);
router.get("/", protect, authorize("super_admin", "hr_manager", "recruiter", "department_manager", "employee"), getDashboard);
export default router;
