import { z } from "zod";
import Job from "../models/Job.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";

const jobSchema = z.object({
    title: z.string().trim().min(1).max(150),
    description: z.string().trim().min(1),
    department: z.string().min(1),
    location: z.string().trim().min(1),
    employmentType: z.enum(["Full-time", "Part-time", "Contract", "Internship", "Temporary"]),
    experienceRequired: z.coerce.number().min(0).default(0),
    salary: z.object({
        min: z.coerce.number().min(0).optional(),
        max: z.coerce.number().min(0).optional(),
        currency: z.string().trim().max(10).optional(),
    }).optional(),
    requiredSkills: z.array(z.string().trim().min(1)).default([]),
    vacancies: z.coerce.number().int().min(1).default(1),
    applicationDeadline: z.coerce.date(),
    status: z.enum(["Open", "Closed", "Draft"]).default("Draft"),
});

const updateJobSchema = jobSchema.partial();

export const createJob = async (req, res, next) => {
    try {
        const data = parseBody(jobSchema, req.body);
        const job = await Job.create({ ...data, createdBy: req.user._id });
        res.status(201).json({ success: true, message: "Job created successfully", data: { job } });
    } catch (error) { next(error); }
};

export const getJobs = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};
        if (req.query.status) filter.status = req.query.status;
        if (req.query.department) filter.department = req.query.department;
        if (req.query.location) filter.location = new RegExp(req.query.location, "i");
        if (req.query.employmentType) filter.employmentType = req.query.employmentType;
        if (req.query.search) filter.$text = { $search: req.query.search };

        const [jobs, total] = await Promise.all([
            Job.find(filter).populate("department", "name").populate("createdBy", "firstName lastName").sort({ createdAt: -1 }).skip(skip).limit(limit),
            Job.countDocuments(filter),
        ]);
        res.status(200).json({
            success: true,
            message: "Jobs retrieved successfully",
            data: { jobs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } },
        });
    } catch (error) { next(error); }
};

export const getJobById = async (req, res, next) => {
    try {
        const job = await Job.findById(req.params.id).populate("department", "name description").populate("createdBy", "firstName lastName email");
        if (!job) return res.status(404).json({ success: false, message: "Job not found", errors: [] });
        res.status(200).json({ success: true, message: "Job retrieved successfully", data: { job } });
    } catch (error) {
        if (error.name === "CastError") return res.status(400).json({ success: false, message: "Invalid job ID", errors: [] });
        next(error);
    }
};

export const updateJob = async (req, res, next) => {
    try {
        const data = parseBody(updateJobSchema, req.body);
        const job = await Job.findByIdAndUpdate(req.params.id, data, { returnDocument: "after", runValidators: true });
        if (!job) return res.status(404).json({ success: false, message: "Job not found", errors: [] });
        res.status(200).json({ success: true, message: "Job updated successfully", data: { job } });
    } catch (error) {
        if (error.name === "CastError") return res.status(400).json({ success: false, message: "Invalid job ID", errors: [] });
        next(error);
    }
};

export const deleteJob = async (req, res, next) => {
    try {
        const job = await Job.findByIdAndDelete(req.params.id);
        if (!job) return res.status(404).json({ success: false, message: "Job not found", errors: [] });
        res.status(200).json({ success: true, message: "Job deleted successfully", data: {} });
    } catch (error) {
        if (error.name === "CastError") return res.status(400).json({ success: false, message: "Invalid job ID", errors: [] });
        next(error);
    }
};
