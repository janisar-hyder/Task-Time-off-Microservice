export class HcmDeductedEvent {
  static readonly EVENT_TYPE = 'HCM_DEDUCTED';
  readonly eventType = HcmDeductedEvent.EVENT_TYPE;

  constructor(
    public readonly requestId: string,
    public readonly hcmReference: string,
  ) {}
}
