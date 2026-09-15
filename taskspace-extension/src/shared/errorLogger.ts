// FIX #8: Centralized error logging system
class ErrorLogger {
    private errors: Array<{
        timestamp: number;
        message: string;
        stack?: string;
        context?: any;
    }> = [];
    
    private readonly MAX_ERRORS = 100;

    log(error: Error | string, context?: any) {
        const errorObj = {
            timestamp: Date.now(),
            message: error instanceof Error ? error.message : error,
            stack: error instanceof Error ? error.stack : undefined,
            context
        };

        this.errors.push(errorObj);
        if (this.errors.length > this.MAX_ERRORS) {
            this.errors.shift();
        }

        console.error('[ERROR]', errorObj);
        
        // TODO: Send to error tracking service (Sentry/Bugsnag)
    }

    getRecentErrors(count = 20) {
        return this.errors.slice(-count);
    }

    clear() {
        this.errors = [];
    }

    getErrorCount() {
        return this.errors.length;
    }
}

export const errorLogger = new ErrorLogger();
