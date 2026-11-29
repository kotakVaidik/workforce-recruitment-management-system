import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { authorize } from "../middleware/roleMiddleware.js";
import {
    createTask,
    getTaskById,
    getTasks,
    reviewTask,
    updateTask,
    updateTaskProgress,
} from "../controllers/taskController.js";

const router = express.Router();
router.use(protect);

const taskReaders = ["super_admin", "hr_manager", "department_manager", "employee"];
const taskManagers = ["super_admin", "hr_manager", "department_manager"];

router.get("/", authorize(...taskReaders), getTasks);
router.get("/:id", authorize(...taskReaders), getTaskById);
router.post("/", authorize(...taskManagers), createTask);
router.patch("/:id", authorize(...taskManagers), updateTask);
router.patch("/:id/progress", authorize("employee"), updateTaskProgress);
router.patch("/:id/review", authorize(...taskManagers), reviewTask);

export default router;
