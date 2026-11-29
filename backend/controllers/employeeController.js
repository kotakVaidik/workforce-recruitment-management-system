import { z } from "zod";
import Employee from "../models/Employee.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";
import { buildEmployeeScopeFilter } from "../utils/employeeScope.js";

const employeeSchema = z.object({
    employeeId: z.string().trim().min(1).max(50),
    user: z.string().min(1),
    department: z.string().min(1),
    designation: z.string().trim().min(1),
    phone: z.string().trim().max(20).optional(),
    address: z.string().trim().max(300).optional(),
    dateOfBirth: z.coerce.date().optional(),
    joiningDate: z.coerce.date().default(() => new Date()),
    employmentType: z.enum(["Full-time", "Part-time", "Contract", "Internship"]),
    salary: z.coerce.number().min(0).optional(),
    employmentStatus: z.enum(["Active", "Inactive", "On Leave", "Terminated"]).default("Active"),
});

export const createEmployee = async (req, res, next) => {
    try {
        const data = parseBody(employeeSchema, req.body);
        const employee = await Employee.create(data);
        res.status(201).json({ success: true, message: "Employee created successfully", data: { employee } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "Employee ID or user is already assigned", errors: [] });
        next(error);
    }
};

export const getEmployees = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};
        if (req.query.department) filter.department = req.query.department;
        if (req.query.status) filter.employmentStatus = req.query.status;
        if (req.query.employmentType) filter.employmentType = req.query.employmentType;
        if (req.query.search) filter.$or = [
            { employeeId: new RegExp(req.query.search, "i") },
            { designation: new RegExp(req.query.search, "i") },
        ];
        Object.assign(filter, await buildEmployeeScopeFilter(req.user, { field: "_id" }));
        const [employees, total] = await Promise.all([
            Employee.find(filter).populate("user", "firstName lastName email role isActive").populate("department", "name").skip(skip).limit(limit).sort({ createdAt: -1 }),
            Employee.countDocuments(filter),
        ]);
        res.status(200).json({ success: true, message: "Employees retrieved successfully", data: { employees, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (error) { next(error); }
};

export const getEmployeeById = async (req, res, next) => {
    try {
        const scopeFilter = await buildEmployeeScopeFilter(req.user, {
            field: "_id",
            requestedId: req.params.id,
        });
        const employee = await Employee.findOne({ _id: req.params.id, ...scopeFilter })
            .populate("user", "firstName lastName email role isActive")
            .populate("department", "name");
        if (!employee) return res.status(404).json({ success: false, message: "Employee not found", errors: [] });
        res.status(200).json({ success: true, message: "Employee retrieved successfully", data: { employee } });
    } catch (error) { next(error); }
};

export const updateEmployee = async (req, res, next) => {
    try {
        const data = parseBody(employeeSchema.partial(), req.body);
        const employee = await Employee.findByIdAndUpdate(req.params.id, data, { returnDocument: "after", runValidators: true });
        if (!employee) return res.status(404).json({ success: false, message: "Employee not found", errors: [] });
        res.status(200).json({ success: true, message: "Employee updated successfully", data: { employee } });
    } catch (error) { next(error); }
};

export const deactivateEmployee = async (req, res, next) => {
    try {
        const employee = await Employee.findByIdAndUpdate(req.params.id, { employmentStatus: "Inactive" }, { returnDocument: "after" });
        if (!employee) return res.status(404).json({ success: false, message: "Employee not found", errors: [] });
        res.status(200).json({ success: true, message: "Employee deactivated successfully", data: { employee } });
    } catch (error) { next(error); }
};
