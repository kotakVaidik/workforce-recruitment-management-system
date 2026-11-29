import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Meeting from "../models/Meeting.js";
import {
    buildMeetingVisibilityFilter,
    canManageMeeting,
    createMeeting,
    getMeetings,
} from "../controllers/meetingController.js";

const responseStub = () => ({
    statusCode: 0,
    body: null,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    },
});

test("employees can only see meetings they organized or were invited to", () => {
    const userId = new mongoose.Types.ObjectId();

    assert.deepEqual(buildMeetingVisibilityFilter({ role: "employee", _id: userId }), {
        $or: [{ createdBy: userId }, { participants: userId }],
    });
});

test("department managers only see meetings they organized or were invited to", () => {
    const userId = new mongoose.Types.ObjectId();

    assert.deepEqual(buildMeetingVisibilityFilter({ role: "department_manager", _id: userId }), {
        $or: [{ createdBy: userId }, { participants: userId }],
    });
});

test("meeting date filters preserve employee visibility and exact ISO boundaries", async (t) => {
    const userId = new mongoose.Types.ObjectId();
    const startAtFrom = "2026-11-29T18:30:00.000Z";
    const startAtTo = "2026-11-30T18:30:00.000Z";
    let meetingFilter;
    const query = {
        populate() { return this; },
        skip() { return this; },
        limit() { return this; },
        sort() { return this; },
        then(resolve, reject) { return Promise.resolve([]).then(resolve, reject); },
    };
    t.mock.method(Meeting, "find", (filter) => {
        meetingFilter = filter;
        return query;
    });
    t.mock.method(Meeting, "countDocuments", async () => 0);

    const response = responseStub();
    await getMeetings({
        user: { role: "employee", _id: userId },
        query: { startAtFrom, startAtTo, page: "1", limit: "10" },
    }, response, (error) => {
        throw error;
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(meetingFilter, {
        $or: [{ createdBy: userId }, { participants: userId }],
        startAt: { $gte: new Date(startAtFrom), $lt: new Date(startAtTo) },
    });
});

test("HR and super admins have company-wide meeting visibility", () => {
    assert.deepEqual(buildMeetingVisibilityFilter({ role: "hr_manager", _id: new mongoose.Types.ObjectId() }), {});
    assert.deepEqual(buildMeetingVisibilityFilter({ role: "super_admin", _id: new mongoose.Types.ObjectId() }), {});
});

test("only the organizer or company meeting managers can modify a meeting", () => {
    const organizerId = new mongoose.Types.ObjectId();
    const attendeeId = new mongoose.Types.ObjectId();
    const meeting = { createdBy: organizerId };

    assert.equal(canManageMeeting(meeting, { role: "department_manager", _id: organizerId }), true);
    assert.equal(canManageMeeting(meeting, { role: "department_manager", _id: attendeeId }), false);
    assert.equal(canManageMeeting(meeting, { role: "hr_manager", _id: attendeeId }), true);
});

test("meeting model rejects an end time that is not after its start", async () => {
    const meeting = new Meeting({
        title: "Planning meeting",
        startAt: new Date("2026-12-01T10:00:00.000Z"),
        endAt: new Date("2026-12-01T10:00:00.000Z"),
        mode: "Phone",
        participants: [new mongoose.Types.ObjectId()],
        createdBy: new mongoose.Types.ObjectId(),
    });

    await assert.rejects(meeting.validate(), /Meeting end time must be after its start time/);
});

test("meeting creation rejects an end time before the start time", async () => {
    const startAt = new Date(Date.now() + 60 * 60 * 1000);
    const response = responseStub();

    await createMeeting({
        body: {
            title: "Planning meeting",
            startAt,
            endAt: startAt,
            mode: "Phone",
            participants: [String(new mongoose.Types.ObjectId())],
        },
        user: { role: "super_admin", _id: new mongoose.Types.ObjectId() },
    }, response, (error) => {
        throw error;
    });

    assert.equal(response.statusCode, 400);
    assert.match(response.body.errors[0], /end time must be after/);
});

test("video meeting creation requires a meeting link", async () => {
    const startAt = new Date(Date.now() + 60 * 60 * 1000);
    const response = responseStub();

    await createMeeting({
        body: {
            title: "Planning meeting",
            startAt,
            endAt: new Date(startAt.getTime() + 60 * 60 * 1000),
            mode: "Video",
            participants: [String(new mongoose.Types.ObjectId())],
        },
        user: { role: "super_admin", _id: new mongoose.Types.ObjectId() },
    }, response, (error) => {
        throw error;
    });

    assert.equal(response.statusCode, 400);
    assert.match(response.body.errors[0], /link is required/);
});
