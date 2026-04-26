export class ApprovalStartedEvent {
  static readonly EVENT_TYPE = 'APPROVAL_STARTED';
  readonly eventType = ApprovalStartedEvent.EVENT_TYPE;

  constructor(public readonly requestId: string) {}
}
