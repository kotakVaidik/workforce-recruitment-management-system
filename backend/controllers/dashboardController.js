import Employee from "../models/Employee.js";
import Candidate from "../models/Candidate.js";
import Department from "../models/Department.js";
import Job from "../models/Job.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import Attendance from "../models/Attendance.js";
import Leave from "../models/Leave.js";
import Notification from "../models/Notification.js";
import Task from "../models/Task.js";
import Meeting from "../models/Meeting.js";

const startOfDay = (date) => {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    return start;
};

const getEmployeeDashboard = async (user) => {
    const employee = await Employee.findOne({ user: user._id })
        .select("employeeId designation employmentType joiningDate department user")
        .populate("user", "firstName lastName")
        .populate({
            path: "department",
            select: "name manager",
            populate: { path: "manager", select: "firstName lastName" },
        });

    if (!employee?.user || !employee.department) return null;

    const today = startOfDay(new Date());
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);

    const [
        todayAttendance,
        monthlyAttendance,
        leaveStats,
        upcomingLeaves,
        teammates,
        teammateCount,
        notifications,
        taskCounts,
        dueTodayTaskCount,
        overdueTaskCount,
        tasksForToday,
        upcomingMeetings,
    ] = await Promise.all([
        Attendance.findOne({ employee: employee._id, date: { $gte: today, $lt: tomorrow } })
            .select("checkIn checkOut status workingHours")
            .lean(),
        Attendance.aggregate([
            { $match: { employee: employee._id, date: { $gte: monthStart, $lt: nextMonth } } },
            {
                $group: {
                    _id: null,
                    presentDays: { $sum: { $cond: [{ $eq: ["$status", "Present"] }, 1, 0] } },
                    absentDays: { $sum: { $cond: [{ $eq: ["$status", "Absent"] }, 1, 0] } },
                    halfDays: { $sum: { $cond: [{ $eq: ["$status", "Half-day"] }, 1, 0] } },
                    onLeaveDays: { $sum: { $cond: [{ $eq: ["$status", "On Leave"] }, 1, 0] } },
                    workingHours: { $sum: { $ifNull: ["$workingHours", 0] } },
                },
            },
        ]),
        Leave.aggregate([
            { $match: { employee: employee._id } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        Leave.find({
            employee: employee._id,
            status: "Approved",
            endDate: { $gte: today },
        }).select("leaveType startDate endDate leaveDays").sort({ startDate: 1 }).limit(5).lean(),
        Employee.find({
            department: employee.department._id,
            employmentStatus: "Active",
            _id: { $ne: employee._id },
        }).select("designation user")
            .populate("user", "firstName lastName")
            .sort({ createdAt: 1 })
            .limit(10)
            .lean(),
        Employee.countDocuments({
            department: employee.department._id,
            employmentStatus: "Active",
            _id: { $ne: employee._id },
        }),
        Notification.find({ recipient: user._id })
            .select("title message type isRead link createdAt")
            .sort({ createdAt: -1 })
            .limit(5)
            .lean(),
        Task.aggregate([
            { $match: { assignedTo: employee._id } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        Task.countDocuments({
            assignedTo: employee._id,
            status: { $ne: "Completed" },
            dueDate: { $gte: today, $lt: tomorrow },
        }),
        Task.countDocuments({
            assignedTo: employee._id,
            status: { $ne: "Completed" },
            dueDate: { $lt: today },
        }),
        Task.find({
            assignedTo: employee._id,
            status: { $ne: "Completed" },
            $or: [
                { dueDate: { $gte: today, $lt: tomorrow } },
                { dueDate: { $lt: today } },
                { startDate: { $gte: today, $lt: tomorrow } },
            ],
        })
            .select("title description priority status startDate dueDate progress")
            .sort({ dueDate: 1 })
            .limit(10)
            .lean(),
        Meeting.find({
            participants: user._id,
            status: "Scheduled",
            startAt: { $gte: new Date() },
        })
            .select("title agenda startAt endAt mode meetingLink location createdBy")
            .populate("createdBy", "firstName lastName")
            .sort({ startAt: 1 })
            .limit(5)
            .lean(),
    ]);

    const leaveSummary = { pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    for (const item of leaveStats) {
        const status = item._id.toLowerCase();
        if (Object.hasOwn(leaveSummary, status)) leaveSummary[status] = item.count;
    }
    const taskSummary = {
        total: 0,
        dueToday: dueTodayTaskCount,
        completed: 0,
        pending: 0,
        inProgress: 0,
        underReview: 0,
        overdue: overdueTaskCount,
    };
    for (const item of taskCounts) {
        taskSummary.total += item.count;
        if (item._id === "Completed") taskSummary.completed = item.count;
        if (item._id === "To Do") taskSummary.pending = item.count;
        if (item._id === "In Progress") taskSummary.inProgress = item.count;
        if (item._id === "Under Review") taskSummary.underReview = item.count;
    }

    return {
        profile: {
            firstName: employee.user.firstName,
            lastName: employee.user.lastName,
            employeeId: employee.employeeId,
            designation: employee.designation,
            employmentType: employee.employmentType,
            joiningDate: employee.joiningDate,
            department: {
                id: employee.department._id,
                name: employee.department.name,
                manager: employee.department.manager,
            },
        },
        tasks: { summary: taskSummary, today: tasksForToday },
        meetings: upcomingMeetings,
        attendance: {
            today: todayAttendance,
            month: monthlyAttendance[0] || {
                presentDays: 0,
                absentDays: 0,
                halfDays: 0,
                onLeaveDays: 0,
                workingHours: 0,
            },
        },
        leave: { summary: leaveSummary, upcoming: upcomingLeaves },
        team: {
            total: teammateCount,
            manager: employee.department.manager,
            members: teammates
                .filter((member) => member.user)
                .map((member) => ({
                    firstName: member.user.firstName,
                    lastName: member.user.lastName,
                    designation: member.designation,
                })),
        },
        notifications,
    };
};

export const getDepartmentManagerDashboard = async (user) => {
    const departments = await Department.find({ manager: user._id })
        .select("_id name manager")
        .populate("manager", "firstName lastName")
        .lean();

    if (departments.length === 0) {
        console.warn(`[dashboard] Department Manager ${user._id} has no department assignment`);
        return { assignmentMissing: true };
    }
    if (departments.length > 1) {
        console.error(`[dashboard] Department Manager ${user._id} has multiple department assignments`);
        return { assignmentConflict: true };
    }

    const department = departments[0];
    const today = startOfDay(new Date());
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);

    const [
        totalEmployees,
        activeEmployees,
    ] = await Promise.all([
        Employee.countDocuments({ department: department._id }),
        Employee.find({ department: department._id, employmentStatus: "Active" })
            .select("employeeId designation employmentType joiningDate employmentStatus user")
            .populate("user", "firstName lastName email")
            .sort({ employeeId: 1 })
            .lean(),
    ]);

    const activeEmployeeIds = activeEmployees.map((employee) => employee._id);
    const [taskProgress, todayAttendance, monthlyAttendance, pendingLeaveCount, pendingLeaveRequests] = await Promise.all([
        activeEmployeeIds.length
            ? Task.aggregate([
                { $match: { assignedTo: { $in: activeEmployeeIds } } },
                {
                    $group: {
                        _id: "$assignedTo",
                        total: { $sum: 1 },
                        completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
                        inProgress: { $sum: { $cond: [{ $eq: ["$status", "In Progress"] }, 1, 0] } },
                        underReview: { $sum: { $cond: [{ $eq: ["$status", "Under Review"] }, 1, 0] } },
                        pending: { $sum: { $cond: [{ $eq: ["$status", "To Do"] }, 1, 0] } },
                        averageProgress: { $avg: { $ifNull: ["$progress", 0] } },
                    },
                },
            ])
            : [],
        activeEmployeeIds.length
            ? Attendance.aggregate([
                { $match: { employee: { $in: activeEmployeeIds }, date: { $gte: today, $lt: tomorrow } } },
                { $group: { _id: "$status", count: { $sum: 1 } } },
            ])
            : [],
        activeEmployeeIds.length
            ? Attendance.aggregate([
                { $match: { employee: { $in: activeEmployeeIds }, date: { $gte: monthStart, $lt: nextMonth } } },
                { $group: { _id: "$status", count: { $sum: 1 } } },
            ])
            : [],
        activeEmployeeIds.length
            ? Leave.countDocuments({ employee: { $in: activeEmployeeIds }, status: "Pending" })
            : 0,
        activeEmployeeIds.length
            ? Leave.find({ employee: { $in: activeEmployeeIds }, status: "Pending" })
                .select("employee leaveType startDate endDate leaveDays reason status")
                .populate({
                    path: "employee",
                    select: "employeeId designation user",
                    populate: { path: "user", select: "firstName lastName email" },
                })
                .sort({ createdAt: -1 })
                .limit(10)
                .lean()
            : [],
    ]);

    const taskByEmployee = new Map(taskProgress.map((item) => [String(item._id), item]));
    const taskSummary = taskProgress.reduce((summary, item) => {
        summary.total += item.total;
        summary.completed += item.completed;
        summary.inProgress += item.inProgress;
        summary.underReview += item.underReview;
        summary.pending += item.pending;
        return summary;
    }, { total: 0, completed: 0, inProgress: 0, underReview: 0, pending: 0 });
    const toAttendanceSummary = (rows) => rows.reduce((summary, row) => {
        const key = { "Present": "present", "Absent": "absent", "Half-day": "halfDay", "On Leave": "onLeave" }[row._id];
        if (key) summary[key] = row.count;
        return summary;
    }, { present: 0, absent: 0, halfDay: 0, onLeave: 0 });
    const todayAttendanceSummary = toAttendanceSummary(todayAttendance);
    todayAttendanceSummary.notRecorded = Math.max(
        0,
        activeEmployees.length
            - todayAttendanceSummary.present
            - todayAttendanceSummary.absent
            - todayAttendanceSummary.halfDay
            - todayAttendanceSummary.onLeave
    );

    return {
        assignmentMissing: false,
        department: {
            id: department._id,
            name: department.name,
            manager: department.manager,
        },
        employeeSummary: {
            total: totalEmployees,
            active: activeEmployees.length,
        },
        employeeDirectory: activeEmployees
            .filter((employee) => employee.user)
            .map((employee) => ({
                _id: employee._id,
                employeeId: employee.employeeId,
                firstName: employee.user.firstName,
                lastName: employee.user.lastName,
                email: employee.user.email,
                designation: employee.designation,
                employmentType: employee.employmentType,
                joiningDate: employee.joiningDate,
                taskProgress: taskByEmployee.get(String(employee._id)) || {
                    total: 0,
                    completed: 0,
                    inProgress: 0,
                    underReview: 0,
                    pending: 0,
                    averageProgress: 0,
                },
            })),
        tasks: { summary: taskSummary },
        attendance: {
            today: todayAttendanceSummary,
            month: toAttendanceSummary(monthlyAttendance),
        },
        pendingLeaveCount,
        pendingLeaveRequests,
    };
};

export const getManagerDashboard = async (req, res, next) => {
    try {
        const dashboard = await getDepartmentManagerDashboard(req.user);
        return res.status(200).json({
            success: true,
            message: dashboard.assignmentMissing
                ? "Department assignment required"
                : "Department Manager dashboard data retrieved successfully",
            data: dashboard,
        });
    } catch (error) {
        next(error);
    }
};

export const getDashboard = async (req, res, next) => {
    try {
        if (req.user.role === "employee") {
            const dashboard = await getEmployeeDashboard(req.user);
            if (!dashboard) {
                return res.status(404).json({
                    success: false,
                    message: "Employee record not found",
                    errors: [],
                });
            }
            return res.status(200).json({
                success: true,
                message: "Employee dashboard data retrieved successfully",
                data: dashboard,
            });
        }
        if (req.user.role === "department_manager") {
            const dashboard = await getDepartmentManagerDashboard(req.user);
            return res.status(200).json({
                success: true,
                message: dashboard.assignmentMissing
                    ? "Department assignment required"
                    : "Department Manager dashboard data retrieved successfully",
                data: dashboard,
            });
        }

        const now = new Date();
        const [
            totalEmployees,
            totalCandidates,
            totalDepartments,
            totalOpenJobs,
            totalApplications,
            applicationStats,
            upcomingInterviews,
            attendanceStats,
            pendingLeaveRequests,
            leaveStats,
        ] = await Promise.all([
            Employee.countDocuments({ employmentStatus: "Active" }),
            Candidate.countDocuments(),
            Department.countDocuments(),
            Job.countDocuments({ status: "Open" }),
            Application.countDocuments(),
            Application.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
            Interview.find({ status: "Scheduled", scheduledAt: { $gte: now } })
                .populate("candidate")
                .populate("job", "title")
                .sort({ scheduledAt: 1 })
                .limit(10),
            Attendance.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
            Leave.countDocuments({ status: "Pending" }),
            Leave.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
        ]);

        res.status(200).json({
            success: true,
            message: "Dashboard data retrieved successfully",
            data: {
                totals: { totalEmployees, totalCandidates, totalDepartments, totalOpenJobs, totalApplications },
                applicationStats,
                upcomingInterviews,
                attendanceStats,
                leaveRequests: { pendingLeaveRequests, leaveStats },
            },
        });
    } catch (error) { next(error); }
};
