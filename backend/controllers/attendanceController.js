import { z } from "zod";
import Attendance from "../models/Attendance.js";
import Employee from "../models/Employee.js";
import mongoose from "mongoose";
import { parseBody } from "../utils/validate.js";
import { buildEmployeeScopeFilter, isEmployeeInUserScope } from "../utils/employeeScope.js";

const attendanceSchema = z.object({
    employee: z.string().optional(),
    date: z.coerce.date().optional(),
    status: z.enum(["Present", "Absent", "Half-day", "On Leave"]).optional(),
    notes: z.string().trim().max(1000).optional(),
});

const startOfDay = (value = new Date()) => {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
};

export const checkIn = async (req, res, next) => {
    try {
        const employee = await Employee.findOne({ user: req.user._id });
        if (!employee) return res.status(404).json({ success: false, message: "Employee record not found", errors: [] });
        const date = startOfDay();
        let attendance = await Attendance.findOne({ employee: employee._id, date });
        if (attendance?.checkIn) return res.status(409).json({ success: false, message: "Employee already checked in today", errors: [] });
        if (!attendance) {
            attendance = await Attendance.create({ employee: employee._id, date, status: "Present", checkIn: new Date() });
        } else {
            attendance.checkIn = new Date();
            attendance.status = "Present";
            await attendance.save();
        }
        res.status(200).json({ success: true, message: "Check-in recorded successfully", data: { attendance } });
    } catch (error) { next(error); }
};

export const checkOut = async (req, res, next) => {
    try {
        const employee = await Employee.findOne({ user: req.user._id });
        if (!employee) return res.status(404).json({ success: false, message: "Employee record not found", errors: [] });
        const date = startOfDay();
        const attendance = await Attendance.findOne({ employee: employee._id, date });
        if (!attendance?.checkIn) return res.status(400).json({ success: false, message: "Employee has not checked in today", errors: [] });
        if (attendance.checkOut) return res.status(409).json({ success: false, message: "Employee already checked out today", errors: [] });
        attendance.checkOut = new Date();
        attendance.workingHours = Number(((attendance.checkOut - attendance.checkIn) / 3600000).toFixed(2));
        await attendance.save();
        res.status(200).json({ success: true, message: "Check-out recorded successfully", data: { attendance } });
    } catch (error) { next(error); }
};

export const markAttendance = async (req, res, next) => {
    try {
        const data = parseBody(attendanceSchema, req.body);
        if (!data.employee) return res.status(400).json({ success: false, message: "Employee ID is required", errors: ["employee is required"] });
        if (!mongoose.isValidObjectId(data.employee)) return res.status(400).json({ success: false, message: "Invalid employee ID", errors: [] });
        if (!(await isEmployeeInUserScope(req.user, data.employee))) {
            return res.status(403).json({ success: false, message: "You cannot manage attendance outside your department", errors: [] });
        }
        const date = startOfDay(data.date);
        const attendance = await Attendance.findOneAndUpdate(
            { employee: data.employee, date },
            { $set: { status: data.status || "Present", notes: data.notes } },
            { returnDocument: "after", upsert: true, runValidators: true }
        );
        res.status(200).json({ success: true, message: "Attendance recorded successfully", data: { attendance } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "Attendance already exists for this employee and date", errors: [] });
        next(error);
    }
};

export const getAttendance = async (req, res, next) => {
    try {
        if (req.query.employee && !mongoose.isValidObjectId(req.query.employee)) {
            return res.status(400).json({ success: false, message: "Invalid employee ID", errors: [] });
        }
        const filter = await buildEmployeeScopeFilter(req.user, { requestedId: req.query.employee });
        if (req.query.status) filter.status = req.query.status;
        if (req.query.date) {
            const date = startOfDay(req.query.date);
            filter.date = date;
        }
        if (req.query.month) {
            const [year, month] = req.query.month.split("-").map(Number);
            if (year && month) {
                filter.date = { $gte: new Date(year, month - 1, 1), $lt: new Date(year, month, 1) };
            }
        }
        const records = await Attendance.find(filter)
            .populate({
                path: "employee",
                select: "employeeId designation department user",
                populate: { path: "user", select: "firstName lastName" },
            })
            .sort({ date: -1, createdAt: -1 });
        res.status(200).json({ success: true, message: "Attendance records retrieved successfully", data: { records } });
    } catch (error) { next(error); }
};

export const getMonthlySummary = async (req, res, next) => {
    try {
        const year = Number(req.query.year || new Date().getFullYear());
        const month = Number(req.query.month || new Date().getMonth() + 1);
        if (month < 1 || month > 12) return res.status(400).json({ success: false, message: "Month must be between 1 and 12", errors: [] });
        if (req.query.employee && !mongoose.isValidObjectId(req.query.employee)) {
            return res.status(400).json({ success: false, message: "Invalid employee ID", errors: [] });
        }
        const filter = {
            date: { $gte: new Date(year, month - 1, 1), $lt: new Date(year, month, 1) },
            ...await buildEmployeeScopeFilter(req.user, { requestedId: req.query.employee }),
        };
        const summary = await Attendance.aggregate([
            { $match: filter },
            { $group: { _id: "$employee", present: { $sum: { $cond: [{ $eq: ["$status", "Present"] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ["$status", "Absent"] }, 1, 0] } }, halfDay: { $sum: { $cond: [{ $eq: ["$status", "Half-day"] }, 1, 0] } }, onLeave: { $sum: { $cond: [{ $eq: ["$status", "On Leave"] }, 1, 0] } }, workingHours: { $sum: "$workingHours" } } },
        ]);
        res.status(200).json({ success: true, message: "Monthly attendance summary retrieved successfully", data: { summary } });
    } catch (error) { next(error); }
};
