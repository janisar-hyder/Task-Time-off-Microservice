export class RequestSubmittedEvent {
  static readonly EVENT_TYPE = 'REQUEST_SUBMITTED';
  readonly eventType = RequestSubmittedEvent.EVENT_TYPE;

  constructor(
    public readonly requestId: string,
    public readonly employeeId: string,
    public readonly leaveType: string,
    public readonly locationId: string,
    public readonly fromDate: string,
    public readonly toDate: string,
    public readonly quantity: number,
    public readonly idempotencyKey: string,
  ) {}
}
