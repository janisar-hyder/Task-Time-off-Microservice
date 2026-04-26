export class RequestRejectedEvent {
  static readonly EVENT_TYPE = 'REQUEST_REJECTED';
  readonly eventType = RequestRejectedEvent.EVENT_TYPE;

  constructor(
    public readonly requestId: string,
    public readonly reason: string,
  ) {}
}
