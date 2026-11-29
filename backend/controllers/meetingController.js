import mongoose from "mongoose";
import { z } from "zod";
import Employee from "../models/Employee.js";
import Meeting from "../models/Meeting.js";
import Notification from "../models/Notification.js";
import { getScopedEmployeeIds } from "../utils/employeeScope.js";
import { getPagination } from "../utils/pagination.js";
import { normalizeRole } from "../middleware/roleMiddleware.js";

const emptyToUndefined = (value) => value === "" ? undefined : value;

const meetingFields = z.object({
    title: z.string().trim().min(1).max(150),
    agenda: z.string().trim().max(3000).optional().default(""),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    mode: z.enum(["In-person", "Phone", "Video"]),
    meetingLink: z.preprocess(emptyToUndefined, z.string().trim().url().optional()),
    location: z.preprocess(emptyToUndefined, z.string().trim().max(250).optional()),
    participants: z.array(z.string().trim().min(1)).min(1).max(50),
});

const validateCompleteMeeting = (data, context) => {
    if (data.endAt <= data.startAt) {
        context.addIssue({ code: "custom", message: "Meeting end time must be after its start time", path: ["endAt"] });
    }
    if (data.mode === "Video" && !data.meetingLink) {
        context.addIssue({ code: "custom", message: "A meeting link is required for video meetings", path: ["meetingLink"] });
    }
    if (data.mode === "In-person" && !data.location) {
        context.addIssue({ code: "custom", message: "A location is required for in-person meetings", path: ["location"] });
    }
};

const createMeetingSchema = meetingFields.superRefine(validateCompleteMeeting);
const updateMeetingSchema = meetingFields.partial()
    .refine((data) => Object.keys(data).length > 0, {
        message: "Provide at least one meeting field to update",
    })
    .superRefine((data, context) => {
        if (data.startAt && data.endAt && data.endAt <= data.startAt) {
            context.addIssue({
                code: "custom",
                message: "Meeting end time must be after its start time",
                path: ["endAt"],
            });
        }
    });

const isCompanyMeetingManager = (user) =>
    ["super_admin", "hr_manager"].includes(normalizeRole(user.role));

export const buildMeetingVisibilityFilter = (user) => {
    if (isCompanyMeetingManager(user)) return {};
    return { $or: [{ createdBy: user._id }, { participants: user._id }] };
};

const populateMeeting = (query) => query
    .populate("participants", "firstName lastName email role")
    .populate("createdBy", "firstName lastName");

const validateParticipants = async (participants, user, organizerId = user._id) => {
    if (participants.some((participant) => !mongoose.isValidObjectId(participant))) {
        return { error: { status: 400, message: "Invalid participant ID" } };
    }

    const participantIds = [...new Set(participants.map(String))];
    const employees = await Employee.find({
        user: { $in: participantIds },
        employmentStatus: "Active",
    }).select("_id user").lean();
    if (employees.length !== participantIds.length) {
        return { error: { status: 400, message: "All meeting participants must be active employees" } };
    }

    if (normalizeRole(user.role) === "department_manager") {
        const scopedEmployeeIds = await getScopedEmployeeIds(user);
        const scopedSet = new Set((scopedEmployeeIds || []).map(String));
        if (employees.some((employee) => !scopedSet.has(String(employee._id)))) {
            return { error: { status: 403, message: "You can only invite employees in your managed departments" } };
        }
    }

    return {
        participantIds: [...new Set([...participantIds, String(organizerId)])],
    };
};

export const canManageMeeting = (meeting, user) =>
    isCompanyMeetingManager(user) || String(meeting.createdBy) === String(user._id);

const notifyParticipants = async (meeting, recipients, title, message, actorId) => {
    const uniqueRecipients = [...new Set(recipients.map(String))]
        .filter((recipient) => recipient !== String(actorId));
    if (uniqueRecipients.length === 0) return;
    await Notification.insertMany(uniqueRecipients.map((recipient) => ({
        recipient,
        title,
        message,
        type: "Meeting",
        link: "/app/meetings",
    })));
};

const sendValidationError = (res, result, message) => res.status(400).json({
    success: false,
    message,
    errors: result.error.issues.map((issue) => issue.message),
});

export const getMeetings = async (req, res, next) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = buildMeetingVisibilityFilter(req.user);
        if (req.query.status) {
            const allowedStatuses = ["Scheduled", "Completed", "Cancelled"];
            if (!allowedStatuses.includes(req.query.status)) {
                return res.status(400).json({ success: false, message: "Invalid meeting status", errors: [] });
            }
            filter.status = req.query.status;
        }
        if (req.query.startAtFrom !== undefined || req.query.startAtTo !== undefined) {
            const startAtFrom = req.query.startAtFrom;
            const startAtTo = req.query.startAtTo;
            const start = new Date(startAtFrom);
            const end = new Date(startAtTo);
            const validIsoDate = (value, date) =>
                typeof value === "string" &&
                !Number.isNaN(date.getTime()) &&
                date.toISOString() === value;
            const rangeHours = (end.getTime() - start.getTime()) / (60 * 60 * 1000);
            if (
                !validIsoDate(startAtFrom, start) ||
                !validIsoDate(startAtTo, end) ||
                rangeHours <= 0 ||
                rangeHours > 26
            ) {
                return res.status(400).json({ success: false, message: "Invalid meeting date range", errors: [] });
            }
            filter.startAt = { $gte: start, $lt: end };
        }
        if (req.query.search) {
            const search = String(req.query.search).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.title = new RegExp(search, "i");
        }

        const [meetings, total] = await Promise.all([
            populateMeeting(Meeting.find(filter).skip(skip).limit(limit).sort({ startAt: 1 })),
            Meeting.countDocuments(filter),
        ]);
        return res.status(200).json({
            success: true,
            message: "Meetings retrieved successfully",
            data: { meetings, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } },
        });
    } catch (error) {
        return next(error);
    }
};

export const getMeetingById = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid meeting ID", errors: [] });
        }
        const meeting = await populateMeeting(Meeting.findOne({
            _id: req.params.id,
            ...buildMeetingVisibilityFilter(req.user),
        }));
        if (!meeting) return res.status(404).json({ success: false, message: "Meeting not found", errors: [] });
        return res.status(200).json({ success: true, message: "Meeting retrieved successfully", data: { meeting } });
    } catch (error) {
        return next(error);
    }
};

export const createMeeting = async (req, res, next) => {
    try {
        const validation = createMeetingSchema.safeParse(req.body);
        if (!validation.success) return sendValidationError(res, validation, "Invalid meeting details");
        if (validation.data.startAt <= new Date()) {
            return res.status(400).json({ success: false, message: "Meeting start time must be in the future", errors: [] });
        }

        const participants = await validateParticipants(validation.data.participants, req.user);
        if (participants.error) {
            return res.status(participants.error.status).json({
                success: false,
                message: participants.error.message,
                errors: [],
            });
        }

        const meeting = await Meeting.create({
            ...validation.data,
            participants: participants.participantIds,
            createdBy: req.user._id,
        });
        await notifyParticipants(
            meeting,
            participants.participantIds,
            "You’re invited to a meeting",
            `${req.user.firstName} scheduled "${meeting.title}".`,
            req.user._id,
        );
        const populatedMeeting = await populateMeeting(Meeting.findById(meeting._id));
        return res.status(201).json({
            success: true,
            message: "Meeting scheduled successfully",
            data: { meeting: populatedMeeting },
        });
    } catch (error) {
        return next(error);
    }
};

export const updateMeeting = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid meeting ID", errors: [] });
        }
        const validation = updateMeetingSchema.safeParse(req.body);
        if (!validation.success) return sendValidationError(res, validation, "Invalid meeting details");

        const meeting = await Meeting.findOne({
            _id: req.params.id,
            ...buildMeetingVisibilityFilter(req.user),
        });
        if (!meeting) return res.status(404).json({ success: false, message: "Meeting not found", errors: [] });
        if (!canManageMeeting(meeting, req.user)) {
            return res.status(403).json({ success: false, message: "Only the meeting organizer can edit it", errors: [] });
        }
        if (meeting.status !== "Scheduled") {
            return res.status(409).json({ success: false, message: "Completed or cancelled meetings cannot be edited", errors: [] });
        }

        const changes = validation.data;
        let participantIds = meeting.participants.map(String);
        if (changes.participants) {
            const participants = await validateParticipants(changes.participants, req.user, meeting.createdBy);
            if (participants.error) {
                return res.status(participants.error.status).json({
                    success: false,
                    message: participants.error.message,
                    errors: [],
                });
            }
            participantIds = participants.participantIds;
        }
        const startAt = changes.startAt || meeting.startAt;
        const endAt = changes.endAt || meeting.endAt;
        const mode = changes.mode || meeting.mode;
        const meetingLink = changes.meetingLink === undefined ? meeting.meetingLink : changes.meetingLink;
        const location = changes.location === undefined ? meeting.location : changes.location;
        if (endAt <= startAt) {
            return res.status(400).json({ success: false, message: "Meeting end time must be after its start time", errors: [] });
        }
        if (mode === "Video" && !meetingLink) {
            return res.status(400).json({ success: false, message: "A meeting link is required for video meetings", errors: [] });
        }
        if (mode === "In-person" && !location) {
            return res.status(400).json({ success: false, message: "A location is required for in-person meetings", errors: [] });
        }

        Object.assign(meeting, changes, { participants: participantIds });
        await meeting.save();
        await notifyParticipants(
            meeting,
            participantIds,
            "Meeting updated",
            `${req.user.firstName} updated "${meeting.title}".`,
            req.user._id,
        );
        const populatedMeeting = await populateMeeting(Meeting.findById(meeting._id));
        return res.status(200).json({
            success: true,
            message: "Meeting updated successfully",
            data: { meeting: populatedMeeting },
        });
    } catch (error) {
        return next(error);
    }
};

export const cancelMeeting = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid meeting ID", errors: [] });
        }
        const meeting = await Meeting.findOne({
            _id: req.params.id,
            ...buildMeetingVisibilityFilter(req.user),
        });
        if (!meeting) return res.status(404).json({ success: false, message: "Meeting not found", errors: [] });
        if (!canManageMeeting(meeting, req.user)) {
            return res.status(403).json({ success: false, message: "Only the meeting organizer can cancel it", errors: [] });
        }
        if (meeting.status !== "Scheduled") {
            return res.status(409).json({ success: false, message: "Only scheduled meetings can be cancelled", errors: [] });
        }
        meeting.status = "Cancelled";
        await meeting.save();
        await notifyParticipants(
            meeting,
            meeting.participants,
            "Meeting cancelled",
            `"${meeting.title}" has been cancelled.`,
            req.user._id,
        );
        return res.status(200).json({ success: true, message: "Meeting cancelled successfully", data: { meeting } });
    } catch (error) {
        return next(error);
    }
};

export const completeMeeting = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid meeting ID", errors: [] });
        }
        const meeting = await Meeting.findOne({
            _id: req.params.id,
            ...buildMeetingVisibilityFilter(req.user),
        });
        if (!meeting) return res.status(404).json({ success: false, message: "Meeting not found", errors: [] });
        if (!canManageMeeting(meeting, req.user)) {
            return res.status(403).json({ success: false, message: "Only the meeting organizer can complete it", errors: [] });
        }
        if (meeting.status !== "Scheduled" || meeting.endAt > new Date()) {
            return res.status(409).json({ success: false, message: "Only ended scheduled meetings can be marked complete", errors: [] });
        }
        meeting.status = "Completed";
        await meeting.save();
        return res.status(200).json({ success: true, message: "Meeting marked as completed", data: { meeting } });
    } catch (error) {
        return next(error);
    }
};
