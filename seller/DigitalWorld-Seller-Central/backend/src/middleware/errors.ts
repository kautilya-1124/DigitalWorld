import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export class ApiError extends Error {
    constructor(public readonly status: number, public readonly code: string, message: string) {
        super(message);
    }
}

export function errorHandler(logError: (requestId: string) => void): ErrorRequestHandler {
    return (error: unknown, _req, res, next) => {
        if (res.headersSent) {
            next(error);
            return;
        }
        const type = typeof error === 'object' && error !== null && 'type' in error ? error.type : undefined;
        const timeout = error instanceof Error && (error.name === 'MongoWaitQueueTimeoutError' ||
            (error.name === 'MongoServerError' && 'code' in error && error.code === 50));
        let failure: ApiError;
        if (error instanceof ApiError) failure = error;
        else if (error instanceof ZodError) failure = new ApiError(400, 'VALIDATION_ERROR', 'Check the submitted fields.');
        else if (type === 'entity.too.large') failure = new ApiError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
        else if (type === 'entity.parse.failed') failure = new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
        else if (type === 'encoding.unsupported' || type === 'charset.unsupported') failure = new ApiError(415, 'UNSUPPORTED_ENCODING', 'Send JSON as uncompressed UTF-8.');
        else if (timeout) failure = new ApiError(503, 'QUERY_TIMEOUT', 'The operation timed out. Try again shortly.');
        else {
            logError(res.locals.requestId);
            failure = new ApiError(500, 'INTERNAL_ERROR', 'Unexpected server error.');
        }
        res.status(failure.status).json({ error: failure.message, code: failure.code, requestId: res.locals.requestId });
    };
}
