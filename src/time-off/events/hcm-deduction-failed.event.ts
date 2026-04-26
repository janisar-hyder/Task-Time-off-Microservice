export class HcmDeductionFailedEvent {
  static readonly EVENT_TYPE = 'HCM_DEDUCTION_FAILED';
  readonly eventType = HcmDeductionFailedEvent.EVENT_TYPE;

  constructor(
    public readonly requestId: string,
    public readonly reason: string,
  ) {}
}
