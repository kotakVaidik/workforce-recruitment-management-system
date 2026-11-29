export const normalizeRole = (role) => {
    const value = String(role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const aliases = {
        superadmin: "super_admin",
        hrmanager: "hr_manager",
        departmentmanager: "department_manager",
    };
    return aliases[value] || value;
};

export const authorize = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: "Authentication required",
                errors: [],
            });
        }

        const actualRole = normalizeRole(req.user.role);
        const normalizedAllowedRoles = allowedRoles.map(normalizeRole);
        if (!normalizedAllowedRoles.includes(actualRole)) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to perform this action",
                errors: [],
            });
        }

        next();
    };
};
