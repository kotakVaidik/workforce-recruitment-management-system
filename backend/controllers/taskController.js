import mongoose from "mongoose";
import { z } from "zod";
import Employee from "../models/Employee.js";
import Notification from "../models/Notification.js";
import Task from "../models/Task.js";
import { buildEmployeeScopeFilter, isEmployeeInUserScope } from "../utils/employeeScope.js";
import { getPagination } from "../utils/pagination.js";
import { parseBody } from "../utils/validate.js";

const taskFields = z.object({
    title: z.string().trim().min(1).max(150),
    description: z.string().trim().min(1).max(3000),
    assignedTo: z.string().trim().min(1),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).default("Medium"),
    startDate: z.coerce.date(),
    dueDate: z.coerce.date(),
});

const createTaskSchema = taskFields.refine(
    (data) => data.dueDate >= data.startDate,
    { message: "Due date cannot be before the start date", path: ["dueDate"] }
);

const editTaskSchema = taskFields.partial().refine(
    (data) => Object.keys(data).length > 0,
    { message: "Provide at least one task field to update" }
);

const progressSchema = z.object({
    status: z.enum(["In Progress", "Under Review"]),
    progress: z.number().int().min(0).max(100),
    note: z.string().trim().max(1000).optional().default(""),
}).refine(
    (data) => data.status !== "Under Review" || data.progress === 100,
    { message: "Set progress to 100% before submitting for review", path: ["progress"] }
);

const reviewSchema = z.object({
    status: z.enum(["Completed", "In Progress"]),
    feedback: z.string().trim().max(1000).optional().default(""),
}).refine(
    (data) => data.status !== "In Progress" || data.feedback.length > 0,
    { message: "Feedback is required when returning a task", path: ["feedback"] }
);

const populateTask = (query) => query
    .populate({
        path: "assignedTo",
        select: "employeeId designation department user",
        populate: [
            { path: "user", select: "firstName lastName email" },
            { path: "department", select: "name" },
        ],
    })
    .populate("assignedBy", "firstName lastName")
    .populate("department", "name")
    .populate("updates.author", "firstName lastName");

const taskIdFilter = (id) => ({ _id: new mongoose.Types.ObjectId(id) });

const sendTaskNotification = async ({ recipient, title, message, taskId }) =>
    Notification.create({
        recipient,
        title,
        message,
        type: "Task",
        link: `/app/tasks?task=${encodeURIComponent(taskId)}`,
    });

const getActiveAssignee = async (employeeId) => {
    if (!mongoose.isValidObjectId(employeeId)) return null;
    return Employee.findOne({ _id: employeeId, employmentStatus: "Active" })
        .select("_id user department");
};

const addTaskUpdate = (task, update) => {
    task.updates.push(update);
    if (task.updates.length > 100) task.updates.shift();
};

export const getTasks = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        if (req.query.employee && !mongoose.isValidObjectId(req.query.employee)) {
            return res.status(400).json({ success: false, message: "Invalid employee ID", errors: [] });
        }
        const filter = await buildEmployeeScopeFilter(req.user, {
            field: "assignedTo",
            requestedId: req.query.employee,
        });

        if (req.query.status) {
            const allowedStatuses = ["To Do", "In Progress", "Under Review", "Completed"];
            if (!allowedStatuses.includes(req.query.status)) {
                return res.status(400).json({ success: false, message: "Invalid task status", errors: [] });
            }
            filter.status = req.query.status;
        }
        if (req.query.dueDate) {
            const date = new Date(req.query.dueDate);
            if (Number.isNaN(date.getTime())) {
                return res.status(400).json({ success: false, message: "Invalid due date filter", errors: [] });
            }
            date.setHours(0, 0, 0, 0);
            const nextDay = new Date(date);
            nextDay.setDate(nextDay.getDate() + 1);
            filter.dueDate = { $gte: date, $lt: nextDay };
        }
        if (req.query.search) {
            const escapedSearch = String(req.query.search).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.title = new RegExp(escapedSearch, "i");
        }

        const [tasks, total] = await Promise.all([
            populateTask(Task.find(filter).skip(skip).limit(limit).sort({ dueDate: 1, createdAt: -1 })),
            Task.countDocuments(filter),
        ]);
        return res.status(200).json({
            success: true,
            message: "Tasks retrieved successfully",
            data: { tasks, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } },
        });
    } catch (error) {
        return next(error);
    }
};

export const getTaskById = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid task ID", errors: [] });
        }
        const scopeFilter = await buildEmployeeScopeFilter(req.user, { field: "assignedTo" });
        const task = await populateTask(Task.findOne({ ...taskIdFilter(req.params.id), ...scopeFilter }));
        if (!task) return res.status(404).json({ success: false, message: "Task not found", errors: [] });
        return res.status(200).json({ success: true, message: "Task retrieved successfully", data: { task } });
    } catch (error) {
        return next(error);
    }
};

export const createTask = async (req, res, next) => {
    try {
        const validation = createTaskSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid task details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const assignee = await getActiveAssignee(validation.data.assignedTo);
        if (!assignee) {
            return res.status(404).json({ success: false, message: "Active employee not found", errors: [] });
        }
        if (!(await isEmployeeInUserScope(req.user, assignee._id))) {
            return res.status(403).json({ success: false, message: "You can only assign tasks within your department", errors: [] });
        }

        const task = await Task.create({
            ...validation.data,
            assignedTo: assignee._id,
            assignedBy: req.user._id,
            department: assignee.department,
        });
        await sendTaskNotification({
            recipient: assignee.user,
            title: "New task assigned",
            message: `${req.user.firstName} assigned you "${task.title}".`,
            taskId: task._id,
        });
        const populatedTask = await populateTask(Task.findById(task._id));
        return res.status(201).json({
            success: true,
            message: "Task assigned successfully",
            data: { task: populatedTask },
        });
    } catch (error) {
        return next(error);
    }
};

export const updateTask = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid task ID", errors: [] });
        }
        const validation = editTaskSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid task details",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const scopeFilter = await buildEmployeeScopeFilter(req.user, { field: "assignedTo" });
        const task = await Task.findOne({ ...taskIdFilter(req.params.id), ...scopeFilter });
        if (!task) return res.status(404).json({ success: false, message: "Task not found", errors: [] });
        if (task.status === "Completed") {
            return res.status(409).json({ success: false, message: "Completed tasks cannot be edited", errors: [] });
        }

        const changes = validation.data;
        const assignee = changes.assignedTo
            ? await getActiveAssignee(changes.assignedTo)
            : null;
        if (changes.assignedTo && !assignee) {
            return res.status(404).json({ success: false, message: "Active employee not found", errors: [] });
        }
        if (assignee && !(await isEmployeeInUserScope(req.user, assignee._id))) {
            return res.status(403).json({ success: false, message: "You can only assign tasks within your department", errors: [] });
        }

        const startDate = changes.startDate || task.startDate;
        const dueDate = changes.dueDate || task.dueDate;
        if (dueDate < startDate) {
            return res.status(400).json({
                success: false,
                message: "Due date cannot be before the start date",
                errors: [],
            });
        }

        const assigneeChanged = Boolean(assignee && !task.assignedTo.equals(assignee._id));
        Object.assign(task, changes);
        if (assignee) {
            task.assignedTo = assignee._id;
            task.department = assignee.department;
        }
        await task.save();
        if (assigneeChanged) {
            await sendTaskNotification({
                recipient: assignee.user,
                title: "Task assigned to you",
                message: `${req.user.firstName} assigned you "${task.title}".`,
                taskId: task._id,
            });
        }
        const populatedTask = await populateTask(Task.findById(task._id));
        return res.status(200).json({
            success: true,
            message: "Task updated successfully",
            data: { task: populatedTask },
        });
    } catch (error) {
        return next(error);
    }
};

export const updateTaskProgress = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid task ID", errors: [] });
        }
        const validation = progressSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid task progress",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const employeeScope = await buildEmployeeScopeFilter(req.user, { field: "assignedTo" });
        const task = await Task.findOne({ ...taskIdFilter(req.params.id), ...employeeScope });
        if (!task) return res.status(404).json({ success: false, message: "Task not found", errors: [] });
        if (task.status === "Completed" || task.status === "Under Review") {
            return res.status(409).json({ success: false, message: "This task is not available for progress updates", errors: [] });
        }

        task.status = validation.data.status;
        task.progress = validation.data.progress;
        addTaskUpdate(task, {
            author: req.user._id,
            status: task.status,
            progress: task.progress,
            message: validation.data.note,
        });
        await task.save();
        await sendTaskNotification({
            recipient: task.assignedBy,
            title: validation.data.status === "Under Review" ? "Task submitted for review" : "Task progress updated",
            message: `${req.user.firstName} updated "${task.title}" to ${task.status}.`,
            taskId: task._id,
        });
        const populatedTask = await populateTask(Task.findById(task._id));
        return res.status(200).json({
            success: true,
            message: validation.data.status === "Under Review" ? "Task submitted for review" : "Task progress saved",
            data: { task: populatedTask },
        });
    } catch (error) {
        return next(error);
    }
};

export const reviewTask = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid task ID", errors: [] });
        }
        const validation = reviewSchema.safeParse(req.body);
        if (!validation.success) {
            return res.status(400).json({
                success: false,
                message: "Invalid task review",
                errors: validation.error.issues.map((issue) => issue.message),
            });
        }
        const managerScope = await buildEmployeeScopeFilter(req.user, { field: "assignedTo" });
        const task = await Task.findOne({ ...taskIdFilter(req.params.id), ...managerScope });
        if (!task) return res.status(404).json({ success: false, message: "Task not found", errors: [] });
        if (task.status !== "Under Review") {
            return res.status(409).json({ success: false, message: "Only submitted tasks can be reviewed", errors: [] });
        }

        task.status = validation.data.status;
        task.reviewFeedback = validation.data.feedback;
        task.completionDate = validation.data.status === "Completed" ? new Date() : null;
        if (validation.data.status === "Completed") task.progress = 100;
        addTaskUpdate(task, {
            author: req.user._id,
            status: task.status,
            progress: task.progress,
            message: validation.data.feedback,
        });
        await task.save();
        const assignee = await Employee.findById(task.assignedTo).select("user");
        await sendTaskNotification({
            recipient: assignee.user,
            title: validation.data.status === "Completed" ? "Task approved" : "Task returned for changes",
            message: `${req.user.firstName} ${validation.data.status === "Completed" ? "approved" : "returned"} "${task.title}".`,
            taskId: task._id,
        });
        const populatedTask = await populateTask(Task.findById(task._id));
        return res.status(200).json({
            success: true,
            message: validation.data.status === "Completed" ? "Task approved" : "Task returned to the employee",
            data: { task: populatedTask },
        });
    } catch (error) {
        return next(error);
    }
};
