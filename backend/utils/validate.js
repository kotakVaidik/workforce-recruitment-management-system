export const parseBody = (schema, body) => {
    const validation = schema.safeParse(body);

    if (!validation.success) {
        const error = new Error("Validation failed");
        error.status = 400;
        error.errors = validation.error.issues.map((issue) => issue.message);
        throw error;
    }

    return validation.data;
};
