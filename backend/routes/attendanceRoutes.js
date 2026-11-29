import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { checkIn, checkOut, markAttendance, getAttendance, getMonthlySummary } from "../controllers/attendanceController.js";

const router = express.Router();
router.use(protect);
router.post("/check-in", authorize("employee"), checkIn);
router.post("/check-out", authorize("employee"), checkOut);
router.post("/mark", authorize("super_admin", "hr_manager", "department_manager"), markAttendance);
router.get("/", authorize("super_admin", "hr_manager", "department_manager", "employee"), getAttendance);
router.get("/summary/monthly", authorize("super_admin", "hr_manager", "department_manager", "employee"), getMonthlySummary);
export default router;
