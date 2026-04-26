import { HttpException, HttpStatus } from '@nestjs/common';

export class InsufficientBalanceException extends HttpException {
  constructor(message = 'Insufficient leave balance or concurrency conflict') {
    super({ statusCode: 409, message, error: 'Conflict' }, HttpStatus.CONFLICT);
  }
}

export class DuplicateRequestException extends HttpException {
  constructor(requestId: string) {
    super(
      { statusCode: 409, message: `Request with this idempotency key already exists: ${requestId}`, error: 'Conflict' },
      HttpStatus.CONFLICT,
    );
  }
}

export class InvalidDimensionException extends HttpException {
  constructor(leaveType: string, locationId: string) {
    super(
      {
        statusCode: 400,
        message: `Invalid combination of leaveType '${leaveType}' and locationId '${locationId}'`,
        error: 'Bad Request',
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}

export class HcmBusinessException extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'HcmBusinessException';
  }
}

export class RequestNotFoundException extends HttpException {
  constructor(id: string) {
    super({ statusCode: 404, message: `Request ${id} not found`, error: 'Not Found' }, HttpStatus.NOT_FOUND);
  }
}

export class RequestStateException extends HttpException {
  constructor(message: string) {
    super({ statusCode: 409, message, error: 'Conflict' }, HttpStatus.CONFLICT);
  }
}
