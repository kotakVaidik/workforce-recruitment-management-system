import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { createEmployee, getEmployees, getEmployeeById, updateEmployee, deactivateEmployee } from "../controllers/employeeController.js";

const router = express.Router();
router.use(protect);
router.get("/", authorize("super_admin", "hr_manager", "department_manager"), getEmployees);
router.get("/:id", authorize("super_admin", "hr_manager", "department_manager", "employee"), getEmployeeById);
router.post("/", authorize("super_admin", "hr_manager"), createEmployee);
router.patch("/:id", authorize("super_admin", "hr_manager"), updateEmployee);
router.patch("/:id/deactivate", authorize("super_admin", "hr_manager"), deactivateEmployee);
export default router;
