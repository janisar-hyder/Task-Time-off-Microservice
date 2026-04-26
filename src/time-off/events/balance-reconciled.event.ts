export class BalanceReconciledEvent {
  static readonly EVENT_TYPE = 'BALANCE_RECONCILED';
  readonly eventType = BalanceReconciledEvent.EVENT_TYPE;

  constructor(
    public readonly employeeId: string,
    public readonly leaveType: string,
    public readonly locationId: string,
    public readonly newTotalHcmAvailable: number,
    public readonly adjustmentsApplied: number,
  ) {}
}
