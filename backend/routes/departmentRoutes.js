import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import { createDepartment, getDepartments, getDepartmentById, getDepartmentManagers, updateDepartment, deleteDepartment } from "../controllers/departmentController.js";

const router = express.Router();
router.use(protect);
router.get("/", getDepartments);
router.get("/managers", authorize("super_admin", "hr_manager"), getDepartmentManagers);
router.get("/:id", getDepartmentById);
router.post("/", authorize("super_admin", "hr_manager"), createDepartment);
router.patch("/:id", authorize("super_admin", "hr_manager"), updateDepartment);
router.delete("/:id", authorize("super_admin"), deleteDepartment);
export default router;
