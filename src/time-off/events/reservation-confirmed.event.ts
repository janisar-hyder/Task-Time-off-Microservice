export class ReservationConfirmedEvent {
  static readonly EVENT_TYPE = 'RESERVATION_CONFIRMED';
  readonly eventType = ReservationConfirmedEvent.EVENT_TYPE;

  constructor(
    public readonly requestId: string,
    public readonly balanceAfter: number,
  ) {}
}
