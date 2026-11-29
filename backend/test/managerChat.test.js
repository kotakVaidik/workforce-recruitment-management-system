import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import {
    canUsersDirectChat,
    createAndBroadcastMessage,
    verifyConversationMember,
} from "../utils/chatHelpers.js";
import {
    createGroupConversation,
    getChatUsers,
    getManagerDirectory,
    getOrCreateDirectConversation,
} from "../controllers/chatController.js";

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
    lean() { return Promise.resolve(result); },
    then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
});

const mockUserDepartments = (t, departmentByUser, employeeRoles = new Set()) => {
    t.mock.method(Employee, "findOne", (filter) => {
        const departmentId = employeeRoles.has(String(filter.user))
            ? departmentByUser.get(String(filter.user))
            : null;
        return queryStub(departmentId ? { department: departmentId } : null);
    });
    t.mock.method(Department, "find", (filter) => {
        const departmentId = departmentByUser.get(String(filter.manager));
        return queryStub(departmentId ? [{ _id: departmentId }] : []);
    });
};

test("Department Managers can start cross-department direct chats in either direction", async (t) => {
    const itManager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const financeManager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const departmentByUser = new Map([
        [String(itManager._id), new mongoose.Types.ObjectId()],
        [String(financeManager._id), new mongoose.Types.ObjectId()],
    ]);
    mockUserDepartments(t, departmentByUser);

    const forward = await canUsersDirectChat(itManager, financeManager);
    const reverse = await canUsersDirectChat(financeManager, itManager);

    assert.equal(forward.allowed, true);
    assert.equal(forward.isCrossDepartment, true);
    assert.equal(forward.isManagerOnly, true);
    assert.equal(reverse.allowed, true);
    assert.equal(reverse.isManagerOnly, true);
});

test("a regular employee does not inherit cross-department manager chat permission", async (t) => {
    const manager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const employeeA = { _id: new mongoose.Types.ObjectId(), role: "employee", isActive: true };
    const employeeB = { _id: new mongoose.Types.ObjectId(), role: "employee", isActive: true };
    const departmentByUser = new Map([
        [String(manager._id), new mongoose.Types.ObjectId()],
        [String(employeeA._id), new mongoose.Types.ObjectId()],
        [String(employeeB._id), new mongoose.Types.ObjectId()],
    ]);
    mockUserDepartments(t, departmentByUser, new Set([String(employeeA._id), String(employeeB._id)]));

    const managerEmployeeAccess = await canUsersDirectChat(manager, employeeB);
    const employeeAccess = await canUsersDirectChat(employeeA, employeeB);

    assert.equal(managerEmployeeAccess.allowed, false);
    assert.equal(employeeAccess.allowed, false);
});

test("cross-department manager direct conversations are marked manager-only", async (t) => {
    const itManager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const financeManager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const departmentByUser = new Map([
        [String(itManager._id), new mongoose.Types.ObjectId()],
        [String(financeManager._id), new mongoose.Types.ObjectId()],
    ]);
    let createdConversation;
    mockUserDepartments(t, departmentByUser);
    t.mock.method(User, "findById", () => queryStub(financeManager));
    t.mock.method(Conversation, "findOne", () => queryStub(null));
    t.mock.method(Conversation, "create", async (data) => {
        createdConversation = { _id: new mongoose.Types.ObjectId(), ...data };
        return createdConversation;
    });
    t.mock.method(Conversation, "findById", () => queryStub(createdConversation));

    const response = responseStub();
    await getOrCreateDirectConversation({
        user: itManager,
        body: { recipientId: String(financeManager._id) },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 201);
    assert.equal(createdConversation.isCrossDepartment, true);
    assert.equal(createdConversation.isManagerOnly, true);
});

test("Department Managers can send messages and reply in a cross-department direct conversation", async (t) => {
    const itManager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const financeManager = { _id: new mongoose.Types.ObjectId(), role: "department_manager", isActive: true };
    const conversationId = new mongoose.Types.ObjectId();
    const departmentByUser = new Map([
        [String(itManager._id), new mongoose.Types.ObjectId()],
        [String(financeManager._id), new mongoose.Types.ObjectId()],
    ]);
    const conversation = {
        _id: conversationId,
        type: "direct",
        isManagerOnly: true,
        members: [itManager._id, financeManager._id],
        async save() {},
    };
    const messages = [];
    mockUserDepartments(t, departmentByUser);
    t.mock.method(Conversation, "findById", async () => conversation);
    t.mock.method(User, "findOne", () => queryStub({ _id: itManager._id }));
    t.mock.method(User, "findById", (id) => queryStub(
        String(id) === String(itManager._id) ? itManager : financeManager
    ));
    t.mock.method(Message, "create", async (data) => {
        const message = { _id: new mongoose.Types.ObjectId(), ...data };
        messages.push(message);
        return message;
    });
    t.mock.method(Message, "findOne", async () => messages[0]);
    t.mock.method(Message, "findById", (id) => queryStub(
        messages.find((message) => String(message._id) === String(id))
    ));

    const first = await createAndBroadcastMessage({
        conversationId,
        senderId: itManager._id,
        content: "Project update",
    });
    const reply = await createAndBroadcastMessage({
        conversationId,
        senderId: financeManager._id,
        content: "Thanks for the update",
        replyTo: first._id,
    });

    assert.equal(String(first.sender), String(itManager._id));
    assert.equal(String(reply.sender), String(financeManager._id));
    assert.equal(String(reply.replyTo), String(first._id));
});

test("only Department Managers can create manager-only group conversations", async (t) => {
    const response = responseStub();

    await createGroupConversation({
        user: { _id: new mongoose.Types.ObjectId(), role: "employee", isActive: true },
        body: { name: "Managers", managerOnly: true },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 403);
    assert.match(response.body.message, /Only Department Managers/);
});

test("manager-only groups accept only active Department Managers", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    const otherManagerId = new mongoose.Types.ObjectId();
    let createdConversation;
    t.mock.method(User, "find", (filter) => {
        assert.deepEqual(filter.role, { $in: ["department_manager"] });
        return queryStub([{ _id: managerId }, { _id: otherManagerId }]);
    });
    t.mock.method(Conversation, "create", async (data) => {
        createdConversation = { _id: new mongoose.Types.ObjectId(), ...data };
        return createdConversation;
    });
    t.mock.method(Conversation, "findById", () => queryStub(createdConversation));

    const response = responseStub();
    await createGroupConversation({
        user: { _id: managerId, role: "department_manager", isActive: true },
        body: {
            name: "Managers",
            memberIds: [String(otherManagerId)],
            managerOnly: true,
        },
        app: { get: () => null },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 201);
    assert.equal(createdConversation.isManagerOnly, true);
    assert.equal(createdConversation.isCrossDepartment, true);
    assert.equal(createdConversation.department, null);
});

test("ordinary employees cannot access manager-only conversations", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    const employeeId = new mongoose.Types.ObjectId();
    const conversationId = new mongoose.Types.ObjectId();
    t.mock.method(Conversation, "findById", async () => ({
        _id: conversationId,
        type: "group",
        isManagerOnly: true,
        members: [managerId, employeeId],
    }));
    t.mock.method(User, "findOne", () => queryStub(null));

    await assert.rejects(
        verifyConversationMember(conversationId, employeeId),
        (error) => error.status === 403 && /active Department Managers/.test(error.message)
    );
});

test("Manager Directory returns all active managers with their assigned department", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    const departmentId = new mongoose.Types.ObjectId();
    t.mock.method(User, "find", (filter) => {
        assert.deepEqual(filter, { role: "department_manager", isActive: true });
        return queryStub([{
            _id: managerId,
            firstName: "Riley",
            lastName: "Manager",
            email: "riley@example.test",
        }]);
    });
    t.mock.method(Department, "find", () => queryStub([{
        _id: departmentId,
        manager: managerId,
        name: "IT",
    }]));

    const response = responseStub();
    await getManagerDirectory({
        user: { _id: managerId, role: "department_manager" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.data.managers.length, 1);
    assert.equal(response.body.data.managers[0].department.name, "IT");
    assert.equal(response.body.data.managers[0].designation, "Department Manager");
});

test("Department Manager contacts include active managers across departments", async (t) => {
    const managerId = new mongoose.Types.ObjectId();
    const otherManagerId = new mongoose.Types.ObjectId();
    const departmentId = new mongoose.Types.ObjectId();
    t.mock.method(Employee, "findOne", () => queryStub(null));
    t.mock.method(Employee, "find", () => ({
        select() { return this; },
        lean() { return Promise.resolve([]); },
    }));
    t.mock.method(Department, "find", (filter) => {
        if (filter.manager) return queryStub([{ _id: departmentId }]);
        return queryStub([{ manager: managerId }]);
    });
    t.mock.method(User, "find", (filter) => {
        assert.ok(filter.$or[1].role.$in.includes("department_manager"));
        return queryStub([{ _id: otherManagerId, role: "department_manager" }]);
    });

    const response = responseStub();
    await getChatUsers({
        user: { _id: managerId, role: "department_manager" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.equal(String(response.body.data.users[0]._id), String(otherManagerId));
});

test("ordinary employee contact filters do not grant company-wide manager access", async (t) => {
    const employeeId = new mongoose.Types.ObjectId();
    const departmentId = new mongoose.Types.ObjectId();
    const crossDepartmentManagerId = new mongoose.Types.ObjectId();
    t.mock.method(Employee, "findOne", () => queryStub({ department: departmentId }));
    t.mock.method(Employee, "find", () => ({
        select() { return this; },
        lean() { return Promise.resolve([{ user: employeeId }]); },
    }));
    t.mock.method(Department, "find", () => queryStub([]));
    t.mock.method(User, "find", (filter) => {
        assert.deepEqual(filter.$or[1].role.$in, ["super_admin", "hr_manager"]);
        return queryStub([{ _id: employeeId }]);
    });

    const response = responseStub();
    await getChatUsers({
        user: { _id: new mongoose.Types.ObjectId(), role: "employee" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 200);
    assert.notEqual(String(response.body.data.users[0]._id), String(crossDepartmentManagerId));
});

test("HR and Super Admin retain cross-department direct-chat authorization", async (t) => {
    const hrManager = { _id: new mongoose.Types.ObjectId(), role: "hr_manager", isActive: true };
    const superAdmin = { _id: new mongoose.Types.ObjectId(), role: "super_admin", isActive: true };
    mockUserDepartments(t, new Map());

    const hrAccess = await canUsersDirectChat(hrManager, superAdmin);
    const adminAccess = await canUsersDirectChat(superAdmin, hrManager);

    assert.equal(hrAccess.allowed, true);
    assert.equal(hrAccess.isCrossDepartment, true);
    assert.equal(adminAccess.allowed, true);
});

test("non-manager accounts cannot open the Manager Directory", async () => {
    const response = responseStub();
    await getManagerDirectory({
        user: { _id: new mongoose.Types.ObjectId(), role: "employee" },
    }, response, (error) => { throw error; });

    assert.equal(response.statusCode, 403);
});
