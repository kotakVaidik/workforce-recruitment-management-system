import { z } from "zod";
import Leave from "../models/Leave.js";
import Employee from "../models/Employee.js";
import Notification from "../models/Notification.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";
import { buildEmployeeScopeFilter } from "../utils/employeeScope.js";

const employeePopulate = {
    path: "employee",
    select: "employeeId designation department user",
    populate: [
        { path: "user", select: "firstName lastName email" },
        { path: "department", select: "name" },
    ],
};

const leaveSchema = z.object({
    leaveType: z.enum(["Casual", "Sick", "Earned", "Maternity", "Paternity", "Unpaid"]),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    reason: z.string().trim().min(1).max(2000),
}).refine((data) => data.endDate >= data.startDate, { message: "End date cannot be before start date", path: ["endDate"] });

const reviewSchema = z.object({
    status: z.enum(["Approved", "Rejected"]),
    reviewComment: z.string().trim().max(2000).optional(),
});

export const submitLeave = async (req, res, next) => {
    try {
        const data = parseBody(leaveSchema, req.body);
        const employee = await Employee.findOne({ user: req.user._id });
        if (!employee) return res.status(404).json({ success: false, message: "Employee record not found", errors: [] });
        const start = new Date(data.startDate);
        const end = new Date(data.endDate);
        const leaveDays = Math.floor((end - start) / 86400000) + 1;
        const overlap = await Leave.findOne({
            employee: employee._id,
            status: { $in: ["Pending", "Approved"] },
            startDate: { $lte: end },
            endDate: { $gte: start },
        });
        if (overlap) return res.status(409).json({ success: false, message: "Leave overlaps an existing pending or approved request", errors: [] });
        const leave = await Leave.create({ ...data, employee: employee._id, leaveDays });
        res.status(201).json({ success: true, message: "Leave request submitted successfully", data: { leave } });
    } catch (error) { next(error); }
};

export const getLeaves = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};
        if (req.query.status) filter.status = req.query.status;
        Object.assign(filter, await buildEmployeeScopeFilter(req.user, { requestedId: req.query.employee }));
        const [leaves, total] = await Promise.all([
            Leave.find(filter).populate(employeePopulate).populate("reviewedBy", "firstName lastName").skip(skip).limit(limit).sort({ createdAt: -1 }),
            Leave.countDocuments(filter),
        ]);
        res.status(200).json({ success: true, message: "Leave requests retrieved successfully", data: { leaves, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (error) { next(error); }
};

export const getLeaveById = async (req, res, next) => {
    try {
        const scopeFilter = await buildEmployeeScopeFilter(req.user);
        const leave = await Leave.findOne({ _id: req.params.id, ...scopeFilter })
            .populate(employeePopulate)
            .populate("reviewedBy", "firstName lastName");
        if (!leave) return res.status(404).json({ success: false, message: "Leave request not found", errors: [] });
        res.status(200).json({ success: true, message: "Leave request retrieved successfully", data: { leave } });
    } catch (error) { next(error); }
};

export const reviewLeave = async (req, res, next) => {
    try {
        const data = parseBody(reviewSchema, req.body);
        const scopeFilter = await buildEmployeeScopeFilter(req.user);
        const leave = await Leave.findOne({ _id: req.params.id, ...scopeFilter }).populate(employeePopulate);
        if (!leave) return res.status(404).json({ success: false, message: "Leave request not found", errors: [] });
        if (leave.status !== "Pending") return res.status(409).json({ success: false, message: "Only pending leave requests can be reviewed", errors: [] });
        leave.status = data.status;
        leave.reviewComment = data.reviewComment;
        leave.reviewedBy = req.user._id;
        await leave.save();
        if (leave.employee?.user) {
            await Notification.create({
                recipient: leave.employee.user,
                title: `Leave request ${data.status.toLowerCase()}`,
                message: `Your leave request from ${leave.startDate.toISOString().slice(0, 10)} to ${leave.endDate.toISOString().slice(0, 10)} was ${data.status.toLowerCase()}`,
                type: "Leave",
            });
        }
        res.status(200).json({ success: true, message: `Leave request ${data.status.toLowerCase()} successfully`, data: { leave } });
    } catch (error) { next(error); }
};

export const cancelLeave = async (req, res, next) => {
    try {
        const employee = await Employee.findOne({ user: req.user._id });
        const leave = await Leave.findOne({ _id: req.params.id, employee: employee?._id });
        if (!leave) return res.status(404).json({ success: false, message: "Leave request not found", errors: [] });
        if (leave.status !== "Pending") return res.status(409).json({ success: false, message: "Only pending leave requests can be cancelled", errors: [] });
        leave.status = "Cancelled";
        await leave.save();
        res.status(200).json({ success: true, message: "Leave request cancelled successfully", data: { leave } });
    } catch (error) { next(error); }
};
