import { z } from "zod";
import Interview from "../models/Interview.js";
import Application from "../models/Application.js";
import Candidate from "../models/Candidate.js";
import Notification from "../models/Notification.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";

const interviewSchema = z.object({
    application: z.string().min(1),
    scheduledAt: z.coerce.date(),
    durationMinutes: z.coerce.number().int().min(15).max(480).default(60),
    mode: z.enum(["In-person", "Phone", "Video"]),
    meetingLink: z.string().trim().url().optional(),
    location: z.string().trim().optional(),
    interviewers: z.array(z.string().min(1)).optional(),
    status: z.enum(["Scheduled", "Completed", "Cancelled", "Rescheduled"]).optional(),
    feedback: z.string().trim().max(5000).optional(),
    result: z.enum(["Pending", "Pass", "Fail", "Hold"]).optional(),
}).refine((data) => data.mode !== "Video" || data.meetingLink, { message: "Meeting link is required for video interviews", path: ["meetingLink"] });

export const scheduleInterview = async (req, res, next) => {
    try {
        const data = parseBody(interviewSchema, req.body);
        const application = await Application.findById(data.application).populate("candidate").populate("applicant", "firstName lastName");
        if (!application) return res.status(404).json({ success: false, message: "Application not found", errors: [] });
        const interview = await Interview.create({
            ...data,
            candidate: application.candidate._id,
            job: application.job,
            createdBy: req.user._id,
        });
        await Notification.create({
            recipient: application.applicant._id,
            title: "Interview scheduled",
            message: `An interview has been scheduled for ${new Date(data.scheduledAt).toLocaleString()}`,
            type: "Interview",
            link: `/interviews/${interview._id}`,
        });
        res.status(201).json({ success: true, message: "Interview scheduled successfully", data: { interview } });
    } catch (error) { next(error); }
};

export const getInterviews = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};
        if (req.user.role === "candidate") {
            const candidate = await Candidate.findOne({ user: req.user._id });
            if (!candidate) {
                return res.status(404).json({ success: false, message: "Candidate profile not found", errors: [] });
            }
            filter.candidate = candidate._id;
        }
        if (req.query.status) filter.status = req.query.status;
        if (req.query.job) filter.job = req.query.job;
        if (req.query.candidate) filter.candidate = req.query.candidate;
        const [interviews, total] = await Promise.all([
            Interview.find(filter).populate("candidate").populate("job", "title").populate("interviewers", "firstName lastName").skip(skip).limit(limit).sort({ scheduledAt: 1 }),
            Interview.countDocuments(filter),
        ]);
        res.status(200).json({ success: true, message: "Interviews retrieved successfully", data: { interviews, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } } });
    } catch (error) { next(error); }
};

export const getInterviewById = async (req, res, next) => {
    try {
        const interview = await Interview.findById(req.params.id).populate("candidate").populate("job", "title").populate("interviewers", "firstName lastName");
        if (!interview) return res.status(404).json({ success: false, message: "Interview not found", errors: [] });
        res.status(200).json({ success: true, message: "Interview retrieved successfully", data: { interview } });
    } catch (error) { next(error); }
};

export const updateInterview = async (req, res, next) => {
    try {
        const data = parseBody(interviewSchema.partial(), req.body);
        const interview = await Interview.findByIdAndUpdate(req.params.id, data, { returnDocument: "after", runValidators: true });
        if (!interview) return res.status(404).json({ success: false, message: "Interview not found", errors: [] });
        res.status(200).json({ success: true, message: "Interview updated successfully", data: { interview } });
    } catch (error) { next(error); }
};

export const cancelInterview = async (req, res, next) => {
    try {
        const interview = await Interview.findByIdAndUpdate(req.params.id, { status: "Cancelled" }, { returnDocument: "after" });
        if (!interview) return res.status(404).json({ success: false, message: "Interview not found", errors: [] });
        res.status(200).json({ success: true, message: "Interview cancelled successfully", data: { interview } });
    } catch (error) { next(error); }
};
