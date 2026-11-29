import { z } from "zod";
import Candidate from "../models/Candidate.js";
import { parseBody } from "../utils/validate.js";
import { getPagination } from "../utils/pagination.js";

const candidateSchema = z.object({
    phone: z.string().trim().max(20).optional(),
    address: z.string().trim().max(300).optional(),
    dateOfBirth: z.coerce.date().optional(),
    gender: z.enum(["Male", "Female", "Other", "Prefer not to say"]).optional(),
    education: z.array(z.object({
        institution: z.string().trim().optional(),
        degree: z.string().trim().optional(),
        fieldOfStudy: z.string().trim().optional(),
        startYear: z.coerce.number().int().min(1900).max(2100).optional(),
        endYear: z.coerce.number().int().min(1900).max(2100).optional(),
    })).optional(),
    skills: z.array(z.string().trim().min(1)).optional(),
    experience: z.array(z.object({
        company: z.string().trim().optional(),
        position: z.string().trim().optional(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
        isCurrent: z.boolean().optional(),
        description: z.string().trim().optional(),
    })).optional(),
    resumeUrl: z.string().trim().url().optional(),
    portfolioUrl: z.string().trim().url().optional(),
});

export const upsertMyCandidateProfile = async (req, res, next) => {
    try {
        const data = parseBody(candidateSchema, req.body);
        const candidate = await Candidate.findOneAndUpdate(
            { user: req.user._id },
            { $set: { ...data, user: req.user._id } },
            { returnDocument: "after", upsert: true, runValidators: true }
        ).populate("user", "firstName lastName email role");
        res.status(200).json({ success: true, message: "Candidate profile saved successfully", data: { candidate } });
    } catch (error) { next(error); }
};

export const getMyCandidateProfile = async (req, res, next) => {
    try {
        const candidate = await Candidate.findOne({ user: req.user._id }).populate("user", "firstName lastName email role");
        if (!candidate) return res.status(404).json({ success: false, message: "Candidate profile not found", errors: [] });
        res.status(200).json({ success: true, message: "Candidate profile retrieved successfully", data: { candidate } });
    } catch (error) { next(error); }
};

export const getCandidates = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = {};
        if (req.query.skill) filter.skills = new RegExp(req.query.skill, "i");
        const [candidates, total] = await Promise.all([
            Candidate.find(filter).populate("user", "firstName lastName email isActive").skip(skip).limit(limit).sort({ createdAt: -1 }),
            Candidate.countDocuments(filter),
        ]);
        res.status(200).json({
            success: true, message: "Candidates retrieved successfully",
            data: { candidates, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } },
        });
    } catch (error) { next(error); }
};

export const getCandidateById = async (req, res, next) => {
    try {
        const candidate = await Candidate.findById(req.params.id).populate("user", "firstName lastName email role isActive");
        if (!candidate) return res.status(404).json({ success: false, message: "Candidate profile not found", errors: [] });
        res.status(200).json({ success: true, message: "Candidate profile retrieved successfully", data: { candidate } });
    } catch (error) { next(error); }
};

export const deleteCandidate = async (req, res, next) => {
    try {
        const candidate = await Candidate.findByIdAndDelete(req.params.id);
        if (!candidate) return res.status(404).json({ success: false, message: "Candidate profile not found", errors: [] });
        res.status(200).json({ success: true, message: "Candidate profile deleted successfully", data: {} });
    } catch (error) { next(error); }
};
