import dotenv from "dotenv";
import mongoose from "mongoose";
import Application from "../models/Application.js";
import Attendance from "../models/Attendance.js";
import Candidate from "../models/Candidate.js";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import Interview from "../models/Interview.js";
import Job from "../models/Job.js";
import Leave from "../models/Leave.js";
import Meeting from "../models/Meeting.js";
import Notification from "../models/Notification.js";
import OtpChallenge from "../models/OtpChallenge.js";
import Task from "../models/Task.js";
import User from "../models/User.js";

dotenv.config();

const isConfirmed = process.argv.includes("--confirm");

if (!isConfirmed) {
    console.error("Refusing to remove demo data. Re-run with --confirm.");
    process.exit(1);
}

if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI must be set.");
    process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);

const demoUsers = await User.find({
    email: /@northstar\.example\.test$/i,
    role: { $ne: "super_admin" },
}).select("_id");
const demoUserIds = demoUsers.map((user) => user._id);

const demoCandidates = await Candidate.find({ user: { $in: demoUserIds } }).select("_id");
const demoEmployees = await Employee.find({ user: { $in: demoUserIds } }).select("_id");
const demoJobs = await Job.find({ title: /^\[Demo\]/ }).select("_id");
const demoDepartments = await Department.find({ name: /^Northstar Demo - / }).select("_id");

const candidateIds = demoCandidates.map((candidate) => candidate._id);
const employeeIds = demoEmployees.map((employee) => employee._id);
const jobIds = demoJobs.map((job) => job._id);

await Interview.deleteMany({
    $or: [
        { candidate: { $in: candidateIds } },
        { job: { $in: jobIds } },
        { createdBy: { $in: demoUserIds } },
        { interviewers: { $in: demoUserIds } },
    ],
});
await Application.deleteMany({
    $or: [
        { applicant: { $in: demoUserIds } },
        { candidate: { $in: candidateIds } },
        { job: { $in: jobIds } },
        { coverLetter: /\[Demo seed v1\]/ },
    ],
});
await Attendance.deleteMany({
    $or: [
        { employee: { $in: employeeIds } },
        { notes: /\[Demo seed v1\]/ },
    ],
});
await Leave.deleteMany({
    $or: [
        { employee: { $in: employeeIds } },
        { reason: /\[Demo seed v1\]/ },
    ],
});
await Meeting.deleteMany({
    $or: [
        { createdBy: { $in: demoUserIds } },
        { participants: { $in: demoUserIds } },
    ],
});
await Notification.deleteMany({
    $or: [
        { recipient: { $in: demoUserIds } },
        { message: /\[Demo seed v1\]/ },
    ],
});
await Task.deleteMany({
    $or: [
        { assignedTo: { $in: employeeIds } },
        { assignedBy: { $in: demoUserIds } },
        { department: { $in: demoDepartments.map((department) => department._id) } },
    ],
});
await Candidate.deleteMany({ _id: { $in: candidateIds } });
await Employee.deleteMany({ _id: { $in: employeeIds } });
await Job.deleteMany({ _id: { $in: jobIds } });
await Department.deleteMany({ _id: { $in: demoDepartments.map((department) => department._id) } });
await OtpChallenge.deleteMany({ email: /@northstar\.example\.test$/i });
await User.deleteMany({
    _id: { $in: demoUserIds },
});

console.log("Targeted demo cleanup complete. The super-admin account was preserved.");
await mongoose.disconnect();
