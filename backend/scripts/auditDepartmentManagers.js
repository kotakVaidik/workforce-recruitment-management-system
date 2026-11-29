import "dotenv/config";
import mongoose from "mongoose";
import Department from "../models/Department.js";
import Employee from "../models/Employee.js";
import User from "../models/User.js";

const auditDepartmentManagers = async () => {
    if (!process.env.MONGODB_URI) {
        throw new Error("MONGODB_URI must be set.");
    }

    for (const model of [Department, Employee, User]) {
        model.schema.set("autoIndex", false);
    }
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false });
    const [departments, employees, managers] = await Promise.all([
        Department.find().select("_id name manager").lean(),
        Employee.find().select("_id employeeId user department").lean(),
        User.find({ role: "department_manager" }).select("_id isActive role").lean(),
    ]);
    const employeeUserIds = [...new Set(employees
        .map((employee) => String(employee.user))
        .filter((userId) => mongoose.isValidObjectId(userId)))];
    const employeeUsers = await User.find({ _id: { $in: employeeUserIds } }).select("_id role").lean();

    const departmentIds = new Set(departments.map((department) => String(department._id)));
    const managerById = new Map(managers.map((manager) => [String(manager._id), manager]));
    const employeeUserById = new Map(employeeUsers.map((user) => [String(user._id), user]));
    const managerAssignments = new Map();
    const departmentsWithoutManager = [];
    const invalidManagerAssignments = [];

    for (const department of departments) {
        if (!department.manager) {
            departmentsWithoutManager.push({ departmentId: String(department._id), name: department.name });
            continue;
        }
        const managerId = String(department.manager);
        const assignments = managerAssignments.get(managerId) || [];
        assignments.push({ departmentId: String(department._id), name: department.name });
        managerAssignments.set(managerId, assignments);
        const manager = managerById.get(managerId);
        if (!manager || !manager.isActive) {
            invalidManagerAssignments.push({
                departmentId: String(department._id),
                name: department.name,
                managerId,
                issue: !manager ? "missing or wrong manager role" : "manager account is inactive",
            });
        }
    }

    const duplicateManagerAssignments = [...managerAssignments.entries()]
        .filter(([, assignments]) => assignments.length > 1)
        .map(([managerId, assignments]) => ({ managerId, departments: assignments }));
    const managersWithoutDepartment = managers
        .filter((manager) => !managerAssignments.has(String(manager._id)))
        .map((manager) => ({ managerId: String(manager._id), active: manager.isActive }));
    const employeesWithMissingDepartment = employees
        .filter((employee) => !departmentIds.has(String(employee.department)))
        .map((employee) => ({ employeeId: employee.employeeId, departmentId: String(employee.department) }));
    const employeesWithMissingUser = employees
        .filter((employee) => !employeeUserById.has(String(employee.user)))
        .map((employee) => ({ employeeId: employee.employeeId, userId: String(employee.user) }));
    const employeesWithUnexpectedUserRole = employees
        .filter((employee) => employeeUserById.has(String(employee.user))
            && employeeUserById.get(String(employee.user)).role !== "employee")
        .map((employee) => ({
            employeeId: employee.employeeId,
            userId: String(employee.user),
            role: employeeUserById.get(String(employee.user)).role,
        }));
    const employeeUserAssignments = new Map();
    for (const employee of employees) {
        const userId = String(employee.user);
        employeeUserAssignments.set(userId, (employeeUserAssignments.get(userId) || 0) + 1);
    }
    const duplicateEmployeeUserAssignments = [...employeeUserAssignments.entries()]
        .filter(([, count]) => count > 1)
        .map(([userId, count]) => ({ userId, employeeRecords: count }));

    console.log(JSON.stringify({
        readOnly: true,
        departmentCount: departments.length,
        departmentManagerCount: managers.length,
        employeeCount: employees.length,
        departmentsWithoutManager,
        managersWithoutDepartment,
        invalidManagerAssignments,
        duplicateManagerAssignments,
        employeesWithMissingDepartment,
        employeesWithMissingUser,
        employeesWithUnexpectedUserRole,
        duplicateEmployeeUserAssignments,
    }, null, 2));
};

auditDepartmentManagers()
    .catch((error) => {
        console.error("Department Manager audit failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });
