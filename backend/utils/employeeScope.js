import Department from "../models/Department.js";
import Employee from "../models/Employee.js";

export const getScopedEmployeeIds = async (user) => {
    if (user.role === "employee") {
        const employee = await Employee.findOne({ user: user._id }).select("_id").lean();
        return employee ? [employee._id] : [];
    }

    if (user.role === "department_manager") {
        const departmentIds = await Department.distinct("_id", { manager: user._id });
        return Employee.distinct("_id", { department: { $in: departmentIds } });
    }

    return null;
};

export const buildEmployeeScopeFilter = async (
    user,
    { field = "employee", requestedId } = {}
) => {
    const employeeIds = await getScopedEmployeeIds(user);
    if (employeeIds === null) {
        return requestedId ? { [field]: requestedId } : {};
    }

    if (requestedId) {
        const isInScope = employeeIds.some((id) => String(id) === String(requestedId));
        return { [field]: isInScope ? requestedId : { $in: [] } };
    }

    return { [field]: { $in: employeeIds } };
};

export const isEmployeeInUserScope = async (user, employeeId) => {
    const employeeIds = await getScopedEmployeeIds(user);
    return employeeIds === null ||
        employeeIds.some((id) => String(id) === String(employeeId));
};
