import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import User from "../models/User.js";
import Task from "../models/Task.js";
import Attendance from "../models/Attendance.js";
import Leave from "../models/Leave.js";
import employeeRoutes from "../routes/employeeRoutes.js";
import departmentRoutes from "../routes/departmentRoutes.js";
import { createDepartment, updateDepartment } from "../controllers/departmentController.js";
import { getDashboard, getManagerDashboard } from "../controllers/dashboardController.js";
import { createAccountInvitation } from "../controllers/authController.js";
import dashboardRoutes from "../routes/dashboardRoutes.js";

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

const queryStub = (result) => ({
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean() { return Promise.resolve(result); },
    then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
});

test("department assignment accepts only an active Department Manager", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    const departmentId = new mongoose.Types.ObjectId();
    let createdDepartment;
    t.mock.method(User, "findOne", () => queryStub({ _id: managerId }));
    t.mock.method(Department, "findOne", () => queryStub(null));
    t.mock.method(Department, "create", async (data) => {
        createdDepartment = data;
        return { _id: departmentId, ...data };
    });

    const response = responseStub();
    await createDepartment({
        body: { name: "IT", manager: String(managerId) },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 201);
    assert.equal(String(createdDepartment.manager), String(managerId));
    assert.equal(new Department(createdDepartment).status, "Active");
});

test("department assignment rejects users without the active Department Manager role", async (t) => {
    t.mock.method(User, "findOne", () => queryStub(null));
    const response = responseStub();

    await createDepartment({
        body: { name: "Finance", manager: String(new mongoose.Types.ObjectId()) },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 400);
    assert.match(response.body.message, /active Department Manager/);
});

test("a manager cannot be assigned to more than one department", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    t.mock.method(User, "findOne", () => queryStub({ _id: managerId }));
    t.mock.method(Department, "findOne", () => queryStub({ name: "IT" }));

    const response = responseStub();
    await createDepartment({
        body: { name: "Finance", manager: String(managerId) },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /already assigned to IT/);
});

test("department manager changes validate the selected account before saving", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    const departmentId = new mongoose.Types.ObjectId();
    const existing = {
        _id: departmentId,
        name: "IT",
        manager: null,
        async save() {},
        async populate() {},
    };
    t.mock.method(Department, "findById", async () => existing);
    t.mock.method(User, "findOne", () => queryStub({ _id: managerId }));
    t.mock.method(Department, "findOne", () => queryStub(null));

    const response = responseStub();
    await updateDepartment({
        params: { id: String(departmentId) },
        body: { manager: String(managerId), status: "Active" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(String(existing.manager), String(managerId));
});

test("authorized HR can clear a department manager assignment", async (t) => {
    const departmentId = new mongoose.Types.ObjectId();
    const existing = {
        _id: departmentId,
        name: "IT",
        manager: new mongoose.Types.ObjectId(),
        async save() {},
        async populate() {},
    };
    t.mock.method(Department, "findById", async () => existing);

    const response = responseStub();
    await updateDepartment({
        params: { id: String(departmentId) },
        body: { manager: null },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(existing.manager, null);
});

test("Department Manager invitations require a department selection", async () => {
    const response = responseStub();

    await createAccountInvitation({
        body: { email: "manager@example.test", role: "department_manager" },
        user: { _id: new mongoose.Types.ObjectId(), role: "hr_manager" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 400);
    assert.ok(response.body.errors.some((message) => message.includes("Department is required")));
});

test("Department Manager invitations cannot target an already managed department", async (t) => {
    const departmentId = new mongoose.Types.ObjectId();
    t.mock.method(User, "exists", async () => null);
    t.mock.method(Department, "findOne", () => queryStub({
        _id: departmentId,
        manager: new mongoose.Types.ObjectId(),
    }));

    const response = responseStub();
    await createAccountInvitation({
        body: {
            email: "manager@example.test",
            role: "department_manager",
            department: String(departmentId),
        },
        user: { _id: new mongoose.Types.ObjectId(), role: "hr_manager" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /already has an assigned manager/);
});

test("employees cannot pass the department-changing employee update authorization", () => {
    const updateRoute = employeeRoutes.stack.find(
        (layer) => layer.route?.path === "/:id" && layer.route.methods.patch
    );
    assert.ok(updateRoute, "employee update route exists");

    const response = responseStub();
    let nextCalled = false;
    updateRoute.route.stack[0].handle(
        { user: { role: "employee" } },
        response,
        () => { nextCalled = true; }
    );

    assert.equal(response.statusCode, 403);
    assert.equal(nextCalled, false);
});

test("HR and Super Admin are authorized to assign department managers, but managers are not", () => {
    const createRoute = departmentRoutes.stack.find(
        (layer) => layer.route?.path === "/" && layer.route.methods.post
    );
    const updateRoute = departmentRoutes.stack.find(
        (layer) => layer.route?.path === "/:id" && layer.route.methods.patch
    );
    assert.ok(createRoute, "department create route exists");
    assert.ok(updateRoute, "department update route exists");

    for (const [route, role] of [[createRoute, "hr_manager"], [updateRoute, "super_admin"]]) {
        const response = responseStub();
        let nextCalled = false;
        route.route.stack[0].handle(
            { user: { role } },
            response,
            () => { nextCalled = true; }
        );
        assert.equal(response.statusCode, 0);
        assert.equal(nextCalled, true);
    }

    const response = responseStub();
    let nextCalled = false;
    createRoute.route.stack[0].handle(
        { user: { role: "department_manager" } },
        response,
        () => { nextCalled = true; }
    );
    assert.equal(response.statusCode, 403);
    assert.equal(nextCalled, false);
});

test("an unassigned Department Manager gets an explicit dashboard assignment state", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    t.mock.method(Department, "find", (filter) => {
        assert.deepEqual(filter, { manager: managerId });
        return queryStub([]);
    });
    t.mock.method(console, "warn", () => {});

    const response = responseStub();
    await getDashboard({
        user: { _id: managerId, role: "department_manager" },
        query: { department: String(new mongoose.Types.ObjectId()) },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.data.assignmentMissing, true);
});

test("the dedicated manager dashboard endpoint returns manager-specific data", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    t.mock.method(Department, "find", (filter) => {
        assert.deepEqual(filter, { manager: managerId });
        return queryStub([]);
    });
    t.mock.method(console, "warn", () => {});

    const route = dashboardRoutes.stack.find(
        (layer) => layer.route?.path === "/manager" && layer.route.methods.get
    );
    assert.ok(route, "manager dashboard route exists");
    const response = responseStub();
    await getManagerDashboard({
        user: { _id: managerId, role: "department_manager" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.data.assignmentMissing, true);
});

test("manager dashboards return only active employees from the manager's assigned department", async (t) => {
    const itManagerId = new mongoose.Types.ObjectId();
    const financeManagerId = new mongoose.Types.ObjectId();
    const itDepartmentId = new mongoose.Types.ObjectId();
    const financeDepartmentId = new mongoose.Types.ObjectId();
    const itEmployeeId = new mongoose.Types.ObjectId();
    const financeEmployeeId = new mongoose.Types.ObjectId();
    const departments = new Map([
        [String(itManagerId), {
            _id: itDepartmentId,
            name: "IT",
            manager: { firstName: "IT", lastName: "Manager" },
        }],
        [String(financeManagerId), {
            _id: financeDepartmentId,
            name: "Finance",
            manager: { firstName: "Finance", lastName: "Manager" },
        }],
    ]);
    const employeesByDepartment = new Map([
        [String(itDepartmentId), [{
            _id: itEmployeeId,
            employeeId: "IT-001",
            designation: "Engineer",
            employmentType: "Full-time",
            user: { firstName: "IT", lastName: "Employee", email: "it@example.test" },
        }]],
        [String(financeDepartmentId), [{
            _id: financeEmployeeId,
            employeeId: "FN-001",
            designation: "Analyst",
            employmentType: "Full-time",
            user: { firstName: "Finance", lastName: "Employee", email: "finance@example.test" },
        }]],
    ]);

    t.mock.method(Department, "find", (filter) => {
        assert.deepEqual(Object.keys(filter), ["manager"]);
        return queryStub([departments.get(String(filter.manager))]);
    });
    t.mock.method(Employee, "countDocuments", async (filter) => {
        const departmentId = String(filter.department);
        assert.ok(departmentsById.has(departmentId));
        return employeesByDepartment.get(departmentId).length;
    });
    const departmentsById = new Map([
        [String(itDepartmentId), departments.get(String(itManagerId))],
        [String(financeDepartmentId), departments.get(String(financeManagerId))],
    ]);
    t.mock.method(Employee, "find", (filter) => {
        assert.equal(filter.employmentStatus, "Active");
        return queryStub(employeesByDepartment.get(String(filter.department)) || []);
    });
    t.mock.method(Task, "aggregate", async () => []);
    t.mock.method(Attendance, "aggregate", async () => []);
    t.mock.method(Leave, "find", () => queryStub([]));
    t.mock.method(Leave, "countDocuments", async () => 0);

    const getManagerData = async (managerId, requestedDepartmentId) => {
        const response = responseStub();
        await getDashboard({
            user: { _id: managerId, role: "department_manager" },
            query: { department: String(requestedDepartmentId) },
        }, response, (error) => { throw error; });
        assert.equal(response.statusCode, 200);
        return response.body.data;
    };

    const itDashboard = await getManagerData(itManagerId, financeDepartmentId);
    const financeDashboard = await getManagerData(financeManagerId, itDepartmentId);

    assert.deepEqual(itDashboard.employeeDirectory.map((employee) => employee.employeeId), ["IT-001"]);
    assert.deepEqual(financeDashboard.employeeDirectory.map((employee) => employee.employeeId), ["FN-001"]);
    assert.equal(itDashboard.department.name, "IT");
    assert.equal(financeDashboard.department.name, "Finance");
});
