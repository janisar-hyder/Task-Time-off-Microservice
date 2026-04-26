export class RequestApprovedEvent {
  static readonly EVENT_TYPE = 'REQUEST_APPROVED';
  readonly eventType = RequestApprovedEvent.EVENT_TYPE;

  constructor(public readonly requestId: string) {}
}
