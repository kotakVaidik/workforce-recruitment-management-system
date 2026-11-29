import { z } from "zod";
import Application from "../models/Application.js";
import Candidate from "../models/Candidate.js";
import Job from "../models/Job.js";
import Notification from "../models/Notification.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";

const applicationSchema = z.object({ coverLetter: z.string().trim().max(5000).optional() });
const statusSchema = z.object({
    status: z.enum(["Applied", "Under Review", "Shortlisted", "Rejected", "Selected", "Withdrawn"]),
    notes: z.string().trim().max(3000).optional(),
});

export const applyForJob = async (req, res, next) => {
    try {
        const data = parseBody(applicationSchema, req.body);
        const job = await Job.findById(req.params.jobId);
        if (!job) return res.status(404).json({ success: false, message: "Job not found", errors: [] });
        if (job.status !== "Open") return res.status(400).json({ success: false, message: "This job is not accepting applications", errors: [] });
        if (job.applicationDeadline && new Date(job.applicationDeadline) < new Date()) {
            return res.status(400).json({ success: false, message: "The application deadline has passed", errors: [] });
        }
        const candidate = await Candidate.findOne({ user: req.user._id });
        if (!candidate) return res.status(400).json({ success: false, message: "Create your candidate profile before applying", errors: [] });

        const application = await Application.create({
            job: job._id,
            candidate: candidate._id,
            applicant: req.user._id,
            coverLetter: data.coverLetter,
        });
        await Notification.create({
            recipient: job.createdBy,
            title: "New job application",
            message: `${req.user.firstName} ${req.user.lastName} applied for ${job.title}`,
            type: "Application",
            link: `/applications/${application._id}`,
        });
        res.status(201).json({ success: true, message: "Application submitted successfully", data: { application } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "You have already applied for this job", errors: [] });
        next(error);
    }
};

export const getApplications = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};
        if (req.query.status) filter.status = req.query.status;
        if (req.query.job) filter.job = req.query.job;
        if (req.query.candidate) filter.candidate = req.query.candidate;
        if (req.user.role === "candidate") filter.applicant = req.user._id;

        const [applications, total] = await Promise.all([
            Application.find(filter).populate("job", "title location status").populate("candidate").populate("applicant", "firstName lastName email").skip(skip).limit(limit).sort({ createdAt: -1 }),
            Application.countDocuments(filter),
        ]);
        res.status(200).json({
            success: true, message: "Applications retrieved successfully",
            data: { applications, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } },
        });
    } catch (error) { next(error); }
};

export const getApplicationById = async (req, res, next) => {
    try {
        const application = await Application.findById(req.params.id).populate("job").populate("candidate").populate("applicant", "firstName lastName email").populate("reviewedBy", "firstName lastName");
        if (!application) return res.status(404).json({ success: false, message: "Application not found", errors: [] });
        if (req.user.role === "candidate" && application.applicant._id.toString() !== req.user._id.toString()) {
            return res.status(403).json({ success: false, message: "You cannot view another candidate's application", errors: [] });
        }
        res.status(200).json({ success: true, message: "Application retrieved successfully", data: { application } });
    } catch (error) { next(error); }
};

export const updateApplicationStatus = async (req, res, next) => {
    try {
        const data = parseBody(statusSchema, req.body);
        const application = await Application.findById(req.params.id).populate("applicant", "firstName lastName");
        if (!application) return res.status(404).json({ success: false, message: "Application not found", errors: [] });
        application.status = data.status;
        application.notes = data.notes ?? application.notes;
        application.reviewedBy = req.user._id;
        application.reviewedAt = new Date();
        await application.save();
        await Notification.create({
            recipient: application.applicant._id,
            title: "Application status updated",
            message: `Your application status is now ${data.status}`,
            type: "Application",
            link: `/applications/${application._id}`,
        });
        res.status(200).json({ success: true, message: "Application status updated successfully", data: { application } });
    } catch (error) { next(error); }
};

export const withdrawApplication = async (req, res, next) => {
    try {
        const application = await Application.findOne({ _id: req.params.id, applicant: req.user._id });
        if (!application) return res.status(404).json({ success: false, message: "Application not found", errors: [] });
        if (application.status === "Withdrawn") return res.status(400).json({ success: false, message: "Application is already withdrawn", errors: [] });
        application.status = "Withdrawn";
        await application.save();
        res.status(200).json({ success: true, message: "Application withdrawn successfully", data: { application } });
    } catch (error) { next(error); }
};
