import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import Task from "../models/Task.js";
import { updateTaskProgress } from "../controllers/taskController.js";
import { buildEmployeeScopeFilter } from "../utils/employeeScope.js";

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

test("employee task scope cannot be widened with another employee ID", async (t) => {
    const ownEmployeeId = new mongoose.Types.ObjectId();
    const requestedEmployeeId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    t.mock.method(Employee, "findOne", () => ({
        select() {
            return this;
        },
        async lean() {
            return { _id: ownEmployeeId };
        },
    }));

    const filter = await buildEmployeeScopeFilter(
        { role: "employee", _id: userId },
        { field: "assignedTo", requestedId: requestedEmployeeId }
    );

    assert.deepEqual(filter, { assignedTo: { $in: [] } });
});

test("department manager task scope includes only employees in managed departments", async (t) => {
    const departmentId = new mongoose.Types.ObjectId();
    const employeeId = new mongoose.Types.ObjectId();
    const managerId = new mongoose.Types.ObjectId();
    t.mock.method(Department, "distinct", async () => [departmentId]);
    t.mock.method(Employee, "distinct", async () => [employeeId]);

    const filter = await buildEmployeeScopeFilter(
        { role: "department_manager", _id: managerId },
        { field: "assignedTo" }
    );

    assert.deepEqual(filter, { assignedTo: { $in: [employeeId] } });
});

test("employee progress cannot be submitted for another employee's task", async (t) => {
    const userId = new mongoose.Types.ObjectId();
    const ownEmployeeId = new mongoose.Types.ObjectId();
    const taskId = new mongoose.Types.ObjectId();
    let taskFilter;
    t.mock.method(Employee, "findOne", () => ({
        select() {
            return this;
        },
        async lean() {
            return { _id: ownEmployeeId };
        },
    }));
    t.mock.method(Task, "findOne", async (filter) => {
        taskFilter = filter;
        return null;
    });

    const response = responseStub();
    await updateTaskProgress({
        params: { id: String(taskId) },
        user: { role: "employee", _id: userId },
        body: { status: "In Progress", progress: 50, note: "Working on it" },
    }, response, (error) => {
        throw error;
    });

    assert.equal(response.statusCode, 404);
    assert.deepEqual(taskFilter.assignedTo, { $in: [ownEmployeeId] });
});

test("employee cannot submit task for review before reaching full progress", async () => {
    const response = responseStub();
    await updateTaskProgress({
        params: { id: String(new mongoose.Types.ObjectId()) },
        user: { role: "employee", _id: new mongoose.Types.ObjectId() },
        body: { status: "Under Review", progress: 90 },
    }, response, (error) => {
        throw error;
    });

    assert.equal(response.statusCode, 400);
    assert.match(response.body.errors[0], /100%/);
});

test("task model rejects a due date before the start date", async () => {
    const task = new Task({
        title: "Test task",
        description: "Test description",
        assignedTo: new mongoose.Types.ObjectId(),
        assignedBy: new mongoose.Types.ObjectId(),
        department: new mongoose.Types.ObjectId(),
        startDate: new Date("2026-01-02T00:00:00.000Z"),
        dueDate: new Date("2026-01-01T00:00:00.000Z"),
    });

    await assert.rejects(task.validate(), /Due date cannot be before the start date/);
});
