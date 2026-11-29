import { z } from "zod";
import mongoose from "mongoose";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import User from "../models/User.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";

const departmentSchema = z.object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(3000).optional(),
    manager: z.string().nullable().optional(),
    status: z.enum(["Active", "Inactive"]).optional(),
});

const validateManagerAssignment = async (managerId, departmentId) => {
    if (!managerId) return { managerId: null };
    if (!mongoose.isValidObjectId(managerId)) {
        return { error: { status: 400, message: "Select a valid Department Manager" } };
    }

    const manager = await User.findOne({
        _id: managerId,
        role: "department_manager",
        isActive: true,
    }).select("_id");
    if (!manager) {
        return { error: { status: 400, message: "The selected user must be an active Department Manager" } };
    }

    const assignmentFilter = { manager: manager._id };
    if (departmentId) assignmentFilter._id = { $ne: departmentId };
    const existingDepartment = await Department.findOne(assignmentFilter).select("name");
    if (existingDepartment) {
        return {
            error: {
                status: 409,
                message: `This manager is already assigned to ${existingDepartment.name}`,
            },
        };
    }

    return { managerId: manager._id };
};

const sendManagerAssignmentError = (res, error) =>
    res.status(error.status).json({ success: false, message: error.message, errors: [] });

export const createDepartment = async (req, res, next) => {
    try {
        const data = parseBody(departmentSchema, req.body);
        const assignment = await validateManagerAssignment(data.manager);
        if (assignment.error) return sendManagerAssignmentError(res, assignment.error);
        data.manager = assignment.managerId;
        const department = await Department.create(data);
        res.status(201).json({ success: true, message: "Department created successfully", data: { department } });
    } catch (error) {
        if (error.code === 11000) {
            const message = error.keyPattern?.manager
                ? "This Department Manager is already assigned to another department"
                : "Department already exists";
            return res.status(409).json({ success: false, message, errors: [] });
        }
        next(error);
    }
};

export const getDepartments = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = req.query.search ? { name: new RegExp(req.query.search, "i") } : {};
        const [departments, total] = await Promise.all([
            Department.find(filter).populate("manager", "firstName lastName email").skip(skip).limit(limit).sort({ name: 1 }),
            Department.countDocuments(filter),
        ]);
        const departmentIds = departments.map((department) => department._id);
        const counts = await Employee.aggregate([
            { $match: { department: { $in: departmentIds } } },
            { $group: { _id: "$department", employeeCount: { $sum: 1 } } },
        ]);
        const countMap = new Map(counts.map((item) => [item._id.toString(), item.employeeCount]));
        const data = departments.map((department) => ({
            ...department.toObject(),
            employeeCount: countMap.get(department._id.toString()) || 0,
        }));
        res.status(200).json({ success: true, message: "Departments retrieved successfully", data: { departments: data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (error) { next(error); }
};

export const getDepartmentManagers = async (req, res, next) => {
    try {
        const managers = await User.find({ role: "department_manager", isActive: true })
            .select("firstName lastName email")
            .sort({ firstName: 1, lastName: 1 })
            .lean();
        const managerIds = managers.map((manager) => manager._id);
        const assignments = await Department.find({ manager: { $in: managerIds } })
            .select("name manager")
            .lean();
        const assignmentByManager = new Map(
            assignments.map((department) => [String(department.manager), department])
        );

        res.status(200).json({
            success: true,
            message: "Department Managers retrieved successfully",
            data: {
                managers: managers.map((manager) => {
                    const assignment = assignmentByManager.get(String(manager._id));
                    return {
                        ...manager,
                        assignedDepartment: assignment
                            ? { _id: assignment._id, name: assignment.name }
                            : null,
                    };
                }),
            },
        });
    } catch (error) { next(error); }
};

export const getDepartmentById = async (req, res, next) => {
    try {
        const department = await Department.findById(req.params.id).populate("manager", "firstName lastName email");
        if (!department) return res.status(404).json({ success: false, message: "Department not found", errors: [] });
        const employeeCount = await Employee.countDocuments({ department: department._id });
        res.status(200).json({ success: true, message: "Department retrieved successfully", data: { department: { ...department.toObject(), employeeCount } } });
    } catch (error) { next(error); }
};

export const updateDepartment = async (req, res, next) => {
    try {
        const data = parseBody(departmentSchema.partial(), req.body);
        const department = await Department.findById(req.params.id);
        if (!department) return res.status(404).json({ success: false, message: "Department not found", errors: [] });
        if (Object.hasOwn(data, "manager")) {
            const assignment = await validateManagerAssignment(data.manager, department._id);
            if (assignment.error) return sendManagerAssignmentError(res, assignment.error);
            department.manager = assignment.managerId;
        }
        if (data.name !== undefined) department.name = data.name;
        if (data.description !== undefined) department.description = data.description;
        if (data.status !== undefined) department.status = data.status;
        await department.save();
        await department.populate("manager", "firstName lastName email");
        res.status(200).json({ success: true, message: "Department updated successfully", data: { department } });
    } catch (error) {
        if (error.code === 11000 && error.keyPattern?.manager) {
            return res.status(409).json({
                success: false,
                message: "This Department Manager is already assigned to another department",
                errors: [],
            });
        }
        next(error);
    }
};

export const deleteDepartment = async (req, res, next) => {
    try {
        const employeeCount = await Employee.countDocuments({ department: req.params.id });
        if (employeeCount > 0) return res.status(409).json({ success: false, message: "Department cannot be deleted while employees are assigned", errors: [] });
        const department = await Department.findByIdAndDelete(req.params.id);
        if (!department) return res.status(404).json({ success: false, message: "Department not found", errors: [] });
        res.status(200).json({ success: true, message: "Department deleted successfully", data: {} });
    } catch (error) { next(error); }
};
